import * as THREE from 'three';
import type { InputManager } from '../core/InputManager';
import type { PlayerController } from '../player/PlayerController';
import { MOVE } from '../player/LocomotionStateMachine';
import { RecoilSystem } from './RecoilSystem';
import { resolveWeapon } from './GunsmithSystem';
import {
  CAMO_INFO, WEAPONS, type CamoId, type FireMode, type ResolvedWeaponStats, type WeaponDefinition,
} from './WeaponDefinitions';
import { buildWeaponModel, type WeaponModel } from './WeaponMeshBuilder';
import type { ShotSpec } from './BallisticsEngine';
import { makeShotSpec } from './BallisticsEngine';
import { fireModeLabel } from './GunsmithSystem';
import type { LoadoutManager } from '../player/LoadoutManager';

export interface CombatModifiers {
  reloadMult: number;
  swapMult: number;
  fireRateMult: number;
  swapOverrideMs?: number;
  adsMult?: number;
}

export const DEFAULT_COMBAT_MODIFIERS: CombatModifiers = {
  reloadMult: 1,
  swapMult: 1,
  fireRateMult: 1,
};

export interface WeaponCallbacks {
  onFire: (specs: ShotSpec[], stats: ResolvedWeaponStats, isAds: boolean) => void;
  onReloadStart: (stats: ResolvedWeaponStats, duration: number) => void;
  onReloadEnd: (stats: ResolvedWeaponStats) => void;
  onDryFire: (stats: ResolvedWeaponStats) => void;
  onFireMode: (label: string, stats: ResolvedWeaponStats) => void;
  onSwap: (stats: ResolvedWeaponStats) => void;
}

export interface WeaponSlotState {
  def: WeaponDefinition;
  baseStats: ResolvedWeaponStats;
  stats: ResolvedWeaponStats;
  attachmentIds: string[];
  camo: CamoId;
  upgraded: boolean;
  mag: number;
  reserve: number;
}

export interface WeaponHudState {
  weaponName: string;
  shortName: string;
  fireMode: string;
  mag: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  adsProgress: number;
  spreadDeg: number;
  upgraded: boolean;
  slotIndex: number;
  opticType: string;
  zoom: number;
  suppressed: boolean;
}

const scratchOrigin = new THREE.Vector3();
const scratchForward = new THREE.Vector3();
const scratchRight = new THREE.Vector3();
const scratchUp = new THREE.Vector3();
const scratchMuzzle = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();

function d2r(deg: number): number {
  return (deg * Math.PI) / 180;
}

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * Weapon state machine: equip/holster, fire-rate clock, auto/semi/burst modes,
 * ADS transitions, sprint-out delay, reloads, recoil and viewmodel presentation.
 */
export class WeaponController {
  readonly recoil = new RecoilSystem();
  readonly viewRoot = new THREE.Group();
  readonly slots: [WeaponSlotState, WeaponSlotState];

  private readonly camera: THREE.PerspectiveCamera;
  private readonly player: PlayerController;
  private readonly callbacks: WeaponCallbacks;
  private model: WeaponModel | null = null;
  private slotIndex = 0;
  private stats: ResolvedWeaponStats;
  private fireModeIndex = 0;
  private fireCooldown = 0;
  private burstPause = 0;
  private burstRemaining = 0;
  private burstNeedsRelease = false;
  private fireBuffer = 0;
  private reloadTimer = 0;
  private reloadDuration = 0;
  private equipTimer = 0;
  private equipDuration = 0.3;
  adsProgress = 0;
  private sprintOutTimer = 0;
  private bloom = 0;
  private flashTimer = 0;
  private worldTime = 0;
  private holdBreath = false;
  private hidden = false;
  private modifiers: CombatModifiers = { ...DEFAULT_COMBAT_MODIFIERS };
  private currentSpreadDeg = 1;
  private dryFireCooldown = 0;
  sourceId = 'player';
  sourceTeam = 0;

