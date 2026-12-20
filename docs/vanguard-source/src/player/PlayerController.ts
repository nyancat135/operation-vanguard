import * as THREE from 'three';
import type { InputManager } from '../core/InputManager';
import type { Settings, SurfaceKind } from '../core/GameTypes';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { moveCapsule } from '../physics/CapsuleSolver';
import { CameraRig } from './CameraRig';
import { HealthAndArmor } from './HealthAndArmor';
import { LocomotionStateMachine, MOVE, SLIDE_DECAY } from './LocomotionStateMachine';

/**
 * First-person kinematic controller: snappy grounded acceleration, air control,
 * tac-sprint stamina, slide-cancel, omni-directional dive, jump buffering and
 * contextual mantle. All simulation happens at the fixed 60 Hz tick.
 */
export class PlayerController {
  readonly position = new THREE.Vector3(0, 0, 24);
  readonly velocity = new THREE.Vector3();
  readonly lsm = new LocomotionStateMachine();
  readonly health = new HealthAndArmor();
  readonly rig: CameraRig;

  yaw = 0;
  pitch = 0;
  eyeHeight: number = MOVE.standEye;
  grounded = true;
  lastFloorMaterial: SurfaceKind = 'concrete';
  justLanded = 0;

  // Combat/ADS state supplied by WeaponController (one-tick lag is fine for FOV).
  adsProgress = 0;
  adsZoom = 1;
  adsScoped = false;

  // Perk / field-upgrade multipliers.
  weaponMoveSpeedMult = 1;
  speedMult = 1;
  crouchSpeedMult = 1;
  tacDurationMult = 1;

  // Slide-cancel momentum preservation.
  private momentumPreserve = 0;
  private ignoreCrouchUntilRelease = false;
  private slideStartedThisTick = false;
  private cameraSnap = true;

  constructor(private readonly world: CollisionWorld, camera: THREE.PerspectiveCamera) {
    this.rig = new CameraRig(camera);
  }

  get state() {
    return this.lsm.state;
  }

  get alive(): boolean {
    return this.health.alive;
  }

  get stateMachine(): LocomotionStateMachine {
    return this.lsm;
  }

  resetForSpawn(x: number, y: number, z: number, yaw: number, fov: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.lsm.reset();
    this.eyeHeight = MOVE.standEye;
    this.grounded = true;
    this.lastFloorMaterial = 'concrete';
    this.justLanded = 0;
    this.adsProgress = 0;
    this.adsZoom = 1;
    this.adsScoped = false;
    this.momentumPreserve = 0;
    this.ignoreCrouchUntilRelease = false;
    this.slideStartedThisTick = false;
    this.rig.reset(fov);
    this.rig.updateCamera(1 / 60, yaw, 0, this.eyeHeight, 'idle', true, 0, 0, 0, fov, 1, 'concrete');
    this.rig.applyCameraPosition(x, y, z, this.eyeHeight, yaw, true);
    this.cameraSnap = true;
  }

  teleport(x: number, y: number, z: number, yaw: number, fov: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.lsm.mantle = null;
    this.lsm.set('idle');
    this.grounded = true;
    this.eyeHeight = MOVE.standEye;
    this.rig.reset(fov);
    this.rig.updateCamera(1 / 60, yaw, 0, this.eyeHeight, 'idle', true, 0, 0, 0, fov, 1, this.lastFloorMaterial);
    this.rig.applyCameraPosition(x, y, z, this.eyeHeight, yaw, true);
    this.cameraSnap = true;
  }

  setAdsState(adsProgress: number, zoom: number, scoped: boolean): void {
    this.adsProgress = adsProgress;
    this.adsZoom = Math.max(1, zoom);
    this.adsScoped = scoped;
  }

  applyRecoil(pitchDelta: number, yawDelta: number): void {
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitchDelta, -1.45, 1.45);
    this.yaw += yawDelta;
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  refillTac(): void {
    this.lsm.refillTac();
  }

