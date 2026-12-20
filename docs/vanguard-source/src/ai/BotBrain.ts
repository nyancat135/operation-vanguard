import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { moveCapsule } from '../physics/CapsuleSolver';
import type { BotGoal, BotPersonality, HitZone } from '../core/GameTypes';
import type { BallisticTarget, DamageApplyResult, ShotDamage, ShotSpec } from '../weapons/BallisticsEngine';
import type { NavGrid } from './NavGridGenerator';
import { CoverEvaluator } from './CoverEvaluator';
import {
  PerceptionModule,
  type NoiseEvent,
  type PerceptionTarget,
  type PerceptionWorld,
} from './PerceptionModule';
import { RagdollAssembler, buildOperatorModel, type OperatorModel } from './RagdollAssembler';

export type BotState = 'patrol' | 'engage' | 'cover' | 'reload' | 'dead';
export type PathKind = '' | 'goal' | 'engage' | 'cover' | 'investigate' | 'zombie';

export interface BotWorld {
  scene: THREE.Scene;
  collision: CollisionWorld;
  getNav(): NavGrid;
  getTargets(): readonly PerceptionTarget[];
  getGoal(bot: BotActor): BotGoal;
  isSmokeBlocked: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  getNoises(): readonly NoiseEvent[];
  onBotShot(bot: BotActor, origin: THREE.Vector3, aimPoint: THREE.Vector3): void;
  onZombieMelee(bot: BotActor): void;
  onBotDeath(
    bot: BotActor,
    killerId: string | null,
    killerTeam: number | null,
    headshot: boolean,
    weaponName: string,
    dir: THREE.Vector3,
    point: THREE.Vector3,
  ): void;
  onBotFootstep(bot: BotActor, pos: THREE.Vector3): void;
  onBotGrenade?: (bot: BotActor, target: THREE.Vector3) => void;
}

export interface BotSpawnOptions {
  position?: THREE.Vector3;
  yaw?: number;
  zombie?: boolean;
  hp?: number;
  personality?: BotPersonality;
  name?: string;
  accent?: number;
  protection?: number;
}

interface PersonalitySpec {
  weaponId: string;
  weaponName: string;
  damage: ShotDamage;
  range: number;
  shotInterval: number;
  burstCount: number;
  burstPause: number;
  spread: number;
  preferredRange: number;
  moveSpeed: number;
  magSize: number;
  reloadDuration: number;
  turnRate: number;
}

const PERSONALITY_SPECS: Record<BotPersonality, PersonalitySpec> = {
  rusher: {
    weaponId: 'mp5k', weaponName: 'MP5-K "Specter"', damage: { head: 34, chest: 21, limb: 16 }, range: 38,
    shotInterval: 0.085, burstCount: 5, burstPause: 0.42, spread: 0.032, preferredRange: 5.5,
    moveSpeed: 4.8, magSize: 24, reloadDuration: 1.7, turnRate: 8,
  },
  flanker: {
    weaponId: 'vector45', weaponName: 'Vector-45 "Viper"', damage: { head: 30, chest: 19, limb: 14 }, range: 34,
    shotInterval: 0.075, burstCount: 4, burstPause: 0.5, spread: 0.034, preferredRange: 8,
    moveSpeed: 4.4, magSize: 20, reloadDuration: 1.7, turnRate: 8,
  },
  anchor: {
    weaponId: 'm4a1', weaponName: 'M4A1-S "Vanguard"', damage: { head: 35, chest: 21, limb: 16 }, range: 48,
    shotInterval: 0.1, burstCount: 4, burstPause: 0.55, spread: 0.024, preferredRange: 14,
    moveSpeed: 3.7, magSize: 24, reloadDuration: 1.9, turnRate: 6.5,
  },
  sniper: {
    weaponId: 'mcpr300', weaponName: 'MCPR-300 "Longbow"', damage: { head: 110, chest: 52, limb: 38 }, range: 75,
    shotInterval: 1.55, burstCount: 1, burstPause: 1.4, spread: 0.006, preferredRange: 26,
    moveSpeed: 3.0, magSize: 5, reloadDuration: 2.6, turnRate: 4.5,
  },
};

const ZOMBIE_SPEC: PersonalitySpec = {
  weaponId: 'zombie', weaponName: 'Infected', damage: { head: 0, chest: 0, limb: 0 }, range: 0,
  shotInterval: 1, burstCount: 1, burstPause: 1, spread: 0, preferredRange: 0,
  moveSpeed: 3.1, magSize: 1, reloadDuration: 1, turnRate: 6,
};

const PERSONALITY_ROTATION: BotPersonality[] = ['rusher', 'anchor', 'flanker', 'sniper', 'rusher', 'flanker', 'anchor', 'rusher'];
const CALLSIGNS = ['Viper', 'Mako', 'Rook', 'Havoc', 'Cinder', 'Onyx', 'Talon', 'Bishop', 'Reaper', 'Echo', 'Slate', 'Nomad', 'Wraith', 'Kilo', 'Sable', 'Jackal'];

const scratchV1 = new THREE.Vector3();
const scratchV2 = new THREE.Vector3();
const scratchV3 = new THREE.Vector3();