  constructor(camera: THREE.PerspectiveCamera, player: PlayerController, callbacks: WeaponCallbacks) {
    this.camera = camera;
    this.player = player;
    this.callbacks = callbacks;
    this.viewRoot.name = 'viewmodel-root';
    this.camera.add(this.viewRoot);
    this.slots = [this.createEmptySlot('m4a1'), this.createEmptySlot('x12')];
    this.stats = this.slots[0].stats;
  }

  private createEmptySlot(weaponId: string): WeaponSlotState {
    const base = resolveWeapon(weaponId, []);
    const def = base.def;
    return {
      def, baseStats: base, stats: base, attachmentIds: [], camo: 'factory', upgraded: false,
      mag: base.magSize, reserve: base.reserveAmmo,
    };
  }

  /** Rebuild both weapon slots from a loadout and equip the primary instantly. */
  init(loadout: LoadoutManager): void {
    this.disposeModel();
    const defs = loadout.slots;
    for (let i = 0; i < 2; i++) {
      const def = defs[i]!;
      const attachmentIds = loadout.getAttachments(def.id);
      const base = resolveWeapon(def.id, attachmentIds);
      this.slots[i] = {
        def,
        baseStats: base,
        stats: base,
        attachmentIds,
        camo: loadout.getCamo(def.id),
        upgraded: false,
        mag: base.magSize,
        reserve: base.reserveAmmo,
      };
    }
    this.recoil.reset();
    this.equipSlot(0, true);
  }

  /** Zombies wall-buy / Mystery Box: replace the primary slot with a new weapon and equip it. */
  grantWeapon(weaponId: string, attachmentIds: string[] = [], camo: CamoId = 'factory'): boolean {
    if (!WEAPONS[weaponId]) return false;
    const base = resolveWeapon(weaponId, attachmentIds);
    this.slots[0] = {
      def: base.def,
      baseStats: base,
      stats: base,
      attachmentIds: [...attachmentIds],
      camo,
      upgraded: false,
      mag: base.magSize,
      reserve: base.reserveAmmo,
    };
    this.equipSlot(0, true);
    return true;
  }

  setCombatModifiers(mods: Partial<CombatModifiers>): void {
    this.modifiers = { ...this.modifiers, ...mods };
  }