  /** Current look direction on the XZ plane. */
  forwardXZ(out: { x: number; z: number }): void {
    out.x = -Math.sin(this.yaw);
    out.z = -Math.cos(this.yaw);
  }

  update(dt: number, input: InputManager, settings: Settings): void {
    const lsm = this.lsm;
    lsm.justBrokeSprintFrom = null;
    this.justLanded = 0;
    this.slideStartedThisTick = false;

    // --- Mouse look ---
    const { dx: mouseDX, dy: mouseDY } = input.consumeMouseDelta();
    const scopedSens = this.adsProgress > 0.35 ? settings.adsMultiplier / Math.pow(Math.max(1, this.adsZoom), 0.55) : 1;
    const sens = 0.0022 * settings.sensitivity * scopedSens;
    const dxRad = mouseDX * sens;
    const dyRad = mouseDY * sens;
    this.yaw -= dxRad;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dyRad, -1.45, 1.45);
    if (mouseDX !== 0 || mouseDY !== 0) this.rig.addMouseLook(dxRad, dyRad);

    if (!this.alive) {
      this.velocity.set(0, 0, 0);
      return;
    }

    // --- Timers ---
    if (lsm.jumpBuffer > 0) lsm.jumpBuffer = Math.max(0, lsm.jumpBuffer - dt);
    if (lsm.sprintTapTimer > 0) lsm.sprintTapTimer = Math.max(0, lsm.sprintTapTimer - dt);
    if (this.momentumPreserve > 0) this.momentumPreserve = Math.max(0, this.momentumPreserve - dt);