/**
 * A single tactical operator or infected. Implements BallisticTarget so the
 * shared ballistics engine can hit it directly.
 */
export class BotActor implements BallisticTarget {
  readonly isPlayer = false;
  readonly radius = 0.34;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly eye = new THREE.Vector3();
  readonly accent: number;

  readonly weaponId: string;
  readonly weaponName: string;
  readonly damage: ShotDamage;
  readonly range: number;
  readonly spread: number;
  readonly shotInterval: number;
  readonly burstCount: number;
  readonly burstPause: number;
  readonly preferredRange: number;
  readonly turnRate: number;
  readonly magSize: number;
  readonly reloadDuration: number;
  moveSpeed: number;

  maxHealth: number;
  health: number;
  mag: number;
  alive = true;
  height = 1.8;
  crouching = false;
  yaw = 0;
  pitch = 0;
  state: BotState = 'patrol';
  model: OperatorModel | null = null;
  readonly perception = new PerceptionModule();

  navPath: THREE.Vector3[] = [];
  pathIndex = 0;
  pathKind: PathKind = '';
  readonly navGoal = new THREE.Vector3();
  repathAt = 0;
  forceRepath = true;

  coverPos: THREE.Vector3 | null = null;
  coverType: 'stand' | 'crouch' | null = null;
  coverUntil = 0;
  coverCheckAt = 0;

  strafeActive = false;
  strafeDir = 1;
  strafeSwitchAt = 0;

  fireCooldown = 0;
  burstRemaining = 0;
  nextBurstAt = 0;
  reloading = false;
  reloadTimer = 0;

  thinkTimer = 0;
  meleeCooldown = 0;
  grenadeCooldown = 0;
  protectionUntil = 0;
  lastDamagedAt = -999;

  stuckStrikes = 0;
  moving = false;
  speedNow = 0;
  walkPhase = 0;
  stepDistance = 0;
  visualScaleY = 1;
  zombieTint: number;

  constructor(
    private readonly manager: BotManager,
    readonly id: string,
    readonly name: string,
    readonly team: number,
    readonly personality: BotPersonality,
    readonly isZombie: boolean,
    options: BotSpawnOptions,
  ) {
    const spec = isZombie ? ZOMBIE_SPEC : PERSONALITY_SPECS[personality];
    this.weaponId = spec.weaponId;
    this.weaponName = spec.weaponName;
    this.damage = { ...spec.damage };
    this.range = spec.range;
    this.spread = spec.spread;
    this.shotInterval = spec.shotInterval;
    this.burstCount = spec.burstCount;
    this.burstPause = spec.burstPause;
    this.preferredRange = spec.preferredRange;
    this.turnRate = spec.turnRate;
    this.magSize = spec.magSize;
    this.reloadDuration = spec.reloadDuration;
    this.moveSpeed = spec.moveSpeed;
    this.zombieTint = Math.random();
    const hp = options.hp ?? 100;
    this.maxHealth = hp;
    this.health = hp;
    this.mag = this.magSize;
    this.yaw = options.yaw ?? 0;
    this.accent = options.accent ?? 0;
    this.thinkTimer = Math.random() * 0.06;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeSwitchAt = 0;
    this.protectionUntil = options.protection ?? 0;
  }

  get crouchVisualTarget(): number {
    return this.crouching ? 0.66 : 1.0;
  }

  setCrouch(value: boolean): void {
    if (this.crouching === value) return;
    this.crouching = value;
    this.height = value ? 1.15 : 1.8;
  }

  /** World-space muzzle position derived from the procedural rifle. */
  getMuzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const lx = 0.17;
    const lz = -0.82;
    return out.set(
      this.position.x + lx * c + lz * s,
      this.position.y + 1.22 * this.visualScaleY,
      this.position.z - lx * s + lz * c,
    );
  }

  takeDamage(
    amount: number,
    zone: HitZone,
    sourceId: string,
    sourceTeam: number,
    dir: THREE.Vector3,
    point: THREE.Vector3,
    spec: ShotSpec,
  ): DamageApplyResult {
    return this.manager.applyShotDamage(this, amount, zone, sourceId, sourceTeam, dir, point, spec);
  }
}

/**
 * Owns all bots: spawns models, runs staggered 20Hz utility decisions, steering,
 * cover use, burst fire, zombie melee, flashbangs, explosions and ragdoll deaths.
 */
export class BotManager {
  readonly bots: BotActor[] = [];
  private readonly ragdolls: RagdollAssembler;
  private readonly pworld: PerceptionWorld;
  private time = 0;
  private counter = 0;
  private readonly scratchOrigin = new THREE.Vector3();
  private readonly scratchAim = new THREE.Vector3();

  constructor(private readonly worldIf: BotWorld) {
    this.ragdolls = new RagdollAssembler(worldIf.scene);
    this.pworld = {
      collision: worldIf.collision,
      isSmokeBlocked: (a, b) => this.worldIf.isSmokeBlocked(a, b),
      getNoises: () => this.worldIf.getNoises(),
    };
  }

  get now(): number {
    return this.time;
  }

  get ragdollCount(): number {
    return this.ragdolls.count;
  }