  resetModifiers(): void {
    this.modifiers = { ...DEFAULT_COMBAT_MODIFIERS };
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) this.viewRoot.visible = false;
  }

  resetForSpawn(fullAmmo = true): void {
    this.recoil.reset();
    this.burstRemaining = 0;
    this.burstNeedsRelease = false;
    this.fireBuffer = 0;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.fireCooldown = 0;
    this.sprintOutTimer = 0;
    this.bloom = 0;
    this.adsProgress = 0;
    this.hidden = false;
    for (const slot of this.slots) {
      slot.mag = slot.stats.magSize;
      if (fullAmmo) slot.reserve = slot.stats.reserveAmmo;
    }
    this.equipSlot(0, true);
  }

  private disposeModel(): void {
    if (this.model) {
      this.model.dispose();
      this.model = null;
    }
  }

  private equipSlot(index: number, instant: boolean): void {
    this.disposeModel();
    this.slotIndex = index;
    const slot = this.slots[index]!;
    this.stats = slot.stats;
    this.fireModeIndex = 0;
    this.burstRemaining = 0;
    this.burstNeedsRelease = false;
    this.burstPause = 0;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.adsProgress = 0;
    this.fireCooldown = 0;
    this.bloom = 0;
    this.fireBuffer = 0;
    this.buildModel();
    this.player.weaponMoveSpeedMult = this.stats.moveSpeedMult;
    if (instant) {
      this.equipTimer = 0;
      this.equipDuration = 0.001;
    } else {
      const swapMs = this.modifiers.swapOverrideMs ?? this.stats.swapMs * this.modifiers.swapMult;
      this.equipDuration = Math.max(0.06, swapMs / 1000);
      this.equipTimer = this.equipDuration;
    }
    this.updateReticleUniforms();
    this.callbacks.onSwap(this.stats);
  }

  private buildModel(): void {
    const slot = this.slots[this.slotIndex]!;
    const model = buildWeaponModel(slot.stats, {
      camo: slot.camo,
      upgraded: slot.upgraded,
      includeArms: true,
    });
    model.group.visible = true;
    this.viewRoot.add(model.group);
    this.viewRoot.visible = !this.hidden;
    this.model = model;
  }

  private updateReticleUniforms(): void {
    if (!this.model?.reticle) return;
    this.model.reticle.uniforms.uParallax.value.copy(this.player.rig.reticleParallax);
    this.model.reticle.uniforms.uOpacity.value = 0.7 + this.adsProgress * 0.3;
  }

  /** Rebuild the current weapon model after a camo change (Gunsmith preview helper). */
  refreshAppearance(): void {
    this.buildModel();
  }

  /** Pack-a-Punch: doubled damage, boosted velocity/range and neon-camo visuals. */
  upgradeCurrent(): boolean {
    const slot = this.slots[this.slotIndex]!;
    if (slot.upgraded) return false;
    slot.upgraded = true;
    // Re-resolve from base so repeated text is stable, then apply 2x damage.
    const base = resolveWeapon(slot.def.id, slot.attachmentIds);
    const upgraded: ResolvedWeaponStats = {
      ...base,
      damage: {
        head: Math.round(base.damage.head * 2),
        chest: Math.round(base.damage.chest * 2),
        limb: Math.round(base.damage.limb * 2),
      },
      muzzleVelocity: base.muzzleVelocity * 1.15,
      range: base.range * 1.3,
      penetrationBonus: base.penetrationBonus + 0.1,
    };
    slot.stats = upgraded;
    slot.mag = upgraded.magSize;
    slot.reserve = upgraded.reserveAmmo;
    if (this.slotIndex === this.slots.indexOf(slot)) {
      this.stats = upgraded;
      this.disposeModel();
      this.buildModel();
      this.player.weaponMoveSpeedMult = this.stats.moveSpeedMult;
    }
    return true;
  }

  addAmmo(magazines = 1): void {
    const slot = this.slots[this.slotIndex]!;
    const maxReserve = slot.stats.reserveAmmo;
    slot.reserve = Math.min(maxReserve, slot.reserve + slot.stats.magSize * magazines);
  }

  refillAll(): void {
    for (const slot of this.slots) {
      slot.mag = slot.stats.magSize;
      slot.reserve = slot.stats.reserveAmmo;
    }
  }

  startReload(): boolean {
    if (this.reloadTimer > 0 || this.equipTimer > 0) return false;
    const slot = this.slots[this.slotIndex]!;
    if (slot.mag >= this.stats.magSize || slot.reserve <= 0) return false;
    const duration = Math.max(0.35, (this.stats.reloadMs / 1000) * this.modifiers.reloadMult);
    this.reloadDuration = duration;
    this.reloadTimer = duration;
    this.burstRemaining = 0;
    this.burstNeedsRelease = false;
    this.adsProgress = 0;
    this.callbacks.onReloadStart(this.stats, duration);
    return true;
  }

  private finishReload(): void {
    const slot = this.slots[this.slotIndex]!;
    const need = this.stats.magSize - slot.mag;
    const take = Math.min(need, slot.reserve);
    slot.mag += take;
    slot.reserve -= take;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.callbacks.onReloadEnd(this.stats);
  }

  private cancelReload(): void {
    this.reloadTimer = 0;
    this.reloadDuration = 0;
  }

  get currentSlot(): WeaponSlotState {
    return this.slots[this.slotIndex]!;
  }

  get currentStats(): ResolvedWeaponStats {
    return this.stats;
  }

  get isReloading(): boolean {
    return this.reloadTimer > 0;
  }

  get getReloadProgress(): number {
    return this.reloadTimer > 0 && this.reloadDuration > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0;
  }

  get getEquipProgress(): number {
    return this.equipTimer > 0 && this.equipDuration > 0 ? 1 - this.equipTimer / this.equipDuration : 1;
  }

  get currentFireMode(): FireMode {
    return this.stats.fireModes[this.fireModeIndex] ?? this.stats.fireModes[0] ?? 'auto';
  }

  get fireModeName(): string {
    return fireModeLabel(this.currentFireMode, this.stats.burstCount);
  }

  get spreadDeg(): number {
    return this.currentSpreadDeg;
  }

  get isHoldBreath(): boolean {
    return this.holdBreath;
  }

  getHudState(): WeaponHudState {
    const slot = this.slots[this.slotIndex]!;
    return {
      weaponName: this.stats.name,
      shortName: this.stats.shortName,
      fireMode: this.fireModeName,
      mag: slot.mag,
      reserve: slot.reserve,
      reloading: this.reloadTimer > 0,
      reloadProgress: this.getReloadProgress,
      adsProgress: this.adsProgress,
      spreadDeg: this.currentSpreadDeg,
      upgraded: slot.upgraded,
      slotIndex: this.slotIndex,
      opticType: this.stats.optic.type,
      zoom: this.stats.zoom,
      suppressed: this.stats.suppressed,
    };
  }

  private computeMovementPenalty(isAds: boolean): number {
    const speed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
    const moveFactor = Math.max(0, Math.min(1.6, speed / MOVE.walkForward));
    return isAds ? moveFactor * 0.18 : moveFactor * 0.85;
  }

  private updateSpreadEstimate(adsEase: number): void {
    const base = this.stats.hipSpread + (this.stats.adsSpread - this.stats.hipSpread) * adsEase;
    this.currentSpreadDeg = base + this.computeMovementPenalty(adsEase > 0.5) + this.bloom * (1 - adsEase * 0.5);
  }

  update(dt: number, input: InputManager, canAct: boolean): void {
    this.worldTime += dt;
    let firedThisTick = false;

    // Timers always tick.
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.burstPause > 0) this.burstPause = Math.max(0, this.burstPause - dt);
    if (this.dryFireCooldown > 0) this.dryFireCooldown = Math.max(0, this.dryFireCooldown - dt);
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0 && this.model) this.model.muzzleFlash.visible = false;
    }
    if (this.equipTimer > 0) this.equipTimer = Math.max(0, this.equipTimer - dt);
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) this.finishReload();
    }
    const adsEaseNow = smoothstep01(this.adsProgress);
    this.bloom = Math.max(0, this.bloom - dt * (3.4 - adsEaseNow * 1.2));

    if (canAct) {
      // Sprint-out delay when player breaks from a sprint due to ADS/fire.
      const broke = this.player.lsm.justBrokeSprintFrom;
      if (broke) {
        const delay = (broke === 'tacSprint' ? MOVE.sprintOutTac : MOVE.sprintOutSprint) * this.stats.sprintToFireMult;
        this.sprintOutTimer = Math.max(this.sprintOutTimer, delay);
        this.player.lsm.justBrokeSprintFrom = null;
      }
    }
    if (this.sprintOutTimer > 0) this.sprintOutTimer = Math.max(0, this.sprintOutTimer - dt);

    if (canAct) {
      // --- Weapon swap ---
      if (input.consumePressed('swap') && this.equipTimer <= 0) {
        this.equipSlot(1 - this.slotIndex, false);
      }
      // --- Fire-mode selector ---
      if (input.consumePressed('fireMode') && this.equipTimer <= 0 && this.reloadTimer <= 0) {
        this.fireModeIndex = (this.fireModeIndex + 1) % this.stats.fireModes.length;
        this.burstRemaining = 0;
        this.burstNeedsRelease = false;
        this.callbacks.onFireMode(this.fireModeName, this.stats);
      }
      // --- Reload ---
      if (input.consumePressed('reload')) {
        this.startReload();
      }

      // --- ADS state machine ---
      const adsWanted = input.isDown('ads') && this.equipTimer <= 0 && this.reloadTimer <= 0 && this.player.state !== 'mantle';
      const canAds = adsWanted && this.sprintOutTimer <= 0;
      if (canAds) {
        const adsTime = Math.max(0.05, (this.stats.adsMs / 1000) * (this.modifiers.adsMult ?? 1));
        this.adsProgress = Math.min(1, this.adsProgress + dt / adsTime);
      } else {
        const adsTime = Math.max(0.05, (this.stats.adsMs / 1000) * (this.modifiers.adsMult ?? 1));
        this.adsProgress = Math.max(0, this.adsProgress - dt / (adsTime * 0.65));
      }

      // --- Trigger buffering ---
      const pressed = input.wasPressed('fire');
      const triggerHeld = input.isDown('fire');
      if (pressed) this.fireBuffer = 0.2;
      else if (this.fireBuffer > 0) this.fireBuffer = Math.max(0, this.fireBuffer - dt);

      const slot = this.slots[this.slotIndex]!;
      const ready = this.equipTimer <= 0 && this.reloadTimer <= 0 && this.player.state !== 'mantle' && this.sprintOutTimer <= 0;
      const mode = this.currentFireMode;

      // Empty magazine: dry fire and auto-reload.
      if (ready && slot.mag <= 0 && this.fireCooldown <= 0 && this.dryFireCooldown <= 0 &&
        (mode === 'auto' ? triggerHeld : this.fireBuffer > 0)) {
        this.fireBuffer = 0;
        this.dryFireCooldown = 0.25;
        this.fireCooldown = 0.18;
        this.callbacks.onDryFire(this.stats);
        if (slot.reserve > 0) this.startReload();
      } else if (mode === 'burst') {
        if (!triggerHeld) this.burstNeedsRelease = false;
        if (ready && this.fireBuffer > 0 && this.burstRemaining === 0 && !this.burstNeedsRelease && this.fireCooldown <= 0) {
          this.burstRemaining = this.stats.burstCount;
          this.fireBuffer = 0;
        }
        if (this.burstRemaining > 0 && this.fireCooldown <= 0 && this.equipTimer <= 0 && this.reloadTimer <= 0) {
          if (this.tryShoot()) {
            firedThisTick = true;
            this.burstRemaining--;
            if (this.burstRemaining <= 0) {
              this.fireCooldown += 0.18;
              if (triggerHeld) this.burstNeedsRelease = true;
            }
          } else {
            this.burstRemaining = 0;
          }
        }
      } else if (mode === 'auto') {
        if (ready && triggerHeld && this.fireCooldown <= 0 && slot.mag > 0) {
          if (this.tryShoot()) firedThisTick = true;
        }
        this.fireBuffer = 0;
      } else {
        // Semi-auto, pump action, bolt action: one shot per press.
        if (ready && this.fireBuffer > 0 && this.fireCooldown <= 0 && slot.mag > 0) {
          if (this.tryShoot()) firedThisTick = true;
        }
      }

      // Hold breath for sniper scopes.
      this.holdBreath = input.isDown('sprint') && this.adsProgress > 0.55 && this.stats.optic.type === 'sniper';
    } else {
      // Lower the weapon when inactive.
      if (this.adsProgress > 0) this.adsProgress = Math.max(0, this.adsProgress - dt * 3.5);
      this.holdBreath = false;
    }

    // Recoil recovery when not firing.
    this.recoil.update(dt, firedThisTick, (dp, dy) => {
      this.player.applyRecoil(dp, dy);
    });

    // FOV / ADS state for camera.
    const adsEase = smoothstep01(this.adsProgress);
    this.player.setAdsState(this.adsProgress, this.stats.zoom, this.stats.optic.type === 'sniper');
    this.updateSpreadEstimate(adsEase);

    // Viewmodel pose.
    const horizontalSpeed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
    this.player.rig.updateViewmodel(this.viewRoot, this.model, {
      dt,
      worldTime: this.worldTime,
      adsProgress: this.adsProgress,
      state: this.player.state,
      grounded: this.player.grounded,
      horizontalSpeed,
      reloadProgress: this.getReloadProgress,
      reloading: this.reloadTimer > 0,
      equipProgress: this.getEquipProgress,
      holdBreath: this.holdBreath,
    });
    if (this.hidden) this.viewRoot.visible = false;
    this.updateReticleUniforms();
  }

  private nextCooldown(): number {
    const rpm = Math.max(1, this.stats.rpm * this.modifiers.fireRateMult);
    return 60 / rpm;
  }

  private tryShoot(): boolean {
    const slot = this.slots[this.slotIndex]!;
    if (slot.mag <= 0) return false;
    slot.mag--;
    this.fireCooldown = this.nextCooldown();
    const adsEase = smoothstep01(this.adsProgress);
    const isAds = this.adsProgress > 0.5;

    // Camera basis (updates world matrices for the current tick).
    this.camera.getWorldPosition(scratchOrigin);
    this.camera.getWorldQuaternion(scratchQuat);
    scratchForward.set(0, 0, -1).applyQuaternion(scratchQuat).normalize();
    scratchRight.set(1, 0, 0).applyQuaternion(scratchQuat).normalize();
    scratchUp.set(0, 1, 0).applyQuaternion(scratchQuat).normalize();

    if (this.model) {
      this.model.muzzle.getWorldPosition(scratchMuzzle);
      this.model.muzzleFlash.visible = true;
      this.model.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      const flashScale = (this.stats.suppressed ? 0.38 : 1) * (0.8 + Math.random() * 0.45);
      this.model.muzzleFlash.scale.setScalar(flashScale);
      this.flashTimer = this.stats.suppressed ? 0.028 : 0.05;
    } else {
      scratchMuzzle.copy(scratchOrigin).addScaledVector(scratchForward, 0.7).addScaledVector(scratchRight, 0.12).addScaledVector(scratchUp, -0.1);
    }

    const movePenalty = this.computeMovementPenalty(isAds);
    const spreadDeg = Math.max(0.01, this.stats.hipSpread + (this.stats.adsSpread - this.stats.hipSpread) * adsEase + movePenalty + this.bloom * (1 - adsEase * 0.5));
    const spreadRad = d2r(spreadDeg);

    const pellets = Math.max(1, this.stats.pellets);
    const specs: ShotSpec[] = [];
    const baseDamage = { ...this.stats.damage };
    const muzzlePos = scratchMuzzle.clone();
    for (let p = 0; p < pellets; p++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.tan(spreadRad) * Math.sqrt(Math.random());
      const dir = scratchForward.clone()
        .addScaledVector(scratchRight, Math.cos(angle) * radius)
        .addScaledVector(scratchUp, Math.sin(angle) * radius)
        .normalize();
      specs.push(makeShotSpec({
        sourceId: this.sourceId,
        sourceTeam: this.sourceTeam,
        weaponId: this.stats.id,
        weaponName: this.stats.name,
        origin: scratchOrigin.clone(),
        direction: dir,
        muzzlePosition: muzzlePos.clone(),
        damage: baseDamage,
        range: this.stats.range,
        muzzleVelocity: this.stats.muzzleVelocity,
        penetrationBonus: this.stats.penetrationBonus,
        upgraded: slot.upgraded,
        isBot: false,
        loudnessMult: this.stats.loudnessMult,
      }));
    }

    // Recoil kicks camera and springs.
    const crouched = this.player.state === 'crouch' || this.player.state === 'prone' || this.player.state === 'slide';
    const kick = this.recoil.nextShot(this.stats.recoilV, this.stats.recoilH, isAds, crouched);
    this.player.applyRecoil(kick.pitch, kick.yaw);
    this.player.rig.addViewKick(kick.visualPitch * 0.42, 0.008 + this.stats.recoilV * 0.004, (Math.random() - 0.5) * kick.visualYaw * 0.5);
    this.bloom = Math.min(3.2, this.bloom + (isAds ? 0.1 : 0.2) + this.stats.recoilV * 0.08);

    this.callbacks.onFire(specs, this.stats, isAds);
    return true;
  }

  dispose(): void {
    this.disposeModel();
    if (this.viewRoot.parent) this.viewRoot.parent.remove(this.viewRoot);
  }
}

/** Effective damage/velocity for an upgraded stat block (used by tests/UI). */
export function applyPackAPunch(stats: ResolvedWeaponStats): ResolvedWeaponStats {
  return {
    ...stats,
    damage: {
      head: Math.round(stats.damage.head * 2),
      chest: Math.round(stats.damage.chest * 2),
      limb: Math.round(stats.damage.limb * 2),
    },
    muzzleVelocity: stats.muzzleVelocity * 1.15,
    range: stats.range * 1.3,
  };
}

export function camoDisplayName(camo: CamoId): string {
  return CAMO_INFO[camo]?.name ?? camo;
}