    // --- Mantle interpolation ---
    if (lsm.mantle) {
      const m = lsm.mantle;
      m.elapsed += dt;
      const t = Math.min(1, m.elapsed / MOVE.mantleDuration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.position.x = THREE.MathUtils.lerp(m.fromX, m.toX, ease);
      this.position.z = THREE.MathUtils.lerp(m.fromZ, m.toZ, ease);
      const baseY = THREE.MathUtils.lerp(m.fromY, m.toY, ease);
      this.position.y = baseY + Math.sin(Math.PI * t) * 0.07;
      this.velocity.set(0, 0, 0);
      this.eyeHeight += (MOVE.standEye - this.eyeHeight) * (1 - Math.exp(-dt * 16));
      if (t >= 1) {
        this.position.set(m.toX, m.toY, m.toZ);
        lsm.mantle = null;
        lsm.set('idle');
        this.grounded = true;
        this.eyeHeight = MOVE.standEye;
      }
      this.finishCameraUpdate(dt, settings);
      return;
    }

    // --- Read movement input ---
    const fwdInput = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    const strafeInput = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdX = -sinY;
    const fwdZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;
    let wishX = fwdX * fwdInput + rightX * strafeInput;
    let wishZ = fwdZ * fwdInput + rightZ * strafeInput;
    let wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-5) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }
    const fwdDot = wishLen > 1e-5 ? fwdX * wishX + fwdZ * wishZ : 0;

    // --- Edge-triggered actions ---
    const jumpPressed = input.consumePressed('jump');
    const sprintPressed = input.consumePressed('sprint');
    const rawCrouchPressed = input.consumePressed('crouch');
    const rawCrouchHeld = input.isDown('crouch');
    if (!rawCrouchHeld) this.ignoreCrouchUntilRelease = false;
    const crouchHeld = rawCrouchHeld && !this.ignoreCrouchUntilRelease;
    const crouchPressed = rawCrouchPressed && !this.ignoreCrouchUntilRelease;
    const adsHeld = input.isDown('ads');
    const fireHeld = input.isDown('fire');
    const combatBlock = adsHeld || fireHeld;

    if (jumpPressed) lsm.jumpBuffer = MOVE.jumpBufferTime;

    // Sprint double-tap / Shift-while-sprinting → tactical sprint.
    if (sprintPressed && fwdInput > 0) {
      if (lsm.state === 'sprint' && lsm.canStartTacSprint() && this.grounded) {
        lsm.startTacSprint(this.tacDurationMult);
      } else if (lsm.sprintTapTimer > 0 && lsm.canStartTacSprint() && this.grounded && (lsm.state === 'walk' || lsm.state === 'idle')) {
        lsm.startTacSprint(this.tacDurationMult);
      }
      lsm.sprintTapTimer = 0.32;
    }

    // --- Crouch / slide / dive initiation ---
    let jumpConsumedByCancel = false;
    if (crouchPressed && this.grounded) {
      if (lsm.state === 'sprint' || lsm.state === 'tacSprint') {
        const dirX = wishLen > 0 ? wishX : fwdX;
        const dirZ = wishLen > 0 ? wishZ : fwdZ;
        lsm.endTacSprint();
        lsm.startSlide(dirX, dirZ);
        this.velocity.x = lsm.slideDirX * MOVE.slideImpulse;
        this.velocity.z = lsm.slideDirZ * MOVE.slideImpulse;
        this.slideStartedThisTick = true;
      } else if (lsm.state === 'prone') {
        if (this.canStand()) lsm.set('idle');
      }
    }

    // --- Active slide update ---
    if (lsm.state === 'slide') {
      lsm.slideTime += dt;
      const inCancelWindow = lsm.slideTime >= MOVE.slideCancelStart && lsm.slideTime <= MOVE.slideCancelEnd;
      // Space (jump) cancels the slide with preserved momentum.
      if (jumpPressed && inCancelWindow) {
        this.cancelSlide(input, fwdInput, false);
        jumpConsumedByCancel = true;
        lsm.jumpBuffer = 0;
      } else if (crouchPressed && !this.slideStartedThisTick && inCancelWindow) {
        // Secondary C press cancels the slide and suppresses crouch until release.
        this.cancelSlide(input, fwdInput, true);
        jumpConsumedByCancel = true;
      } else if (rawCrouchHeld && lsm.slideTime >= MOVE.diveHoldDelay) {
        // Holding C while sliding launches into a 360° dive.
        const dirX = wishLen > 0 ? wishX : lsm.slideDirX;
        const dirZ = wishLen > 0 ? wishZ : lsm.slideDirZ;
        lsm.startDive(dirX, dirZ);
        this.velocity.x = lsm.slideDirX * MOVE.diveHorizontal;
        this.velocity.z = lsm.slideDirZ * MOVE.diveHorizontal;
        this.velocity.y = MOVE.diveUp;
        this.grounded = false;
      } else if (lsm.slideTime >= MOVE.slideDuration) {
        const endSpeed = MOVE.slideImpulse * Math.exp(-SLIDE_DECAY * lsm.slideTime);
        this.velocity.x = lsm.slideDirX * endSpeed;
        this.velocity.z = lsm.slideDirZ * endSpeed;
        lsm.set(crouchHeld ? 'crouch' : wishLen > 0 ? 'walk' : 'idle');
      }
      if (lsm.state === 'slide') {
        // Locked slide velocity decays exponentially 9.8 → 2.6 m/s over 0.82s.
        const sp = MOVE.slideImpulse * Math.exp(-SLIDE_DECAY * lsm.slideTime);
        this.velocity.x = lsm.slideDirX * sp;
        this.velocity.z = lsm.slideDirZ * sp;
        if (this.grounded) this.velocity.y = 0;
      }
    }

    // --- Prone exit ---
    if (lsm.state === 'prone' && (crouchPressed || jumpPressed) && this.canStand()) {
      lsm.set('idle');
      if (jumpPressed) lsm.jumpBuffer = 0;
    }

    // --- Jump buffer & contextual mantle ---
    if (!jumpConsumedByCancel && lsm.jumpBuffer > 0 && lsm.state !== 'slide' && lsm.state !== 'dive' && lsm.state !== 'prone') {
      const dirX = wishLen > 0 ? wishX : fwdX;
      const dirZ = wishLen > 0 ? wishZ : fwdZ;
      if (this.tryMantle(dirX, dirZ)) {
        lsm.jumpBuffer = 0;
      } else if (this.grounded) {
        this.velocity.y = MOVE.jumpVelocity;
        this.grounded = false;
        if (lsm.state === 'tacSprint') lsm.endTacSprint();
        lsm.set('jump');
        lsm.jumpBuffer = 0;
      }
    }

    // --- Grounded / airborne locomotion states ---
    const wasSprintLike = lsm.state === 'sprint' || lsm.state === 'tacSprint';
    if (lsm.state === 'tacSprint') {
      const stillValid = this.grounded && input.isDown('sprint') && fwdInput > 0 && fwdDot > 0.5 && !combatBlock && !crouchHeld && lsm.tacTimeLeft > 0;
      if (!stillValid) {
        if (combatBlock) lsm.justBrokeSprintFrom = 'tacSprint';
        lsm.endTacSprint();
        lsm.set(combatBlock ? (wishLen > 0 ? 'walk' : 'idle') : crouchHeld ? 'crouch' : wishLen > 0 ? 'walk' : 'idle');
      }
    } else if (wasSprintLike) {
      if (combatBlock) {
        lsm.justBrokeSprintFrom = 'sprint';
        lsm.endTacSprint();
        lsm.set(wishLen > 0 ? 'walk' : 'idle');
      } else if (!input.isDown('sprint') || fwdInput <= 0 || crouchHeld) {
        lsm.endTacSprint();
        lsm.set(crouchHeld && this.grounded ? 'crouch' : this.grounded ? (wishLen > 0 ? 'walk' : 'idle') : 'jump');
      }
    }

    if (this.grounded && lsm.state !== 'slide' && lsm.state !== 'dive' && lsm.state !== 'prone' && lsm.state !== 'tacSprint') {
      if (crouchHeld && lsm.state !== 'crouch') {
        lsm.set('crouch');
      } else if (lsm.state === 'crouch' && !crouchHeld) {
        if (this.canStand()) lsm.set(wishLen > 0 ? 'walk' : 'idle');
      } else if (input.isDown('sprint') && fwdInput > 0 && fwdDot > 0.65 && !combatBlock && !crouchHeld) {
        lsm.set('sprint');
      } else if (lsm.state === 'sprint' && (!input.isDown('sprint') || fwdInput <= 0)) {
        lsm.set(wishLen > 0 ? 'walk' : 'idle');
      } else if (lsm.state !== 'crouch') {
        lsm.set(wishLen > 0 ? 'walk' : 'idle');
      }
    }

    // --- Desired horizontal speed ---
    let wishSpeed = 0;
    const moveMult = this.weaponMoveSpeedMult * this.speedMult;
    if (lsm.state === 'crouch') {
      wishSpeed = MOVE.crouchSpeed * this.crouchSpeedMult * this.weaponMoveSpeedMult * this.speedMult;
    } else if (lsm.state === 'sprint') {
      wishSpeed = MOVE.sprintSpeed * moveMult;
    } else if (lsm.state === 'tacSprint') {
      wishSpeed = MOVE.tacSprintSpeed * moveMult;
    } else if (lsm.state === 'prone') {
      wishSpeed = 1.4 * this.weaponMoveSpeedMult;
    } else if (lsm.state === 'slide' || lsm.state === 'dive') {
      wishSpeed = 0;
    } else {
      const localFwd = fwdInput >= 0 ? fwdInput * MOVE.walkForward : fwdInput * MOVE.walkBack;
      const localStrafe = strafeInput * MOVE.walkStrafe;
      wishSpeed = Math.min(MOVE.walkForward, Math.hypot(localFwd, localStrafe));
      wishSpeed *= moveMult * (1 - this.adsProgress * 0.38);
    }

    // --- Horizontal acceleration / friction / air control ---
    const targetVX = wishX * wishSpeed;
    const targetVZ = wishZ * wishSpeed;
    if (this.grounded && lsm.state !== 'slide' && lsm.state !== 'dive') {
      if (wishLen > 1e-5) {
        const curSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        const preserving = this.momentumPreserve > 0 && curSpeed > wishSpeed;
        if (!preserving) {
          const dvx = targetVX - this.velocity.x;
          const dvz = targetVZ - this.velocity.z;
          const dvLen = Math.hypot(dvx, dvz);
          const maxDelta = MOVE.groundAccel * dt;
          if (dvLen <= maxDelta) {
            this.velocity.x = targetVX;
            this.velocity.z = targetVZ;
          } else {
            this.velocity.x += (dvx / dvLen) * maxDelta;
            this.velocity.z += (dvz / dvLen) * maxDelta;
          }
        } else {
          // Preserve slide-cancel momentum while gently aligning to input.
          this.velocity.x += (targetVX - this.velocity.x) * Math.min(1, dt * 1.2);
          this.velocity.z += (targetVZ - this.velocity.z) * Math.min(1, dt * 1.2);
        }
      } else {
        const sp = Math.hypot(this.velocity.x, this.velocity.z);
        if (sp > 0.001) {
          const drop = Math.min(sp, MOVE.friction * dt);
          this.velocity.x *= (sp - drop) / sp;
          this.velocity.z *= (sp - drop) / sp;
        } else {
          this.velocity.x = 0;
          this.velocity.z = 0;
        }
      }
    } else if (!this.grounded && lsm.state !== 'dive' && lsm.state !== 'mantle') {
      // Air control: snappy direction changes but momentum is preserved.
      const airAccel = 14;
      if (wishLen > 1e-5) {
        const airSpeed = MOVE.walkForward * moveMult;
        const tvx = wishX * airSpeed;
        const tvz = wishZ * airSpeed;
        const dvx = tvx - this.velocity.x;
        const dvz = tvz - this.velocity.z;
        const dvLen = Math.hypot(dvx, dvz);
        const maxDelta = airAccel * dt;
        if (dvLen > 1e-5) {
          const step = Math.min(dvLen, maxDelta * (dvLen > 4 ? 0.35 : 1));
          this.velocity.x += (dvx / dvLen) * step;
          this.velocity.z += (dvz / dvLen) * step;
        }
      }
    }

    // --- Gravity & collision-resolved movement ---
    const wasGrounded = this.grounded;
    if (!this.grounded) {
      const g = this.velocity.y > 0 ? MOVE.gravityAscent : MOVE.gravityDescent;
      this.velocity.y -= g * dt;
      if (this.velocity.y < -42) this.velocity.y = -42;
    } else if (this.velocity.y < 0) {
      this.velocity.y = 0;
    }

    const capsuleHeight = lsm.capsuleHeight;
    const dy = this.grounded ? 0 : this.velocity.y * dt;
    const fallSpeed = -this.velocity.y;
    const result = moveCapsule(
      this.world, this.position, this.velocity.x * dt, dy, this.velocity.z * dt,
      MOVE.radius, capsuleHeight, wasGrounded, MOVE.stepHeight,
    );
    this.lastFloorMaterial = result.floorMaterial;
    this.grounded = result.grounded;
    if (result.hitCeiling && this.velocity.y > 0) this.velocity.y = 0;

    if (!wasGrounded && result.grounded) {
      // Landing.
      const impact = Math.max(0, fallSpeed);
      this.justLanded = impact;
      if (impact > 1.2) this.rig.landingImpact(impact);
      this.velocity.y = 0;
      if (lsm.state === 'dive') {
        lsm.set('prone');
        this.velocity.x *= 0.28;
        this.velocity.z *= 0.28;
      } else if (lsm.state === 'jump') {
        if (input.isDown('sprint') && fwdInput > 0 && !combatBlock && !crouchHeld) lsm.set('sprint');
        else lsm.set(crouchHeld ? 'crouch' : wishLen > 0 ? 'walk' : 'idle');
      }
      // Buffered jump: fires on the exact landing tick.
      if (lsm.jumpBuffer > 0 && lsm.state !== 'prone' && lsm.state !== 'slide') {
        if (!this.tryMantle(wishLen > 0 ? wishX : fwdX, wishLen > 0 ? wishZ : fwdZ)) {
          this.velocity.y = MOVE.jumpVelocity;
          this.grounded = false;
          lsm.set('jump');
          lsm.jumpBuffer = 0;
        }
      }
    }
    if (this.grounded && lsm.state === 'jump') {
      lsm.set(wishLen > 0 ? 'walk' : 'idle');
    }

    // Ceiling check before letting the capsule grow back to standing height.
    if (lsm.state === 'crouch' && !crouchHeld) {
      if (!this.world.isCapsuleFree(this.position.x, this.position.y, this.position.z, MOVE.radius, MOVE.standHeight)) {
        lsm.set('crouch');
      }
    }

    lsm.tickStamina(dt);
    if (lsm.state === 'tacSprint' && lsm.tacTimeLeft <= 0) {
      lsm.endTacSprint();
      lsm.set(input.isDown('sprint') && fwdInput > 0 && !combatBlock ? 'sprint' : wishLen > 0 ? 'walk' : 'idle');
    }

    // Smooth eye-height transition.
    const targetEye = lsm.targetEye;
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-dt * 17));
    if (Math.abs(this.eyeHeight - targetEye) < 0.002) this.eyeHeight = targetEye;

    this.finishCameraUpdate(dt, settings);
  }

  private finishCameraUpdate(dt: number, settings: Settings): void {
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const localRightVel = this.velocity.x * cosY - this.velocity.z * sinY;
    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const baseFov = settings.fov;
    this.rig.updateCamera(
      dt, this.yaw, this.pitch, this.eyeHeight, this.lsm.state, this.grounded, horizontalSpeed,
      localRightVel, this.adsProgress, baseFov, this.adsZoom, this.lastFloorMaterial,
    );
    this.rig.applyCameraPosition(this.position.x, this.position.y, this.position.z, this.eyeHeight, this.yaw, this.cameraSnap);
    this.cameraSnap = false;
  }

  private cancelSlide(input: InputManager, fwdInput: number, viaCrouch: boolean): void {
    const lsm = this.lsm;
    const sp = MOVE.slideImpulse * Math.exp(-SLIDE_DECAY * lsm.slideTime);
    this.velocity.x = lsm.slideDirX * sp;
    this.velocity.z = lsm.slideDirZ * sp;
    lsm.slideTime = 0;
    this.momentumPreserve = 0.42;
    if (viaCrouch) this.ignoreCrouchUntilRelease = true;
    if (input.isDown('sprint') && fwdInput > 0) lsm.set('sprint');
    else lsm.set('walk');
  }

  private canStand(): boolean {
    const feet = this.lsm.state === 'prone' || this.lsm.state === 'slide' ? this.position.y : this.position.y;
    return this.world.isCapsuleFree(this.position.x, feet, this.position.z, MOVE.radius, MOVE.standHeight);
  }

  /** Contextual vault: probes ahead for a ledge 0.45–1.45m up with standing headroom. */
  private tryMantle(dirX: number, dirZ: number): boolean {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-5) return false;
    const nx = dirX / len;
    const nz = dirZ / len;
    for (const dist of [MOVE.radius + 0.2, MOVE.radius + 0.52]) {
      const px = this.position.x + nx * dist;
      const pz = this.position.z + nz * dist;
      const top = this.world.ledgeHeightAt(px, pz, this.position.y, MOVE.radius, 0.45, MOVE.mantleMaxHeight);
      if (top !== null) {
        this.lsm.startMantle({
          fromX: this.position.x, fromY: this.position.y, fromZ: this.position.z,
          toX: px, toY: top + 0.01, toZ: pz,
        });
        this.velocity.set(0, 0, 0);
        this.grounded = false;
        return true;
      }
    }
    return false;
  }
}