  spawnBot(team: number, options: BotSpawnOptions = {}): BotActor {
    const zombie = options.zombie === true;
    const idx = this.counter++;
    const personality = options.personality ?? (zombie ? 'rusher' : PERSONALITY_ROTATION[idx % PERSONALITY_ROTATION.length]!);
    const name = options.name ?? (zombie ? `Infected ${idx + 1}` : CALLSIGNS[idx % CALLSIGNS.length]!);
    const id = zombie ? `zombie-${idx}` : `bot-${idx}`;
    if (options.position === undefined) {
      options.position = this.worldIf.getNav().nearestWalkable(0, 0);
    }
    const bot = new BotActor(this, id, name, team, personality, zombie, options);
    bot.position.copy(options.position);
    if (zombie) {
      // Higher-health zombies from later rounds move faster; slight per-unit variation.
      const base = 2.35 + Math.min(2.3, Math.max(0, (bot.maxHealth - 90) / 240));
      bot.moveSpeed = base * (0.86 + Math.random() * 0.28);
    }
    const model = buildOperatorModel(zombie ? 2 : team, zombie, zombie ? undefined : (options.accent && options.accent !== 0 ? options.accent : undefined));
    bot.model = model;
    model.group.position.copy(bot.position);
    model.group.rotation.y = bot.yaw;
    this.worldIf.scene.add(model.group);
    if (zombie && bot.model) {
      // Slightly desaturate individual zombies for horde variety.
      const scale = 0.92 + (idx % 5) * 0.035 + bot.zombieTint * 0.04;
      model.group.scale.set(1, scale, 1);
      bot.visualScaleY = scale;
    }
    this.bots.push(bot);
    return bot;
  }

  removeAll(): void {
    for (const bot of this.bots) {
      if (bot.model?.group.parent) bot.model.group.parent.remove(bot.model.group);
      bot.model = null;
      bot.alive = false;
    }
    this.bots.length = 0;
    this.ragdolls.clear();
  }

