import * as THREE from 'three';
import type { LocomotionState, SurfaceKind } from '../core/GameTypes';
import type { WeaponModel } from '../weapons/WeaponMeshBuilder';
import { MOVE } from './LocomotionStateMachine';

export interface ViewmodelOptions {
  dt: number;
  worldTime: number;
  adsProgress: number;
  state: LocomotionState;
  grounded: boolean;
  horizontalSpeed: number;
  reloadProgress: number;
  reloading: boolean;
  equipProgress: number;
  holdBreath: boolean;
}

const HIP_POS = new THREE.Vector3(0.232, -0.212, -0.46);
const HIP_ROT = new THREE.Vector3(0.016, -0.052, -0.024);
const SPRINT_POS = new THREE.Vector3(0.16, -0.245, -0.43);
const SPRINT_ROT = new THREE.Vector3(0.2, 0.56, 0.13);
const TAC_POS = new THREE.Vector3(0.135, -0.305, -0.405);
const TAC_ROT = new THREE.Vector3(1.187, 0.34, 0.314); // 68° pitch, 18° roll

/**
 * First-person camera rig + dual spring-damper viewmodel oscillator.
 * Handles Lissajous headbob, strafe/slide roll, landing impulse, dynamic FOV
 * and fire recoil view kick.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  onFootstep: ((surface: SurfaceKind) => void) | null = null;

  private landingOffset = 0;
  private landingVel = 0;
  private cameraShake = 0;
  private bobPhase = 0;
  private lastStepIndex = 0;
  private swayX = 0;
  private swayY = 0;
  private currentFov = 92;
  private rollCurrent = 0;

  // Viewmodel springs (stiffness 180, damping 18).
  private readonly vmPos = new THREE.Vector3();
  private readonly vmPosVel = new THREE.Vector3();
  private readonly vmRot = new THREE.Vector3();
  private readonly vmRotVel = new THREE.Vector3();
  private readonly vmPosTarget = new THREE.Vector3();
  private readonly vmRotTarget = new THREE.Vector3();
  private sprintBlend = 0;
  private tacBlend = 0;
  private lowBlend = 0;
  private readonly posScratch = new THREE.Vector3();
  private readonly rotScratch = new THREE.Vector3();
  private readonly adsScratch = new THREE.Vector3();
  private readonly hipScratch = new THREE.Vector3();
  readonly reticleParallax = new THREE.Vector2();
  private lastSurface: SurfaceKind = 'concrete';
  private cameraReset = true;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.currentFov = camera.fov;
  }

  reset(fov = 92): void {
    this.landingOffset = 0;
    this.landingVel = 0;
    this.cameraShake = 0;
    this.bobPhase = 0;
    this.lastStepIndex = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.currentFov = fov;
    this.rollCurrent = 0;
    this.vmPos.set(0, 0, 0);
    this.vmPosVel.set(0, 0, 0);
    this.vmRot.set(0, 0, 0);
    this.vmRotVel.set(0, 0, 0);
    this.sprintBlend = 0;
    this.tacBlend = 0;
    this.lowBlend = 0;
    this.cameraReset = true;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Feed view-space mouse-look radians for spring sway targets. */
  addMouseLook(dxRad: number, dyRad: number): void {
    this.swayX += dxRad;
    this.swayY += dyRad;
  }

  addShake(amount: number): void {
    this.cameraShake = Math.min(1.4, this.cameraShake + amount);
  }

  landingImpact(impactSpeed: number): void {
    const clamped = Math.min(14, Math.max(0, impactSpeed));
    this.landingVel -= clamped * 0.028;
    this.vmPosVel.y -= clamped * 0.018;
    this.vmRotVel.x += clamped * 0.035;
  }

  addViewKick(pitchRad: number, back: number, rollRad: number): void {
    this.vmRotVel.x += pitchRad * 9.0;
    this.vmRotVel.z += rollRad * 8.0;
    this.vmPosVel.z += back * 1.6;
    this.vmPosVel.y += Math.abs(pitchRad) * 0.35;
  }

  updateCamera(
    dt: number,
    yaw: number,
    pitch: number,
    eyeHeight: number,
    state: LocomotionState,
    grounded: boolean,
    horizontalSpeed: number,
    localRightVel: number,
    adsProgress: number,
    baseFov: number,
    adsZoom: number,
    surface: SurfaceKind,
  ): void {
    this.lastSurface = surface;
    const adsEase = smoothstep(0, 1, adsProgress);

    // Landing spring (camera dip).
    const springAcc = -this.landingOffset * 140 - this.landingVel * 17;
    this.landingVel += springAcc * dt;
    this.landingOffset += this.landingVel * dt;
    if (Math.abs(this.landingOffset) < 0.00005 && Math.abs(this.landingVel) < 0.001) {
      this.landingOffset = 0;
      this.landingVel = 0;
    }

    // Sway decay.
    const swayDecay = Math.exp(-dt * 9.5);
    this.swayX *= swayDecay;
    this.swayY *= swayDecay;

    // Headbob (Lissajous figure-eight). Scales down smoothly when aiming.
    const canBob = grounded && horizontalSpeed > 0.75 && state !== 'mantle' && state !== 'dive';
    let bobX = 0;
    let bobY = 0;
    const speedFactor = Math.max(0, Math.min(1.35, horizontalSpeed / MOVE.walkForward));
    if (canBob) {
      const freq = Math.max(2.4, Math.min(8.9, horizontalSpeed)) * 1.34;
      this.bobPhase += dt * freq;
      const ampScale = speedFactor * (1 - adsEase * 0.78) * (state === 'crouch' ? 0.62 : 1);
      bobX = Math.sin(this.bobPhase) * MOVE.headbobX * ampScale;
      bobY = Math.abs(Math.cos(this.bobPhase)) * MOVE.headbobY * ampScale;
      const stepIndex = Math.floor((this.bobPhase + Math.PI * 0.5) / Math.PI);
      if (stepIndex !== this.lastStepIndex) {
        this.lastStepIndex = stepIndex;
        if (state !== 'slide' && state !== 'prone') {
          this.onFootstep?.(this.lastSurface);
        }
      }
    } else if (Math.abs(Math.cos(this.bobPhase)) < 0.2) {
      // Keep step phase aligned after pauses.
      this.bobPhase = Math.round(this.bobPhase / Math.PI) * Math.PI;
    }

    // Camera shake from damage / explosions.
    let shakeRoll = 0;
    let shakePitch = 0;
    if (this.cameraShake > 0.001) {
      shakeRoll = (Math.random() - 0.5) * this.cameraShake * 0.06;
      shakePitch = (Math.random() - 0.5) * this.cameraShake * 0.04;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 5.5);
    }

    // Strafe + slide roll.
    let targetRoll: number;
    if (state === 'slide') {
      targetRoll = THREE.MathUtils.clamp(-localRightVel * 0.024, -0.0785, 0.0785);
    } else {
      targetRoll = THREE.MathUtils.clamp(-localRightVel * 0.0068, -0.032, 0.032) * (1 - adsEase * 0.5);
    }
    this.rollCurrent += (targetRoll - this.rollCurrent) * (1 - Math.exp(-dt * 14));

    // Dynamic FOV: tac-sprint widens by +8.5°, ADS narrows with optic zoom.
    const tacBoost = state === 'tacSprint' && grounded ? 8.5 : 0;
    const hipFov = baseFov + tacBoost;
    if (adsZoom > 0 && adsProgress > 0.001) {
      const adsFov = Math.max(10, baseFov / adsZoom);
      const targetFov = hipFov + (adsFov - hipFov) * adsEase;
      this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-dt * 16));
    } else {
      this.currentFov += (hipFov - this.currentFov) * (1 - Math.exp(-dt * 10));
    }
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Rotation is applied here; position is applied by applyCameraPosition once
    // the player's collision-resolved feet position is final for this tick.
    this.cameraBobX = bobX;
    this.cameraBobY = bobY;
    this.eyeHeightCurrent = eyeHeight;
    this.camera.rotation.set(pitch + shakePitch, yaw, this.rollCurrent + shakeRoll);
  }

  private cameraBobX = 0;
  private cameraBobY = 0;
  private eyeHeightCurrent: number = MOVE.standEye;

  /** Apply camera position: feet + eye height + bob along the view right vector. */
  applyCameraPosition(
    feetX: number, feetY: number, feetZ: number,
    eyeHeight: number, yaw: number, _snap = false,
  ): void {
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    this.camera.position.set(
      feetX + rx * this.cameraBobX,
      feetY + eyeHeight + this.cameraBobY + this.landingOffset,
      feetZ + rz * this.cameraBobX,
    );
  }

  /** Update the weapon viewmodel transform after the camera pose is final. */
  updateViewmodel(viewRoot: THREE.Group, model: WeaponModel | null, opts: ViewmodelOptions): void {
    if (!model) {
      viewRoot.visible = false;
      return;
    }
    const dt = opts.dt;
    const adsEase = smoothstep(0, 1, opts.adsProgress);
    const worldTime = opts.worldTime;

    // Blend weights for stances.
    const sprintTarget = opts.state === 'sprint' && opts.grounded ? 1 : 0;
    const tacTarget = opts.state === 'tacSprint' && opts.grounded ? 1 : 0;
    const lowTarget = (opts.state === 'slide' || opts.state === 'dive' || opts.state === 'prone') ? 1 : 0;
    this.sprintBlend += (sprintTarget - this.sprintBlend) * (1 - Math.exp(-dt * 9));
    this.tacBlend += (tacTarget - this.tacBlend) * (1 - Math.exp(-dt * 11));
    this.lowBlend += (lowTarget - this.lowBlend) * (1 - Math.exp(-dt * 10));

    // Spring targets from mouse sway, strafe inertia and breathing.
    const swayScale = 1 - adsEase * 0.62;
    const breath = adsEase * (opts.holdBreath ? 0.12 : 1);
    const breathX = Math.sin(worldTime * 1.62) * 0.0022 * breath;
    const breathY = Math.sin(worldTime * 2.25 + 0.7) * 0.0018 * breath;
    this.vmPosTarget.set(
      -this.swayX * 0.036 * swayScale,
      -this.swayY * 0.028 * swayScale,
      this.swayY * 0.012,
    );
    this.vmRotTarget.set(
      this.swayY * 0.5 * swayScale + Math.sin(worldTime * 1.9) * 0.006 * breath + (opts.grounded ? 0 : 0.035),
      -this.swayX * 0.58 * swayScale + Math.sin(worldTime * 1.25) * 0.004 * breath,
      -this.swayX * 0.12 * swayScale,
    );
    this.reticleParallax.set(
      THREE.MathUtils.clamp(-this.swayX * 0.35 + this.vmRot.y * 0.3, -0.085, 0.085),
      THREE.MathUtils.clamp(this.swayY * 0.35 - this.vmRot.x * 0.3, -0.085, 0.085),
    );

    // Integrate coupled 3D harmonic oscillators: stiffness 180, damping 18.
    const stiffness = 180;
    const damping = 18;
    this.vmPosVel.x += ((this.vmPosTarget.x - this.vmPos.x) * stiffness - this.vmPosVel.x * damping) * dt;
    this.vmPosVel.y += ((this.vmPosTarget.y - this.vmPos.y) * stiffness - this.vmPosVel.y * damping) * dt;
    this.vmPosVel.z += ((this.vmPosTarget.z - this.vmPos.z) * stiffness - this.vmPosVel.z * damping) * dt;
    this.vmPos.addScaledVector(this.vmPosVel, dt);
    this.vmRotVel.x += ((this.vmRotTarget.x - this.vmRot.x) * stiffness - this.vmRotVel.x * damping) * dt;
    this.vmRotVel.y += ((this.vmRotTarget.y - this.vmRot.y) * stiffness - this.vmRotVel.y * damping) * dt;
    this.vmRotVel.z += ((this.vmRotTarget.z - this.vmRot.z) * stiffness - this.vmRotVel.z * damping) * dt;
    this.vmRot.addScaledVector(this.vmRotVel, dt);

    // Base hip stance.
    this.hipScratch.copy(HIP_POS);
    this.posScratch.copy(HIP_POS);
    this.rotScratch.copy(HIP_ROT);

    // Sprint carry (Sprint → Tactical Sprint).
    if (this.sprintBlend > 0.0005) {
      this.posScratch.lerp(SPRINT_POS, this.sprintBlend);
      this.rotScratch.lerp(SPRINT_ROT, this.sprintBlend);
    }
    if (this.tacBlend > 0.0005) {
      this.posScratch.lerp(TAC_POS, this.tacBlend);
      this.rotScratch.lerp(TAC_ROT, this.tacBlend);
    }
    // Low-profile roll (slide / dive / prone).
    if (this.lowBlend > 0.0005) {
      this.rotScratch.z += 0.16 * this.lowBlend;
      this.posScratch.y -= 0.025 * this.lowBlend;
    }

    // Equip lowering / raising.
    const equipE = 1 - smoothstep(0, 1, opts.equipProgress);
    if (equipE > 0.0005) {
      this.posScratch.y -= 0.3 * equipE;
      this.posScratch.z += 0.05 * equipE;
      this.rotScratch.x -= 0.55 * equipE;
      this.rotScratch.z -= 0.25 * equipE;
    }

    // Reload pose: dip and roll the weapon through the reload progress arc.
    if (opts.reloading) {
      const dip = Math.sin(Math.PI * THREE.MathUtils.clamp(opts.reloadProgress, 0, 1));
      this.posScratch.y -= 0.125 * dip;
      this.posScratch.z += 0.035 * dip;
      this.rotScratch.x += 0.3 * dip;
      this.rotScratch.z += 0.46 * dip;
      this.rotScratch.y += 0.18 * dip;
    }

    // Add springs for hip/sprint states, then blend to aligned ADS pose.
    this.posScratch.add(this.vmPos);
    this.rotScratch.add(this.vmRot);

    if (adsEase > 0.0005) {
      this.adsScratch.copy(model.adsPosition);
      // A tiny residual spring/tilt keeps the sight alive without drifting off-center.
      this.adsScratch.x += this.vmPos.x * 0.18;
      this.adsScratch.y += this.vmPos.y * 0.18;
      this.posScratch.lerp(this.adsScratch, adsEase);
      this.rotScratch.x *= 1 - adsEase * 0.9;
      this.rotScratch.y *= 1 - adsEase * 0.9;
      this.rotScratch.z *= 1 - adsEase * 0.9;
      this.posScratch.x += breathX * adsEase;
      this.posScratch.y += breathY * adsEase;
    }

    // Viewmodel bob (smaller than camera bob, counter-phase).
    if (opts.grounded && opts.horizontalSpeed > 0.75 && opts.state !== 'mantle') {
      const bobScale = Math.max(0, Math.min(1.25, opts.horizontalSpeed / MOVE.walkForward)) * (1 - adsEase * 0.86);
      this.posScratch.x += Math.sin(this.bobPhase) * 0.0055 * bobScale;
      this.posScratch.y += -Math.abs(Math.cos(this.bobPhase)) * 0.007 * bobScale + 0.004 * bobScale;
      this.rotScratch.z += Math.sin(this.bobPhase) * 0.008 * bobScale;
    }

    viewRoot.position.copy(this.posScratch);
    viewRoot.rotation.set(this.rotScratch.x, this.rotScratch.y, this.rotScratch.z);
    viewRoot.visible = !(model.isScoped && opts.adsProgress > 0.8);
  }

  getCameraSnapshot(): { x: number; y: number; z: number; fov: number } {
    return { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, fov: this.camera.fov };
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