  notifyNavChanged(): void {
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      bot.navPath = [];
      bot.pathIndex = 0;
      bot.forceRepath = true;
      bot.repathAt = this.time;
      bot.coverPos = null;
      bot.coverType = null;
    }
  }

  getBot(id: string): BotActor | undefined {
    return this.bots.find((b) => b.id === id);
  }

  aliveCount(team?: number): number {
    let n = 0;
    for (const b of this.bots) if (b.alive && (team === undefined || b.team === team)) n++;
    return n;
  }

  /** Flashbang blindness applied by Game. Affects hostile bots looking toward the blast. */
  applyFlash(origin: THREE.Vector3, radius: number, duration: number, viewerTeam: number): void {
    for (const bot of this.bots) {
      if (!bot.alive || bot.isZombie || bot.team === viewerTeam) continue;
      const dx = bot.position.x - origin.x;
      const dz = bot.position.z - origin.z;
      const dy = (bot.position.y + 1.2) - origin.y;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > radius) continue;
      const hd = Math.max(0.001, Math.hypot(dx, dz));
      const dirX = dx / hd;
      const dirZ = dz / hd;
      // Dot between bot facing and direction from bot back to blast origin.
      const facing = Math.sin(bot.yaw) * dirX + Math.cos(bot.yaw) * dirZ;
      const looking = dist < 3.4 || facing > 0.02;
      if (!looking) continue;
      const falloff = 1 - 0.42 * (dist / radius);
      const dur = duration * falloff * (facing > 0.5 ? 1.0 : 0.62);
      bot.perception.blind(this.time, dur);
      bot.perception.target = null;
      bot.burstRemaining = 0;
    }
  }

  applyExplosion(
    center: THREE.Vector3,
    radius: number,
    maxDamage: number,
    sourceId: string,
    sourceTeam: number,
    weaponName: string,
  ): number {
    let kills = 0;
    const spec = this.makeSyntheticSpec(center, sourceId, sourceTeam, weaponName, maxDamage, radius);
    for (const bot of [...this.bots]) {
      if (!bot.alive) continue;
      // Friendly-fire protection: blasts never hurt the thrower's own team (barrels use team 3).
      if (bot.team === sourceTeam) continue;
      const cx = bot.position.x;
      const cy = bot.position.y + bot.height * 0.58;
      const cz = bot.position.z;
      const dist = Math.max(0, Math.hypot(cx - center.x, cy - center.y, cz - center.z) - 0.25);
      if (dist > radius) continue;
      const falloff = Math.max(0.14, 1 - (dist / radius) * 0.86);
      const dir = new THREE.Vector3(cx - center.x, 0.3, cz - center.z);
      if (dir.lengthSq() < 1e-5) dir.set(0, 1, 0);
      dir.normalize();
      const point = new THREE.Vector3(cx, cy, cz);
      spec.direction.copy(dir);
      spec.origin.copy(center);
      const res = this.applyShotDamage(bot, maxDamage * falloff, 'torso', sourceId, sourceTeam, dir, point, spec);
      if (res.killed) kills++;
    }
    return kills;
  }

  private makeSyntheticSpec(
    origin: THREE.Vector3,
    sourceId: string,
    sourceTeam: number,
    weaponName: string,
    damage: number,
    radius: number,
  ): ShotSpec {
    return {
      sourceId, sourceTeam, weaponId: 'explosive', weaponName,
      origin: origin.clone(), direction: new THREE.Vector3(0, 0, -1), muzzlePosition: origin.clone(),
      damage: { head: damage, chest: damage, limb: damage }, range: radius, muzzleVelocity: 0,
      penetrationBonus: 0, upgraded: false, isBot: sourceId.startsWith('bot-'), loudnessMult: 1,
    };
  }

  applyShotDamage(
    bot: BotActor,
    amount: number,
    zone: HitZone,
    sourceId: string,
    sourceTeam: number,
    dir: THREE.Vector3,
    point: THREE.Vector3,
    spec: ShotSpec,
  ): DamageApplyResult {
    if (!bot.alive) return { killed: false, armorHit: false };
    if (this.time < bot.protectionUntil) return { killed: false, armorHit: true };
    const dmg = Math.max(0, amount);
    bot.health -= dmg;
    bot.lastDamagedAt = this.time;
    bot.coverCheckAt = 0;
    bot.repathAt = 0;
    if (bot.health <= 0) {
      this.killBot(bot, sourceId, sourceTeam, zone === 'head', spec.weaponName, dir, point);
      return { killed: true, armorHit: false };
    }
    return { killed: false, armorHit: false };
  }

  private killBot(
    bot: BotActor,
    sourceId: string,
    sourceTeam: number,
    headshot: boolean,
    weaponName: string,
    dir: THREE.Vector3,
    point: THREE.Vector3,
  ): void {
    bot.alive = false;
    bot.health = 0;
    bot.state = 'dead';
    bot.navPath = [];
    bot.strafeActive = false;
    const model = bot.model;
    bot.model = null;
    if (model) {
      model.group.updateWorldMatrix(true, true);
      const impulseDir = scratchV1.copy(dir);
      if (impulseDir.lengthSq() < 1e-6) impulseDir.set(-Math.sin(bot.yaw), 0.1, -Math.cos(bot.yaw));
      this.ragdolls.spawn(model, impulseDir, headshot ? 6.4 : 4.9);
    }
    this.worldIf.onBotDeath(bot, sourceId, sourceTeam, headshot, weaponName, dir.clone(), point.clone());
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const now = this.time;
    const nav = this.worldIf.getNav();
    const targets = this.worldIf.getTargets();

    for (let i = this.bots.length - 1; i >= 0; i--) {
      const bot = this.bots[i]!;
      if (!bot.alive) {
        this.bots.splice(i, 1);
        continue;
      }
      if (bot.reloading) {
        bot.reloadTimer -= dt;
        if (bot.reloadTimer <= 0) {
          bot.reloading = false;
          bot.reloadTimer = 0;
          bot.mag = bot.magSize;
        }
      }
      // Health regeneration after 4.8s out of combat (interrupted by reloading while exposed).
      if (!bot.isZombie && now - bot.lastDamagedAt > 4.8 && bot.health < bot.maxHealth) {
        bot.health = Math.min(bot.maxHealth, bot.health + 24 * dt);
      }
      bot.thinkTimer -= dt;
      if (bot.thinkTimer <= 0) {
        bot.thinkTimer = 0.05 + Math.random() * 0.012;
        this.think(bot, now, nav, targets);
      }
      this.act(bot, dt, now);
      this.updateVisual(bot, dt);
    }

    this.ragdolls.update(dt, this.worldIf.collision);
  }

  // ------------------------------------------------------------------ thinking

  private think(bot: BotActor, now: number, nav: NavGrid, targets: readonly PerceptionTarget[]): void {
    bot.eye.set(bot.position.x, bot.position.y + bot.height - 0.14, bot.position.z);
    bot.perception.update(now, bot.position, bot.height, bot.yaw, bot.team, bot.isZombie, targets, this.pworld);

    if (bot.isZombie) {
      this.thinkZombie(bot, now, nav, targets);
      return;
    }

    const target = bot.perception.target;

    if (!target) {
      const age = now - bot.perception.lastKnownAt;
      // A blinded bot loses track of its target and holds position briefly.
      if (bot.perception.isBlinded(now)) {
        bot.state = 'patrol';
        bot.coverPos = null;
        bot.coverType = null;
        bot.strafeActive = false;
        bot.setCrouch(bot.reloading);
        if (bot.pathKind === 'engage') {
          bot.navPath = [];
          bot.pathIndex = 0;
          bot.pathKind = '';
        }
        return;
      }

      // Proactive reload while not in contact.
      if (!bot.reloading && bot.mag < bot.magSize * 0.4) this.startReload(bot);

      // Investigate recent acoustic/visual contact.
      if (age >= 0 && age < 8.0) {
        bot.state = 'patrol';
        bot.coverPos = null;
        bot.coverType = null;
        bot.strafeActive = false;
        bot.setCrouch(bot.reloading);
        const goal = scratchV1.copy(bot.perception.lastKnownPos);
        goal.y = nav.heightAt(goal.x, goal.z);
        const dist = Math.hypot(goal.x - bot.position.x, goal.z - bot.position.z);
        // Bots lob a frag grenade toward rooms where they lost sight of a target.
        if (
          now >= bot.grenadeCooldown && age < 3.4 && bot.personality !== 'sniper' &&
          dist > 4.5 && dist < 19 && Math.random() < 0.14
        ) {
          bot.grenadeCooldown = now + 8 + Math.random() * 7;
          bot.strafeActive = false;
          this.worldIf.onBotGrenade?.(bot, bot.perception.lastKnownPos);
        }
        if (dist < 1.7 && bot.navPath.length === 0) {
          if (age > 3.0) {
            bot.perception.clearLastKnown();
            bot.forceRepath = true;
          }
          return;
        }
        if (
          bot.pathKind !== 'investigate' || bot.forceRepath ||
          (bot.navPath.length === 0 && dist > 1.7) ||
          now >= bot.repathAt || bot.navGoal.distanceTo(goal) > 1.9
        ) {
          this.requestPath(bot, nav, goal, 'investigate', now, 0.9 + Math.random() * 0.5);
        }
        return;
      }

      // Patrol / objective movement.
      bot.state = 'patrol';
      bot.coverPos = null;
      bot.coverType = null;
      bot.strafeActive = false;
      bot.setCrouch(bot.reloading);
      const goalData = this.worldIf.getGoal(bot);
      const goal = scratchV1.copy(goalData.position);
      const dist = Math.hypot(goal.x - bot.position.x, goal.z - bot.position.z);
      if (
        bot.pathKind !== 'goal' || bot.forceRepath || now >= bot.repathAt ||
        bot.navGoal.distanceTo(goal) > 2.6 ||
        (bot.navPath.length === 0 && dist > 2.0 && now >= bot.repathAt - 0.05)
      ) {
        this.requestPath(bot, nav, goal, 'goal', now, 3.0 + Math.random() * 2.2);
      }
      return;
    }

    // Target visible.
    const distXZ = Math.hypot(target.position.x - bot.position.x, target.position.z - bot.position.z);
    if (bot.mag <= 0 && !bot.reloading) this.startReload(bot);
    const low = bot.health < bot.maxHealth * 0.45;

    if (low || bot.reloading) {
      // Re-evaluate cover when newly damaged or when none is set.
      if (!bot.coverPos || now >= bot.coverCheckAt) {
        const atExisting = bot.coverPos !== null &&
          Math.hypot(bot.coverPos.x - bot.position.x, bot.coverPos.z - bot.position.z) < 0.95;
        if (!atExisting) {
          const threat = scratchV2.set(target.position.x, target.position.y + target.height * 0.62, target.position.z);
          const spot = CoverEvaluator.findCover(bot.position, threat, nav, this.worldIf.collision, 8.5);
          if (spot) {
            bot.coverPos = spot.pos;
            bot.coverType = spot.type;
            bot.coverCheckAt = now + 4.0;
            bot.forceRepath = true;
            bot.navPath = [];
            bot.pathKind = '';
            bot.coverUntil = now + (bot.reloading ? bot.reloadTimer + 1.6 : 3.2);
            this.requestPath(bot, nav, spot.pos, 'cover', now, 1.2);
          } else {
            bot.coverPos = null;
            bot.coverType = null;
            bot.coverCheckAt = now + 1.2;
          }
        } else {
          bot.coverCheckAt = now + 4.0;
        }
      }

      if (bot.coverPos) {
        bot.state = 'cover';
        bot.strafeActive = false;
        bot.setCrouch(bot.coverType === 'crouch' || bot.reloading || low);
        const dCover = Math.hypot(bot.coverPos.x - bot.position.x, bot.coverPos.z - bot.position.z);
        if (dCover > 0.85) {
          if ((bot.pathKind !== 'cover' || bot.navPath.length === 0) && now >= bot.repathAt) {
            this.requestPath(bot, nav, bot.coverPos, 'cover', now, 1.2);
          }
        } else {
          bot.navPath = [];
          bot.pathIndex = 0;
          bot.pathKind = '';
          bot.forceRepath = false;
          if (now >= bot.coverUntil && !bot.reloading && bot.health > bot.maxHealth * 0.62) {
            bot.coverPos = null;
            bot.coverType = null;
          } else if (now >= bot.coverUntil) {
            bot.coverUntil = now + 0.55;
          }
        }
        // While hiding the bot does not shoot; it reloads and regenerates.
        if (bot.coverPos) return;
      }
      // No cover available: stay low and reload, but keep fighting if able.
      bot.setCrouch(bot.reloading);
    }

    bot.state = bot.reloading ? 'reload' : 'engage';
    bot.coverPos = null;
    bot.coverType = null;
    bot.strafeActive = false;

    const lastSeen = bot.perception.lastKnownPos;
    let chase: THREE.Vector3 | null = null;
    if (bot.personality === 'sniper') {
      if (distXZ > 32 || !bot.perception.visible) {
        chase = lastSeen;
      } else if (distXZ < 8.5) {
        // Back away from close threats.
        const ax = bot.position.x + ((bot.position.x - target.position.x) / Math.max(0.1, distXZ)) * 5;
        const az = bot.position.z + ((bot.position.z - target.position.z) / Math.max(0.1, distXZ)) * 5;
        chase = scratchV3.set(ax, 0, az);
      }
    } else if (distXZ > bot.preferredRange + 2.2 || !bot.perception.visible) {
      chase = lastSeen;
    } else if (bot.personality === 'rusher' && distXZ > 4.0) {
      chase = target.position;
    } else if (bot.personality === 'anchor' && distXZ < bot.preferredRange - 7) {
      const ax = bot.position.x + ((bot.position.x - target.position.x) / Math.max(0.1, distXZ)) * 5;
      const az = bot.position.z + ((bot.position.z - target.position.z) / Math.max(0.1, distXZ)) * 5;
      chase = scratchV3.set(ax, 0, az);
    }

    if (chase) {
      bot.strafeActive = false;
      const goal = this.clampGoal(nav, chase, scratchV2);
      if (
        bot.pathKind !== 'engage' || bot.forceRepath || bot.navPath.length === 0 ||
        now >= bot.repathAt || bot.navGoal.distanceTo(goal) > 1.7
      ) {
        this.requestPath(bot, nav, goal, 'engage', now, bot.perception.visible ? 0.6 : 1.0);
      }
    } else {
      if (bot.pathKind === 'engage' || bot.pathKind === 'goal' || bot.pathKind === 'cover') {
        bot.navPath = [];
        bot.pathIndex = 0;
        bot.pathKind = '';
        bot.forceRepath = false;
      }
      if (bot.personality !== 'sniper' && !bot.reloading) {
        bot.strafeActive = true;
        if (now >= bot.strafeSwitchAt) {
          bot.strafeSwitchAt = now + 0.55 + Math.random() * 0.8;
          if (Math.random() < 0.45) bot.strafeDir = -bot.strafeDir;
        }
      }
    }

    // Note: target position tracking for runtime between thinks comes from bot.perception.
  }

  private thinkZombie(bot: BotActor, now: number, nav: NavGrid, targets: readonly PerceptionTarget[]): void {
    let best: PerceptionTarget | null = null;
    let bestScore = Infinity;
    for (const t of targets) {
      if (!t.alive || t.team === bot.team) continue;
      const d = Math.hypot(t.position.x - bot.position.x, t.position.z - bot.position.z) - (t.isPlayer ? 2.5 : 0);
      if (d < bestScore) {
        bestScore = d;
        best = t;
      }
    }
    if (!best) {
      bot.state = 'patrol';
      bot.navPath = [];
      bot.pathKind = '';
      return;
    }
    bot.state = 'engage';
    bot.coverPos = null;
    bot.strafeActive = false;
    bot.setCrouch(false);
    // Zombies relentlessly home in on the nearest living target.
    bot.perception.lastKnownPos.set(best.position.x, best.position.y, best.position.z);
    bot.perception.lastKnownAt = now;
    const dx = best.position.x - bot.position.x;
    const dz = best.position.z - bot.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2.3) {
      if (bot.navPath.length > 0) {
        bot.navPath = [];
        bot.pathIndex = 0;
      }
      bot.pathKind = 'zombie';
      return;
    }
    if (
      bot.pathKind !== 'zombie' || bot.forceRepath || bot.navPath.length === 0 ||
      now >= bot.repathAt || bot.navGoal.distanceTo(best.position) > 1.1
    ) {
      const goal = scratchV2.copy(best.position);
      this.requestPath(bot, nav, goal, 'zombie', now, 0.4 + Math.random() * 0.35);
    }
  }

  private clampGoal(nav: NavGrid, desired: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return nav.nearestWalkable(desired.x, desired.z, out);
  }

  private requestPath(
    bot: BotActor,
    nav: NavGrid,
    goal: THREE.Vector3,
    kind: PathKind,
    now: number,
    repathDelay: number,
  ): void {
    bot.navGoal.copy(goal);
    bot.pathKind = kind;
    bot.forceRepath = false;
    const path = nav.findPath(bot.position, goal);
    if (path.length === 0) {
      bot.navPath = [];
      bot.pathIndex = 0;
      bot.repathAt = now + 0.55;
      return;
    }
    // Skip the center of the current cell when it is a negligible first hop.
    let start = 0;
    if (path.length > 1) {
      const first = path[0]!;
      if (Math.hypot(first.x - bot.position.x, first.z - bot.position.z) < nav.cell * 0.62) start = 1;
    }
    bot.navPath = start === 0 ? path : path.slice(start);
    bot.pathIndex = 0;
    bot.repathAt = now + repathDelay;
  }

  private startReload(bot: BotActor): void {
    if (bot.isZombie || bot.reloading || bot.mag >= bot.magSize) return;
    bot.reloading = true;
    bot.reloadTimer = bot.reloadDuration;
    bot.burstRemaining = 0;
  }

  // ------------------------------------------------------------------- acting

  private act(bot: BotActor, dt: number, now: number): void {
    const world = this.worldIf;
    const prevX = bot.position.x;
    const prevZ = bot.position.z;
    const target = bot.perception.target;

    let dirX = 0;
    let dirZ = 0;
    let speed = 0;

    if (bot.navPath.length > 0 && bot.pathIndex < bot.navPath.length) {
      let wp = bot.navPath[bot.pathIndex]!;
      let dx = wp.x - bot.position.x;
      let dz = wp.z - bot.position.z;
      let d = Math.hypot(dx, dz);
      let guard = 0;
      while (d < 0.36 && bot.pathIndex < bot.navPath.length - 1 && guard++ < 4) {
        bot.pathIndex++;
        wp = bot.navPath[bot.pathIndex]!;
        dx = wp.x - bot.position.x;
        dz = wp.z - bot.position.z;
        d = Math.hypot(dx, dz);
      }
      if (d < 0.36) {
        bot.navPath = [];
        bot.pathIndex = 0;
      } else {
        dirX = dx / d;
        dirZ = dz / d;
        if (bot.isZombie) {
          speed = bot.moveSpeed;
        } else if (bot.pathKind === 'cover') {
          speed = 4.6;
        } else if (bot.pathKind === 'engage') {
          speed = bot.personality === 'rusher' ? 4.9 : bot.personality === 'sniper' ? 3.4 : 4.3;
        } else if (bot.pathKind === 'investigate') {
          speed = 4.3;
        } else {
          speed = bot.personality === 'rusher' ? 4.6 : bot.personality === 'flanker' ? 4.3 : bot.personality === 'anchor' ? 3.6 : 3.2;
        }
        if (bot.reloading) speed = Math.min(speed, 3.0);
        if (bot.crouching) speed = Math.min(speed, 1.55);
      }
    } else if (bot.strafeActive && target && !bot.isZombie) {
      const tx = target.position.x - bot.position.x;
      const tz = target.position.z - bot.position.z;
      const tl = Math.hypot(tx, tz) || 1;
      const fxx = tx / tl;
      const fzz = tz / tl;
      const sgn = bot.strafeDir === 0 ? 1 : bot.strafeDir;
      dirX = -fzz * sgn;
      dirZ = fxx * sgn;
      speed = bot.personality === 'anchor' ? 1.7 : 2.2;
      if (bot.crouching) speed = Math.min(speed, 1.2);
    }

    if (speed > 0.01) {
      const res = moveCapsule(
        world.collision, bot.position,
        dirX * speed * dt, 0, dirZ * speed * dt,
        bot.radius, bot.height, true, 0.42,
      );
      bot.moving = true;
      bot.speedNow = speed;
      if (res.hitWall) {
        bot.stuckStrikes += 1;
        if (bot.strafeActive) {
          bot.strafeDir = -(bot.strafeDir === 0 ? 1 : bot.strafeDir);
          bot.strafeSwitchAt = now + 0.6 + Math.random() * 0.5;
        }
        if (bot.stuckStrikes >= 3) {
          bot.stuckStrikes = 0;
          bot.forceRepath = true;
          bot.repathAt = 0;
          bot.navPath = [];
          bot.pathIndex = 0;
          if (bot.strafeActive) bot.strafeActive = false;
        }
      } else {
        bot.stuckStrikes = Math.max(0, bot.stuckStrikes - dt * 2.2);
      }
    } else {
      bot.moving = false;
      bot.speedNow = 0;
    }

    const movedX = bot.position.x - prevX;
    const movedZ = bot.position.z - prevZ;
    const moved = Math.hypot(movedX, movedZ);
    bot.velocity.set(dt > 1e-6 ? movedX / dt : 0, 0, dt > 1e-6 ? movedZ / dt : 0);

    // Periodic progress check catches oscillation against geometry.
    if (bot.moving && moved < bot.speedNow * dt * 0.18 && bot.navPath.length > 0) {
      bot.stuckStrikes += dt * 2.5;
      if (bot.stuckStrikes > 2.5) {
        bot.stuckStrikes = 0;
        bot.forceRepath = true;
        bot.repathAt = 0;
        bot.coverCheckAt = 0;
      }
    }

    if (moved > 1e-5) {
      bot.stepDistance += moved;
      const stride = bot.isZombie ? (bot.crouching ? 0.95 : 1.3) : (bot.crouching ? 1.1 : 1.8);
      if (bot.stepDistance >= stride) {
        bot.stepDistance = 0;
        world.onBotFootstep(bot, bot.position);
      }
    }

    // Facing and combat.
    if (bot.isZombie) {
      const lp = bot.perception.lastKnownPos;
      const hasRecent = now - bot.perception.lastKnownAt < 0.45;
      const mdx = lp.x - bot.position.x;
      const mdz = lp.z - bot.position.z;
      const md = Math.hypot(mdx, mdz);
      if (hasRecent && md > 0.05) {
        this.turnTowards(bot, Math.atan2(-mdx, -mdz), 6.5, dt);
        if (md < 1.55 && Math.abs(lp.y - bot.position.y) < 1.25 && now >= bot.meleeCooldown) {
          bot.meleeCooldown = now + 0.9 + Math.random() * 0.25;
          world.onZombieMelee(bot);
        }
      } else if (moved > 1e-4) {
        this.turnTowards(bot, Math.atan2(-bot.velocity.x, -bot.velocity.z), 5.5, dt);
      }
      bot.pitch = 0;
      return;
    }

    if (target && bot.perception.visible && now >= bot.perception.blindUntil) {
      const tx = target.position.x - bot.position.x;
      const tz = target.position.z - bot.position.z;
      const tl = Math.hypot(tx, tz) || 1;
      const want = Math.atan2(-tx, -tz);
      let diff = want - bot.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const maxStep = bot.turnRate * dt;
      bot.yaw += Math.max(-maxStep, Math.min(maxStep, diff));
      bot.pitch = Math.atan2(
        (target.position.y + target.height * 0.62) - (bot.position.y + bot.height - 0.14),
        tl,
      );
      const err = Math.abs(diff);
      const chestY = target.position.y + target.height * 0.6;
      const dist3 = Math.hypot(tl, chestY - (bot.position.y + 1.2));
      const firingAllowed = bot.state !== 'cover' && !bot.reloading;
      if (firingAllowed && dist3 <= bot.range) {
        const holdStill = bot.personality !== 'sniper' || (!bot.moving && !bot.strafeActive);
        const maxErr = bot.personality === 'sniper' ? 0.035 : 0.24;
        if (holdStill && err < maxErr) this.tryFire(bot, target, now);
      }
    } else if (bot.state === 'cover' || bot.coverPos) {
      const lp = bot.perception.lastKnownPos;
      const tx = lp.x - bot.position.x;
      const tz = lp.z - bot.position.z;
      if (Math.hypot(tx, tz) > 0.15) this.turnTowards(bot, Math.atan2(-tx, -tz), 4.5, dt);
      bot.pitch *= 0.85;
    } else if (bot.moving) {
      this.turnTowards(bot, Math.atan2(-bot.velocity.x, -bot.velocity.z), 5.5, dt);
      bot.pitch *= 0.85;
    } else {
      bot.pitch *= 0.85;
    }
  }

  private turnTowards(bot: BotActor, want: number, rate: number, dt: number): void {
    let diff = want - bot.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const maxStep = rate * dt;
    bot.yaw += Math.max(-maxStep, Math.min(maxStep, diff));
  }

  private tryFire(bot: BotActor, target: PerceptionTarget, now: number): void {
    if (bot.mag <= 0) {
      this.startReload(bot);
      return;
    }
    if (bot.burstRemaining <= 0) {
      if (now < bot.nextBurstAt) return;
      bot.burstRemaining = bot.burstCount;
    }
    if (now < bot.fireCooldown) return;

    bot.fireCooldown = now + bot.shotInterval;
    bot.burstRemaining -= 1;
    bot.mag -= 1;

    const origin = bot.getMuzzleWorld(this.scratchOrigin);
    const aim = this.scratchAim.set(
      target.position.x,
      target.position.y + target.height * (target.crouching ? 0.56 : 0.58 + Math.random() * 0.16),
      target.position.z,
    );
    // Small chance to aim at head height; rewards/risks headshots for both sides.
    if (Math.random() < 0.1 && !target.crouching) {
      aim.y = target.position.y + target.height - 0.17;
    }
    const dx = aim.x - origin.x;
    const dy = aim.y - origin.y;
    const dz = aim.z - origin.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    let spread = bot.spread;
    if (bot.moving) spread *= 1.55;
    spread *= 0.85 + Math.random() * 0.35;
    const radius = Math.tan(spread) * Math.max(3, dist);
    const ang = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * radius;
    // Horizontal perpendicular basis for the lateral spread component.
    let rx = dz;
    let rz = -dx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    aim.x += rx * Math.cos(ang) * rr * (rl > 0.01 ? 1 : 0);
    aim.z += rz * Math.cos(ang) * rr;
    aim.y += Math.sin(ang) * rr;

    this.worldIf.onBotShot(bot, origin, aim);

    if (bot.burstRemaining <= 0) {
      bot.nextBurstAt = now + bot.burstPause + Math.random() * 0.28;
    }
    if (bot.mag <= 0) this.startReload(bot);
  }

  private updateVisual(bot: BotActor, dt: number): void {
    const m = bot.model;
    if (m) {
      const targetScale = bot.crouching ? 0.66 : 1.0;
      bot.visualScaleY += (targetScale - bot.visualScaleY) * Math.min(1, dt * 14);
      if (bot.visualScaleY < 0.02) bot.visualScaleY = targetScale;
      if (bot.moving) bot.walkPhase += dt * (bot.speedNow * 2.1 + 1.5);
      else bot.walkPhase += dt * 1.4;
      const bob = bot.moving && !bot.crouching ? Math.abs(Math.sin(bot.walkPhase)) * 0.032 : 0;
      m.group.position.set(bot.position.x, bot.position.y + bob, bot.position.z);
      m.group.rotation.y = bot.yaw;
      m.group.scale.set(1.0 + (1 - bot.visualScaleY) * 0.16, bot.visualScaleY, 1.0 + (1 - bot.visualScaleY) * 0.16);
      // Simple leg swing for readability at distance.
      const swing = bot.moving ? Math.sin(bot.walkPhase) * 0.45 : 0;
      m.parts[6]!.object.rotation.x = 0.04 + swing;
      m.parts[8]!.object.rotation.x = 0.04 - swing;
      m.parts[3]!.object.rotation.x = (bot.isZombie ? -1.3 : -1.2) + (bot.moving ? swing * 0.25 : 0);
      m.parts[5]!.object.rotation.x = (bot.isZombie ? -1.3 : -1.2) - (bot.moving ? swing * 0.25 : 0);
    }
    bot.eye.set(bot.position.x, bot.position.y + bot.height - 0.14, bot.position.z);
  }
}
