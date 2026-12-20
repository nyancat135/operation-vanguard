import * as THREE from 'three';
import { Engine } from './core/Engine';
import { GameLoop } from './core/GameLoop';
import { InputManager, type Action } from './core/InputManager';
import {
  DEFAULT_SETTINGS, TEAM_ENEMY, TEAM_PLAYER, TEAM_ZOMBIE,
  type BotGoal, type CombatantInfo, type GameModeId, type ModeHost,
  type ScreenState, type Settings, type SpawnPoint,
} from './core/GameTypes';
import { CollisionWorld } from './physics/CollisionWorld';
import { RigidBodyLight } from './physics/RigidBodyLight';
import { MaterialLibrary } from './world/MaterialLibrary';
import { ArenaBuilder, type PerkMachineKind, type ZombieAreaData } from './world/ArenaBuilder';
import { InteractiveProps, ZoneVisual, type ShatterKind } from './world/InteractiveProps';
import { LightingAndAtmosphere } from './world/LightingAndAtmosphere';
import { PlayerController } from './player/PlayerController';
import { WeaponController } from './weapons/WeaponController';
import {
  BallisticsEngine, makeShotSpec, intersectTarget,
  type BallisticCallbacks, type BallisticTarget, type ShotSpec, type TargetHitEvent, type WorldHitEvent,
  type PenetrationEvent, type RicochetEvent, type TracerEvent, type DamageApplyResult,
} from './weapons/BallisticsEngine';
import { EQUIPMENT, WEAPONS, CAMO_INFO, type EquipmentId, type WeaponClass } from './weapons/WeaponDefinitions';
import { LoadoutManager } from './player/LoadoutManager';
import { resolvePerkEffects, type PerkEffects } from './systems/PerkSystem';
import { FieldUpgradeSystem } from './systems/FieldUpgradeSystem';
import { KillstreakSystem, STREAKS, STREAK_BY_ID, type StreakId } from './systems/KillstreakSystem';
import { ProgressionSystem } from './systems/ProgressionSystem';
import { BotManager, type BotActor, type BotWorld } from './ai/BotBrain';
import type { NoiseEvent, PerceptionTarget } from './ai/PerceptionModule';
import { generateNavGrid, type NavGrid } from './ai/NavGridGenerator';
import { ParticleEngine } from './vfx/ParticleEngine';
import { DecalManager } from './vfx/DecalManager';
import { AudioEngine } from './audio/AudioEngine';
import { synthesizeGunshot, type GunCategory } from './audio/ProceduralGunSynth';
import { FoleySynthesizer, type WorldSound } from './audio/FoleySynthesizer';
import { createSpatialInput, isOccluded } from './audio/SpatialPanner';
import { HUDManager, type HudFrame, type RadarBlip, type ScoreRow } from './ui/HUDManager';
import { HitmarkerOverlay, type HitmarkerKind } from './ui/HitmarkerOverlay';
import { MenuScreens } from './ui/MenuScreens';
import { GunsmithUI } from './ui/GunsmithUI';
import type { ModeKillInfo } from './modes/GameModeBase';
import { TeamDeathmatch } from './modes/TeamDeathmatch';
import { FreeForAll } from './modes/FreeForAll';
import { Domination } from './modes/Domination';
import { Hardpoint } from './modes/Hardpoint';
import { ZombiesSurvival, type ZombiesHost } from './modes/ZombiesSurvival';
import type { GameModeBase } from './modes/GameModeBase';
import type { ZoneMarker } from './modes/GameModeBase';

const SETTINGS_KEY = 'pv_settings_v1';
const MAX_TRACERS = 46;
const RECORD_INTERVAL = 0.05;
const RECORD_WINDOW = 4.2;
const STREAK_ORDER: StreakId[] = ['uav', 'missile', 'sentry', 'chopper'];
const SHORT_EQUIP: Record<EquipmentId, string> = { frag: 'FRAG', semtex: 'SEMTEX', knife: 'KNIFE', flash: 'FLASH', smoke: 'SMOKE', stim: 'STIM' };
const GRENADE_RADIUS = 8.5;
const GRENADE_DAMAGE = 185;
const KNIFE_DAMAGE = 150;
const FLASH_RADIUS = 14;
const FLASH_DURATION = 2.8;
const SMOKE_RADIUS = 5;
const SMOKE_DURATION = 16;

type ThrowKind = 'frag' | 'semtex' | 'flash' | 'smoke' | 'knife';

interface ThrownProjectile {
  kind: ThrowKind;
  body: RigidBodyLight;
  mesh: THREE.Object3D;
  fuse: number;
  sourceId: string;
  sourceTeam: number;
  ownerIsPlayer: boolean;
  stuck: boolean;
  weaponName: string;
  alive: boolean;
  age: number;
  beepTimer: number;
}

interface SmokeCloud {
  pos: THREE.Vector3;
  until: number;
  mesh: THREE.Mesh;
  puffTimer: number;
  seed: number;
}

interface SentryUnit {
  group: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  until: number;
  cooldown: number;
  burstLeft: number;
  burstPause: number;
  target: BotActor | null;
  retarget: number;
  barrelL: THREE.Object3D;
  barrelR: THREE.Object3D;
  alive: boolean;
}

interface ChopperUnit {
  group: THREE.Group;
  rotor: THREE.Object3D;
  angle: number;
  pos: THREE.Vector3;
  until: number;
  cooldown: number;
  burstLeft: number;
  burstPause: number;
  target: BotActor | null;
  retarget: number;
  muzzleTimer: number;
  alive: boolean;
}

interface TrophyUnit {
  group: THREE.Group;
  pos: THREE.Vector3;
  charges: number;
  until: number;
  pulse: number;
}

interface CrateUnit {
  group: THREE.Group;
  pos: THREE.Vector3;
  until: number;
  nextRefill: number;
}

interface PickupUnit {
  group: THREE.Group;
  pos: THREE.Vector3;
  until: number;
  kind: 'ammo' | 'knife';
}

interface TrackerMark {
  pos: THREE.Vector3;
  until: number;
  mesh: THREE.Mesh;
  geo: THREE.CircleGeometry;
  mat: THREE.MeshBasicMaterial;
}

interface TracerSlot {
  line: THREE.Line;
  mat: THREE.LineBasicMaterial;
  geo: THREE.BufferGeometry;
  from: THREE.Vector3;
  to: THREE.Vector3;
  ttl: number;
  max: number;
}

interface TimedAudio {
  at: number;
  fn: () => void;
}

interface CookState {
  time: number;
  weaponName: string;
}

interface RecordActor {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

interface RecordFrame {
  t: number;
  px: number;
  py: number;
  pz: number;
  eye: number;
  yaw: number;
  pitch: number;
  actors: RecordActor[];
}

interface KillcamState {
  active: boolean;
  killerId: string;
  startT: number;
  endT: number;
  t: number;
}

interface RosterEntry {
  id: string;
  name: string;
  team: number;
  isZombie: boolean;
}

interface MissileState {
  active: boolean;
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  speed: number;
  time: number;
  smokeTimer: number;
  boost: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function mapGunCategory(cls: WeaponClass): GunCategory {
  switch (cls) {
    case 'ar': return 'rifle';
    case 'br': return 'br';
    case 'smg': return 'smg';
    case 'shotgun': return 'shotgun';
    case 'sniper': return 'sniper';
    case 'pistol': return 'pistol';
    default: return 'rifle';
  }
}

const scratchOrigin = new THREE.Vector3();
const scratchEye = new THREE.Vector3();
const scratchUp = new THREE.Vector3();
const scratchForward = new THREE.Vector3();
const scratchV1 = new THREE.Vector3();
const scratchV2 = new THREE.Vector3();

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh || (obj as THREE.Line).isLine) {
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else if (mat) {
        mat.dispose();
      }
    }
  });
}

/** Top-level match orchestrator: owns the simulation loop, world, combatants and UI flow. */
export class Game implements ModeHost, ZombiesHost {
  private readonly engine: Engine;
  private readonly input: InputManager;
  private readonly loop: GameLoop;
  private readonly mats: MaterialLibrary;
  private readonly particles: ParticleEngine;
  private readonly decals: DecalManager;
  private readonly lighting: LightingAndAtmosphere;
  private readonly ballistics = new BallisticsEngine();
  private readonly audio = new AudioEngine();
  private readonly foley: FoleySynthesizer;
  private readonly loadout = new LoadoutManager();
  private readonly progression = new ProgressionSystem();
  private readonly killstreaks = new KillstreakSystem();
  private readonly fieldUpgrades = new FieldUpgradeSystem();
  private readonly hud: HUDManager;
  private readonly hitmarker: HitmarkerOverlay;
  private readonly menu: MenuScreens;
  private readonly gunsmith: GunsmithUI;
  private settings: Settings = Game.loadSettings();

  private screen: ScreenState = 'menu';
  private lastModeId: GameModeId = 'tdm';
  private matchActive = false;
  private ambient = true;
  private ambientTime = 0;
  private clock = 0;
  private fps = 60;

  // World / match objects (rebuilt per match through buildWorld).
  private world: CollisionWorld = new CollisionWorld();
  private arena!: ArenaBuilder;
  private props: InteractiveProps = new InteractiveProps();
  private nav!: NavGrid;
  private transient = new THREE.Group();
  private botWorld!: BotWorld;
  private zoneVisuals: ZoneVisual[] = [];
  private zoneVisualKey = '';
  private navDirtyAt: number | null = null;

  // Player-side objects.
  private player!: PlayerController;
  private weapons!: WeaponController;
  private bots!: BotManager;
  private mode: GameModeBase | null = null;
  private zombieMode: ZombiesSurvival | null = null;
  private modeId: GameModeId = 'tdm';
  private perks: PerkEffects = resolvePerkEffects(this.loadout.data.perks);
  private roster = new Map<string, RosterEntry>();
  private spawnUse = new Map<string, number>();

  // Match scoring.
  private kills = 0;
  private deaths = 0;
  private streak = 0;
  private bestStreak = 0;
  private newCamos: Array<{ weapon: string; camo: string }> = [];
  private botKills = new Map<string, number>();
  private botDeaths = new Map<string, number>();
  private lastKilledBy: { killerId: string; killerName: string } | null = null;
  private endSequenceStarted = false;

  // Equipment.
  private lethalId: EquipmentId = 'frag';
  private tacticalId: EquipmentId = 'flash';
  private lethalCount = 2;
  private tacticalCount = 2;
  private cooking: CookState | null = null;
  private equipCooldown = 0;

  // Combat feedback.
  private hitFlash = 0;
  private suppression = 0;
  private blindRemaining = 0;
  private blindStrength = 0;
  private bloodX = 0;
  private bloodY = 0;

  // World entities.
  private thrown: ThrownProjectile[] = [];
  private smokes: SmokeCloud[] = [];
  private sentries: SentryUnit[] = [];
  private choppers: ChopperUnit[] = [];
  private trophies: TrophyUnit[] = [];
  private crates: CrateUnit[] = [];
  private pickups: PickupUnit[] = [];
  private trackers: TrackerMark[] = [];
  private insertion: { group: THREE.Group; pos: THREE.Vector3; yaw: number } | null = null;
  private noises: NoiseEvent[] = [];
  private timedAudio: TimedAudio[] = [];
  private revealedUntil = new Map<string, number>();
  private roamGoals = new Map<string, { pos: THREE.Vector3; until: number }>();
  private ambientRespawns: Array<{ at: number; team: number }> = [];
  private zombieSeq = 0;

  private missile: MissileState = {
    active: false, pos: new THREE.Vector3(), yaw: 0, pitch: 0, speed: 27, time: 0, smokeTimer: 0, boost: false,
  };

  // Killcam.
  private frames: RecordFrame[] = [];
  private nextRecordAt = 0;
  private killcam: KillcamState = { active: false, killerId: '', startT: 0, endT: 0, t: 0 };

  // Zombies perks.
  private zombieJugg = false;
  private zombieSpeedCola = false;
  private zombieDoubleTap = false;

  // Tracer pool.
  private readonly tracers: TracerSlot[] = [];
  private tracerCursor = 0;
  private _ballisticCb: BallisticCallbacks | null = null;

  // Player damage proxy for the shared ballistics engine.
  private readonly playerTarget: BallisticTarget;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.engine = new Engine(canvas);
    this.input = new InputManager(canvas);
    this.mats = new MaterialLibrary();
    this.foley = new FoleySynthesizer(this.audio);
    this.particles = new ParticleEngine(this.engine.scene);
    this.decals = new DecalManager(this.engine.scene);
    this.lighting = new LightingAndAtmosphere(this.engine.scene);
    this.transient.name = 'transient';
    this.engine.scene.add(this.transient);

    this.hud = new HUDManager(uiRoot);
    this.hitmarker = new HitmarkerOverlay(uiRoot);
    this.menu = new MenuScreens(
      uiRoot,
      this.settings,
      {
        onQuickPlay: () => this.startMatch('tdm'),
        onStartMode: (mode) => this.startMatch(mode),
        onResume: () => this.resumeGame(),
        onRestart: () => this.startMatch(this.lastModeId),
        onQuit: () => this.quitToMenu(),
        onSettingsChanged: (s) => this.applySettings(s),
        onLoadoutChanged: () => this.onLoadoutChanged(),
      },
      this.loadout,
      this.progression,
    );
    this.gunsmith = new GunsmithUI(this.menu.gunsmithMount, this.loadout, this.progression, () => this.onLoadoutChanged());
    this.menu.attachGunsmith(this.gunsmith);

    const self = this;
    this.playerTarget = {
      id: 'player',
      team: TEAM_PLAYER,
      isPlayer: true,
      isZombie: false,
      get position(): THREE.Vector3 { return self.player.position; },
      get height(): number { return self.player.lsm.capsuleHeight; },
      get radius(): number { return 0.36; },
      get alive(): boolean {
        return self.matchActive && self.player.health.alive && !self.missile.active && self.screen === 'playing';
      },
      takeDamage: (amount, zone, sourceId, sourceTeam, dir, point, spec) =>
        this.damagePlayerFromShot(amount, zone, sourceId, sourceTeam, dir, point, spec),
    };

    for (let i = 0; i < MAX_TRACERS; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffb347, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = 6;
      this.engine.scene.add(line);
      this.tracers.push({ line, mat, geo, from: new THREE.Vector3(), to: new THREE.Vector3(), ttl: 0, max: 0.09 });
    }

    this.loop = new GameLoop((dt) => this.update(dt), (_alpha, realDt) => this.render(realDt));

    this.applySettings(this.settings);
    this.input.attach();
    this.input.onLockChange((locked) => {
      if (!locked && this.screen === 'playing' && !this.missile.active) this.pauseGame();
    });
    this.startAmbient();
    this.loop.start();
  }

  private static loadSettings(): Settings {
    const base: Settings = { ...DEFAULT_SETTINGS, bindings: {} };
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return {
        ...base,
        ...parsed,
        bindings: { ...(parsed.bindings ?? {}) },
      };
    } catch {
      return base;
    }
  }

  // ------------------------------------------------------------------ public hooks

  /** Must be called from a user gesture (click/keydown) to start Web Audio. */
  unlockAudio(): void {
    this.audio.unlock();
  }

  /** Re-engage pointer lock when the player clicks the canvas mid-match. */
  handleCanvasClick(): void {
    if (this.screen === 'playing' && !this.input.isLocked) this.input.requestPointerLock();
  }

  getScreenState(): ScreenState {
    return this.screen;
  }

  private applySettings(next: Settings): void {
    Object.assign(this.settings, next);
    this.settings.bindings = { ...(next.bindings ?? {}) };
    this.engine.setQuality(this.settings.quality);
    this.audio.setVolume(this.settings.volume, this.settings.muted);
    this.input.setBindings(this.settings.bindings as Partial<Record<Action, string>>);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Storage can be unavailable.
    }
  }

  private onLoadoutChanged(): void {
    this.refreshPerks();
  }

  private refreshPerks(): void {
    this.perks = resolvePerkEffects(this.loadout.data.perks);
    if (this.matchActive && this.player) {
      this.player.tacDurationMult = this.perks.tacDurationMult;
      this.player.crouchSpeedMult = this.perks.crouchSpeedMult;
      this.fieldUpgrades.rechargeMult = this.perks.fieldUpgradeRechargeMult;
    }
  }

  // ------------------------------------------------------------------ main loop

  private update(dt: number): void {
    switch (this.screen) {
      case 'menu':
        this.updateAmbient(dt);
        this.input.endTick();
        break;
      case 'playing':
        this.updatePlaying(dt);
        this.input.endTick();
        break;
      case 'paused':
        this.input.endTick();
        break;
      case 'ended':
        if (this.killcam.active) this.updateKillcam(dt);
        this.input.endTick();
        break;
      default:
        this.input.endTick();
    }
  }

  private render(realDt: number): void {
    const inst = 1 / Math.max(realDt, 0.0005);
    this.fps = this.fps * 0.9 + Math.min(240, inst) * 0.1;
    let low = 0;
    let sup = 0;
    let blind = 0;
    let bx = 0;
    let by = 0;
    if (this.screen === 'playing' && this.matchActive) {
      const alive = this.player.health.alive;
      const hpFrac = alive ? this.player.health.hpFraction : 0;
      low = alive ? Math.min(1, clamp((1 - hpFrac) * 1.1, 0, 1) * 0.85 + this.hitFlash * 0.25) : 0.55;
      sup = clamp(this.suppression, 0, 1);
      blind = this.blindRemaining > 0 ? this.blindStrength * clamp(this.blindRemaining / 0.7, 0, 1) : 0;
      bx = this.bloodX;
      by = this.bloodY;
    }
    this.engine.setScreenEffects(low, sup, blind, bx, by, this.clock);
    this.engine.render();
  }

  // ------------------------------------------------------------------ ambient menu skirmish

  private updateAmbient(dt: number): void {
    this.clock += dt;
    this.ambientTime += dt;
    const now = this.bots.now;
    for (let i = this.ambientRespawns.length - 1; i >= 0; i--) {
      const r = this.ambientRespawns[i]!;
      if (now >= r.at) {
        this.ambientRespawns.splice(i, 1);
        this.spawnAmbientBot(r.team);
      }
    }
    while (this.noises.length > 0 && this.noises[0]!.time < now - 1.2) this.noises.shift();
    this.bots.update(dt);
    this.ballistics.update(dt, this.world, this.getBallisticTargets(), this.ballisticCallbacks);
    this.props.update(dt);
    this.particles.update(dt);
    this.decals.update(dt);
    this.updateTracers(dt);
    this.lighting.update(dt, this.clock);
    this.audio.updateListener(this.engine.camera);
    const a = this.ambientTime * 0.06;
    const cam = this.engine.camera;
    cam.position.set(Math.cos(a) * 31, 12.5 + Math.sin(a * 0.7) * 2.5, 5 + Math.sin(a) * 26);
    cam.lookAt(0, 2.2, 2);
    if (cam.fov !== 58) {
      cam.fov = 58;
      cam.updateProjectionMatrix();
    }
  }

  private spawnAmbientBot(team: number): void {
    const sp = this.getSpawn(team, false);
    const pos = this.nav.nearestWalkable(sp.pos.x, sp.pos.z);
    const bot = this.bots.spawnBot(team, { position: pos, yaw: sp.yaw, protection: this.bots.now + 0.8 });
    this.roster.set(bot.id, { id: bot.id, name: bot.name, team, isZombie: false });
  }

  private startAmbient(): void {
    this.cleanupMatch();
    this.ambient = true;
    this.matchActive = false;
    this.clock = 0;
    this.ambientTime = 0;
    this.buildWorld('day', false);
    this.bots = new BotManager(this.botWorld);
    this.lighting.setMode('day');
    for (let i = 0; i < 4; i++) {
      this.spawnAmbientBot(TEAM_PLAYER);
      this.spawnAmbientBot(TEAM_ENEMY);
    }
    this.screen = 'menu';
    this.hud.setVisible(false);
    this.hitmarker.setVisible(false);
    this.hud.clearTransient();
    this.input.clearState();
    this.menu.showMain();
  }

  // ------------------------------------------------------------------ match lifecycle

  private buildWorld(atmosphere: 'day' | 'zombies', zombies: boolean): void {
    this.world = new CollisionWorld();
    this.props = new InteractiveProps();
    this.props.bind(this.world, {
      onExplosion: (pos, radius, damage, sourceId, weaponName) => {
        this.explode(pos, radius, damage, sourceId, 3, weaponName, false);
      },
      onShatter: (pos, kind) => this.onPropShatter(pos, kind),
      onNavDirty: () => {
        this.navDirtyAt = this.clock + 0.25;
      },
    });
    this.arena = new ArenaBuilder(this.engine.scene, this.world, this.mats, this.props);
    this.arena.setZombieVisible(zombies);
    this.lighting.setMode(atmosphere);
    this.nav = generateNavGrid(this.world);
    this.transient = new THREE.Group();
    this.transient.name = 'transient';
    this.engine.scene.add(this.transient);
    this.zoneVisuals = [];
    this.zoneVisualKey = '';
    this.botWorld = this.makeBotWorld();
  }

  private createMode(id: GameModeId): GameModeBase {
    switch (id) {
      case 'ffa': return new FreeForAll();
      case 'domination': return new Domination();
      case 'hardpoint': return new Hardpoint();
      case 'zombies': return new ZombiesSurvival();
      case 'tdm':
      default:
        return new TeamDeathmatch();
    }
  }

  private startMatch(modeId: GameModeId): void {
    this.cleanupMatch();
    this.ambient = false;
    this.matchActive = true;
    this.modeId = modeId;
    this.lastModeId = modeId;
    this.clock = 0;
    this.zombieSeq = 0;
    this.perks = resolvePerkEffects(this.loadout.data.perks);
    this.zombieJugg = false;
    this.zombieSpeedCola = false;
    this.zombieDoubleTap = false;
    this.buildWorld(modeId === 'zombies' ? 'zombies' : 'day', modeId === 'zombies');

    const cam = this.engine.camera;
    this.player = new PlayerController(this.world, cam);
    this.player.rig.onFootstep = (surface) => this.onPlayerFootstep(surface);
    this.weapons = new WeaponController(cam, this.player, this.makeWeaponCallbacks());
    this.weapons.sourceId = 'player';
    this.weapons.sourceTeam = TEAM_PLAYER;
    this.weapons.init(this.loadout);
    this.bots = new BotManager(this.botWorld);

    this.roster.set('player', { id: 'player', name: 'YOU', team: TEAM_PLAYER, isZombie: false });

    const sp = this.getSpawn(TEAM_PLAYER, true);
    this.player.resetForSpawn(sp.pos.x, sp.pos.y, sp.pos.z, sp.yaw, this.settings.fov);
    this.player.health.reset({ maxHp: 100, armor: 0 });
    this.player.health.spawnProtection = 1.8;
    this.weapons.resetForSpawn(true);
    this.refreshPerks();

    this.hud.clearTransient();
    this.hitmarker.clear();
    this.mode = this.createMode(modeId);
    this.zombieMode = this.mode instanceof ZombiesSurvival ? this.mode : null;
    this.mode.init(this);

    this.killstreaks.reset();
    this.fieldUpgrades.reset(this.loadout.data.fieldUpgrade, modeId === 'zombies' ? 0.4 : 0.55);
    this.fieldUpgrades.rechargeMult = this.perks.fieldUpgradeRechargeMult;
    this.resetEquipment();

    this.menu.hide();
    this.hud.setVisible(true);
    this.hitmarker.setVisible(true);
    this.hud.pushBanner(this.mode.title, 'info', 2.2);
    this.hud.pushNotice(this.mode.subtitle, 'info', 3.0);
    this.screen = 'playing';
    this.input.clearState();
    this.input.requestPointerLock();
  }

  private cleanupMatch(): void {
    this.screen = 'menu';
    this.cancelCooking();
    if (this.missile.active) this.restoreCameraFromMissile();
    this.input.releasePointerLock();
    this.input.clearState();
    this.endSequenceStarted = false;
    this.killcam.active = false;
    this.hud.setKillcam(false);
    this.hud.setScoreboard(false, []);
    if (this.mode) this.mode.dispose();
    this.mode = null;
    this.zombieMode = null;
    if (this.bots) this.bots.removeAll();
    if (this.matchActive) {
      this.weapons?.dispose();
      this.hitmarker.setVisible(false);
    }
    this.hud.setVisible(false);
    for (const zv of this.zoneVisuals) {
      this.engine.scene.remove(zv.group);
      disposeObject(zv.group);
    }
    this.zoneVisuals = [];
    this.zoneVisualKey = '';
    if (this.transient.parent) {
      this.transient.parent.remove(this.transient);
      disposeObject(this.transient);
    }
    if (this.arena) this.arena.dispose();
    this.particles.clear();
    this.decals.clear();
    for (const t of this.tracers) {
      t.ttl = 0;
      t.line.visible = false;
    }
    this.resetMatchState();
    this.matchActive = false;
    this.ambient = true;
  }

  private resetMatchState(): void {
    this.thrown = [];
    this.smokes = [];
    this.sentries = [];
    this.choppers = [];
    this.trophies = [];
    this.crates = [];
    this.pickups = [];
    this.trackers = [];
    this.insertion = null;
    this.noises = [];
    this.timedAudio = [];
    this.revealedUntil.clear();
    this.roamGoals.clear();
    this.ambientRespawns = [];
    this.roster.clear();
    this.spawnUse.clear();
    this.botKills.clear();
    this.botDeaths.clear();
    this.kills = 0;
    this.deaths = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.newCamos = [];
    this.lastKilledBy = null;
    this.cooking = null;
    this.equipCooldown = 0;
    this.hitFlash = 0;
    this.suppression = 0;
    this.blindRemaining = 0;
    this.blindStrength = 0;
    this.bloodX = 0;
    this.bloodY = 0;
    this.navDirtyAt = null;
    this.frames = [];
    this.nextRecordAt = 0;
    this.killcam = { active: false, killerId: '', startT: 0, endT: 0, t: 0 };
    for (const m of this.trackers) {
      this.transient.remove(m.mesh);
      m.geo.dispose();
      m.mat.dispose();
    }
    this.trackers = [];
  }

  private resetEquipment(): void {
    this.lethalId = this.loadout.data.lethal;
    this.tacticalId = this.loadout.data.tactical;
    this.lethalCount = EQUIPMENT[this.lethalId].maxCarry;
    this.tacticalCount = EQUIPMENT[this.tacticalId].maxCarry;
    this.equipCooldown = 0;
    this.cooking = null;
  }

  private cancelCooking(): void {
    if (!this.cooking) return;
    this.cooking = null;
  }

  // ------------------------------------------------------------------ ModeHost / ZombiesHost

  getSpawn(team: number, isPlayer: boolean): SpawnPoint {
    const anchors = this.arena.data.spawnAnchors;
    let pool = team === TEAM_PLAYER
      ? anchors.filter((a) => a.team === TEAM_PLAYER)
      : team === TEAM_ENEMY
        ? anchors.filter((a) => a.team === TEAM_ENEMY)
        : anchors.slice();
    if (pool.length === 0) pool = anchors.slice();
    if (pool.length === 0) return { id: 'fallback', pos: new THREE.Vector3(0, 0, 24), yaw: 0, team };

    const others: THREE.Vector3[] = [];
    if (this.matchActive && this.player && this.player.health.alive) others.push(this.player.position);
    if (this.bots) {
      for (const b of this.bots.bots) {
        if (b.alive && b.team !== team) others.push(b.position);
      }
    }
    let best = pool[0]!;
    let bestScore = -Infinity;
    for (const a of pool) {
      let nearest = 34;
      for (const o of others) {
        const d = Math.hypot(o.x - a.pos.x, o.z - a.pos.z);
        if (d < nearest) nearest = d;
      }
      const used = this.spawnUse.get(a.id) ?? 0;
      const score = (isPlayer ? Math.min(nearest, 34) * 1.2 : Math.min(nearest, 30)) - used * 5 + Math.random() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    this.spawnUse.set(best.id, (this.spawnUse.get(best.id) ?? 0) + 1);
    return { id: best.id, pos: best.pos.clone(), yaw: best.yaw, team };
  }

  getCombatants(): CombatantInfo[] {
    const list: CombatantInfo[] = [];
    if (this.matchActive && this.player && this.player.health.alive) {
      const p = this.player;
      list.push({
        id: 'player', name: 'YOU', team: TEAM_PLAYER, position: p.position,
        eye: new THREE.Vector3(p.position.x, p.position.y + p.eyeHeight, p.position.z),
        yaw: p.yaw, alive: true, isPlayer: true, isZombie: false,
      });
    }
    if (this.bots) {
      for (const b of this.bots.bots) {
        if (!b.alive) continue;
        list.push({
          id: b.id, name: b.name, team: b.team, position: b.position, eye: b.eye, yaw: b.yaw,
          alive: b.alive, isPlayer: false, isZombie: b.isZombie,
        });
      }
    }
    return list;
  }

  getWorld(): CollisionWorld {
    return this.world;
  }

  spawnBot(team: number, zombie = false, hp?: number): void {
    if (!this.bots) return;
    const sp = this.getSpawn(team, false);
    const pos = this.nav.nearestWalkable(sp.pos.x, sp.pos.z);
    const bot = this.bots.spawnBot(team, {
      position: pos, yaw: sp.yaw, zombie, hp, protection: this.bots.now + 1.6,
    });
    this.roster.set(bot.id, { id: bot.id, name: bot.name, team, isZombie: zombie });
    if (!this.botKills.has(bot.id)) this.botKills.set(bot.id, 0);
    if (!this.botDeaths.has(bot.id)) this.botDeaths.set(bot.id, 0);
    if (this.mode instanceof FreeForAll) this.mode.noteBotName(bot.id, bot.name);
  }

  spawnZombie(round: number): void {
    if (!this.bots) return;
    const pts = this.arena.data.zombie.spawnPoints;
    const pp = this.player.position;
    let spot: THREE.Vector3 | null = null;
    let bestD = -1;
    for (const sp of pts) {
      const d = Math.hypot(sp.x - pp.x, sp.z - pp.z) + Math.random() * 10;
      if (d > bestD) {
        bestD = d;
        spot = sp;
      }
    }
    if (!spot) spot = this.getSpawn(TEAM_ZOMBIE, false).pos;
    const pos = this.nav.nearestWalkable(spot.x, spot.z);
    const yaw = Math.atan2(-(pp.x - pos.x), -(pp.z - pos.z));
    const hp = 90 + (Math.max(1, round) - 1) * 22;
    const bot = this.bots.spawnBot(TEAM_ZOMBIE, {
      position: pos, yaw, zombie: true, hp, name: `Infected ${++this.zombieSeq}`, protection: 0,
    });
    this.roster.set(bot.id, { id: bot.id, name: bot.name, team: TEAM_ZOMBIE, isZombie: true });
  }

  respawnPlayer(): void {
    if (!this.matchActive || !this.player) return;
    let x: number;
    let y: number;
    let z: number;
    let yaw: number;
    if (this.insertion) {
      x = this.insertion.pos.x;
      y = this.insertion.pos.y;
      z = this.insertion.pos.z;
      yaw = this.insertion.yaw;
      this.transient.remove(this.insertion.group);
      disposeObject(this.insertion.group);
      this.insertion = null;
    } else {
      const sp = this.getSpawn(TEAM_PLAYER, true);
      x = sp.pos.x;
      y = sp.pos.y;
      z = sp.pos.z;
      yaw = sp.yaw;
    }
    this.player.health.reset({ maxHp: this.zombieJugg ? 250 : 100, armor: 0 });
    this.player.health.spawnProtection = 1.8;
    this.player.resetForSpawn(x, y, z, yaw, this.settings.fov);
    this.weapons.resetForSpawn(true);
    this.weapons.setHidden(false);
    this.resetEquipment();
    this.blindRemaining = 0;
    this.hitFlash = 0;
    this.suppression = 0;
    this.bloodX = 0;
    this.bloodY = 0;
    this.hitmarker.clear();
    this.refreshPerks();
  }

  onModeEvent(text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    if (!this.matchActive) return;
    this.hud.pushNotice(text, tone, 3.4);
    if (/^ROUND \d+$/.test(text)) {
      this.hud.pushBanner(text, tone, 2.2);
      this.foley.streakAlarm();
    }
  }

  getPlayerPos(): THREE.Vector3 {
    return this.player.position;
  }

  getZombieArea(): ZombieAreaData {
    return this.arena.data.zombie;
  }

  grantWeaponById(weaponId: string): boolean {
    if (!this.weapons || !WEAPONS[weaponId]) return false;
    if (this.weapons.currentStats.id === weaponId) return false;
    return this.weapons.grantWeapon(weaponId, this.loadout.getAttachments(weaponId), this.loadout.getCamo(weaponId));
  }

  upgradePlayerWeapon(): boolean {
    if (!this.weapons) return false;
    return this.weapons.upgradeCurrent();
  }

  grantZombiePerk(kind: PerkMachineKind): boolean {
    if (!this.matchActive) return false;
    if (kind === 'jugg') {
      this.zombieJugg = true;
      this.player.health.setMaxHp(250, true);
      return true;
    }
    if (kind === 'speed') {
      this.zombieSpeedCola = true;
      return true;
    }
    if (kind === 'doubletap') {
      this.zombieDoubleTap = true;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ session flow

  private pauseGame(): void {
    if (this.screen !== 'playing') return;
    this.screen = 'paused';
    this.worldPaused();
    this.cancelCooking();
    this.input.clearState();
    this.input.releasePointerLock();
    this.hud.setScoreboard(false, []);
    const snap = this.mode ? this.mode.getSnapshot() : null;
    this.menu.showPause(snap ? `${snap.title} // ${snap.scoreLeft.label} ${snap.scoreLeft.value} — ${snap.scoreRight.value} ${snap.scoreRight.label}` : '');
  }

  private worldPaused(): void {
    // Placeholder hook kept for symmetry; simulation is frozen while paused.
  }

  private resumeGame(): void {
    if (this.screen !== 'paused') return;
    this.menu.hide();
    this.screen = 'playing';
    this.input.clearState();
    this.input.requestPointerLock();
  }

  private quitToMenu(): void {
    this.menu.hide();
    this.startAmbient();
  }

  // ------------------------------------------------------------------ BotWorld adapter

  private get ballisticCallbacks(): BallisticCallbacks {
    if (!this._ballisticCb) this._ballisticCb = this.makeBallisticCallbacks();
    return this._ballisticCb;
  }

  private makeBotWorld(): BotWorld {
    return {
      scene: this.engine.scene,
      collision: this.world,
      getNav: () => this.nav,
      getTargets: () => this.getPerceptionTargets(),
      getGoal: (bot) => this.getBotGoal(bot),
      isSmokeBlocked: (a, b) => this.isSmokeBlocked(a, b),
      getNoises: () => this.noises,
      onBotShot: (bot, origin, aimPoint) => this.handleBotShot(bot, origin, aimPoint),
      onZombieMelee: (bot) => this.handleZombieMelee(bot),
      onBotDeath: (bot, killerId, killerTeam, headshot, weaponName, dir, point) =>
        this.handleBotDeath(bot, killerId, killerTeam, headshot, weaponName, dir, point),
      onBotFootstep: (bot, pos) => this.handleBotFootstep(bot, pos),
      onBotGrenade: (bot, target) => this.throwBotGrenade(bot, target),
    };
  }

  private getPerceptionTargets(): PerceptionTarget[] {
    const list: PerceptionTarget[] = [];
    if (this.bots) {
      for (const b of this.bots.bots) {
        if (!b.alive) continue;
        list.push({
          id: b.id, team: b.team, position: b.position, eye: b.eye, height: b.height,
          alive: b.alive, isPlayer: false, isZombie: b.isZombie, crouching: b.crouching,
        });
      }
    }
    if (this.matchActive && this.player && this.player.health.alive && this.screen === 'playing') {
      const p = this.player;
      const low = p.state === 'crouch' || p.state === 'slide' || p.state === 'dive' || p.state === 'prone' || p.state === 'mantle';
      list.push({
        id: 'player', team: TEAM_PLAYER, position: p.position,
        eye: scratchEye.set(p.position.x, p.position.y + p.eyeHeight, p.position.z),
        height: p.lsm.capsuleHeight, alive: true, isPlayer: true, isZombie: false, crouching: low,
      });
    }
    return list;
  }

  private getBallisticTargets(): BallisticTarget[] {
    const list: BallisticTarget[] = [];
    if (this.bots) {
      for (const b of this.bots.bots) if (b.alive) list.push(b);
    }
    if (this.player && this.playerTarget.alive) list.push(this.playerTarget);
    return list;
  }

  private getBotGoal(bot: BotActor): BotGoal {
    const goals = this.matchActive && this.mode ? this.mode.getGoals() : [];
    if (goals.length > 0 && !bot.isZombie && this.modeId !== 'zombies') {
      const h = ((bot.id.charCodeAt(bot.id.length - 1) + bot.id.length * 3) % goals.length + goals.length) % goals.length;
      return { position: goals[h]!, kind: 'objective' };
    }
    const cached = this.roamGoals.get(bot.id);
    if (cached && this.clock < cached.until && Math.hypot(cached.pos.x - bot.position.x, cached.pos.z - bot.position.z) > 2.4) {
      return { position: cached.pos, kind: 'roam' };
    }
    const anchors = this.arena.data.patrolAnchors;
    if (anchors.length === 0) return { position: this.nav.nearestWalkable(0, 0), kind: 'roam' };
    const enemies: THREE.Vector3[] = [];
    if (this.matchActive && this.player && this.player.health.alive && bot.team !== TEAM_PLAYER) enemies.push(this.player.position);
    for (const b of this.bots.bots) {
      if (b.alive && b.team !== bot.team && !b.isZombie) enemies.push(b.position);
    }
    let best = anchors[Math.floor(Math.random() * anchors.length)]!;
    let bestScore = -Infinity;
    for (let i = 0; i < 10; i++) {
      const a = anchors[Math.floor(Math.random() * anchors.length)]!;
      const dSelf = Math.hypot(a.x - bot.position.x, a.z - bot.position.z);
      if (dSelf < 5) continue;
      let dEnemy = 30;
      for (const e of enemies) dEnemy = Math.min(dEnemy, Math.hypot(e.x - a.x, e.z - a.z));
      const score = -Math.abs(dSelf - 14) * 0.6 - dEnemy * 0.55 + Math.random() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    const pos = best.clone();
    pos.y = this.nav.heightAt(pos.x, pos.z);
    this.roamGoals.set(bot.id, { pos, until: this.clock + 9 + Math.random() * 5 });
    return { position: pos, kind: 'roam' };
  }

  private isSmokeBlocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    for (const s of this.smokes) {
      if (this.clock >= s.until) continue;
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abz = b.z - a.z;
      const len2 = abx * abx + aby * aby + abz * abz || 1;
      const cy0 = s.pos.y + 1.2;
      const t = clamp(((s.pos.x - a.x) * abx + (cy0 - a.y) * aby + (s.pos.z - a.z) * abz) / len2, 0, 1);
      const cx = a.x + abx * t - s.pos.x;
      const cy = a.y + aby * t - cy0;
      const cz = a.z + abz * t - s.pos.z;
      if (cx * cx + cy * cy + cz * cz <= SMOKE_RADIUS * SMOKE_RADIUS) return true;
    }
    return false;
  }

  private worldSound(pos: THREE.Vector3): WorldSound {
    return { pos, occluded: isOccluded(this.world, this.engine.camera.position, pos) };
  }

  private isIndoor(pos: THREE.Vector3): boolean {
    const up = scratchUp.set(0, 1, 0);
    const hit = this.world.raycast(scratchOrigin.set(pos.x, pos.y + 1.2, pos.z), up, 16);
    return hit !== null;
  }

  private playSpatialGunshot(pos: THREE.Vector3, category: GunCategory, suppressed: boolean, volume: number, upgraded = false): void {
    if (!this.audio.ctx) return;
    const occluded = isOccluded(this.world, this.engine.camera.position, pos);
    const dest = createSpatialInput(this.audio, pos, occluded, 80) ?? this.audio.sfx;
    if (!dest) return;
    synthesizeGunshot(this.audio, dest, { category, suppressed, upgraded, indoor: occluded, volume });
  }

  private killerNameFor(killerId: string): string {
    if (killerId === 'player') return 'YOU';
    if (killerId === 'sentry') return 'SENTRY TURRET';
    if (killerId === 'chopper') return 'ATTACK CHOPPER';
    if (killerId.startsWith('barrel')) return 'FUEL BARREL';
    if (killerId.startsWith('zombie')) return 'INFECTED';
    const bot = this.bots ? this.bots.getBot(killerId) : undefined;
    return bot ? bot.name : 'FIELD';
  }

  private handleBotShot(bot: BotActor, origin: THREE.Vector3, aimPoint: THREE.Vector3): void {
    const dir = new THREE.Vector3().subVectors(aimPoint, origin);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    const spec = makeShotSpec({
      sourceId: bot.id, sourceTeam: bot.team, weaponId: bot.weaponId, weaponName: bot.weaponName,
      origin: origin.clone(), direction: dir, muzzlePosition: origin.clone(),
      damage: { ...bot.damage }, range: bot.range, muzzleVelocity: 820, isBot: true, loudnessMult: 1,
    });
    this.ballistics.firePellet(spec, dir, this.world, this.getBallisticTargets(), this.ballisticCallbacks);
    this.noises.push({ pos: origin.clone(), radius: 38, team: bot.team, time: this.bots.now, kind: 'gunfire' });
    if (this.matchActive) {
      this.revealedUntil.set(bot.id, this.clock + 2.2);
      if (this.screen === 'playing' && this.engine.camera.position.distanceToSquared(origin) < 48 * 48) {
        this.hud.pushPing(origin.x, origin.z, 'gunfire');
      }
    }
    this.particles.spawnMuzzleFlash(origin, dir, false);
    const cat: GunCategory = bot.personality === 'sniper' ? 'sniper' : bot.personality === 'anchor' ? 'rifle' : 'smg';
    this.playSpatialGunshot(origin, cat, false, 0.75);
  }

  private handleZombieMelee(bot: BotActor): void {
    if (!this.matchActive || this.screen !== 'playing' || !this.player.health.alive) return;
    const p = this.player;
    const dx = p.position.x - bot.position.x;
    const dz = p.position.z - bot.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 2.3 || Math.abs(p.position.y - bot.position.y) > 1.4) return;
    const round = this.zombieMode?.round ?? 1;
    const dmg = 30 + round * 2;
    const dir = new THREE.Vector3(dx, 0.25, dz).normalize();
    this.foley.knifeHit(this.worldSound(bot.eye));
    this.particles.spawnBlood(new THREE.Vector3(p.position.x, p.position.y + 1.05, p.position.z), dir);
    this.hurtPlayer(dmg, bot.id, bot.name, 'Infected', dir, new THREE.Vector3(p.position.x, p.position.y + 1.05, p.position.z), false, false);
  }

  private handleBotFootstep(bot: BotActor, pos: THREE.Vector3): void {
    if (!this.matchActive) {
      if (this.audio.ctx && this.engine.camera.position.distanceToSquared(pos) < 34 * 34) {
        this.foley.footstep('concrete', 0.35, this.worldSound(pos));
      }
      return;
    }
    if (this.screen !== 'playing') return;
    if (this.engine.camera.position.distanceToSquared(pos) > 44 * 44) return;
    this.foley.footstep('concrete', bot.isZombie ? 0.55 : 0.5, this.worldSound(pos));
    if (bot.isZombie && Math.random() < 0.16) this.foley.zombieGroan(this.worldSound(pos));
    if (this.perks.tracker && bot.team !== TEAM_PLAYER && !bot.isZombie && !bot.crouching) this.addTrackerMark(pos);
  }

  private addTrackerMark(pos: THREE.Vector3): void {
    const geo = new THREE.CircleGeometry(0.13, 10);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff2a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    const y = Math.max(pos.y, this.nav.heightAt(pos.x, pos.z));
    mesh.position.set(pos.x, y + 0.035, pos.z);
    this.transient.add(mesh);
    this.trackers.push({ pos: mesh.position.clone(), until: this.clock + 3.6, mesh, geo, mat });
    while (this.trackers.length > 36) {
      const old = this.trackers.shift()!;
      this.transient.remove(old.mesh);
      old.geo.dispose();
      old.mat.dispose();
    }
  }

  private spawnPickup(kind: 'ammo' | 'knife', at: THREE.Vector3): void {
    const gy = this.nav.heightAt(at.x, at.z);
    const group = new THREE.Group();
    if (kind === 'ammo') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x39c8ff, emissive: 0x1687cf, emissiveIntensity: 1.5, roughness: 0.4, metalness: 0.3 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.24), mat);
      group.add(mesh);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.26), new THREE.MeshStandardMaterial({ color: 0x0e2233, roughness: 0.6 }));
      strap.position.y = 0.03;
      group.add(strap);
    } else {
      const mat = new THREE.MeshStandardMaterial({ color: 0xc7d0d8, metalness: 0.85, roughness: 0.28 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.075), mat);
      group.add(mesh);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.06), new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.8 }));
      handle.position.x = 0.17;
      group.add(handle);
    }
    const pos = new THREE.Vector3(at.x + (Math.random() - 0.5) * 0.5, gy + 0.28, at.z + (Math.random() - 0.5) * 0.5);
    group.position.copy(pos);
    this.transient.add(group);
    this.pickups.push({ group, pos, until: this.clock + 28, kind });
  }

  private handleBotDeath(
    bot: BotActor,
    killerId: string | null,
    killerTeam: number | null,
    headshot: boolean,
    weaponName: string,
    _dir: THREE.Vector3,
    _point: THREE.Vector3,
  ): void {
    if (this.ambient || !this.matchActive || this.screen !== 'playing') {
      if (this.ambient || !this.matchActive) {
        this.ambientRespawns.push({ at: this.bots.now + 2.2 + Math.random() * 1.6, team: bot.team });
      }
      return;
    }
    const rawKiller = killerId ?? 'field';
    this.botDeaths.set(bot.id, (this.botDeaths.get(bot.id) ?? 0) + 1);
    if (rawKiller.startsWith('bot-')) this.botKills.set(rawKiller, (this.botKills.get(rawKiller) ?? 0) + 1);
    const killerName = rawKiller === 'field' ? 'FIELD' : this.killerNameFor(rawKiller);
    let kTeam: number;
    if (rawKiller === 'player' || rawKiller === 'sentry' || rawKiller === 'chopper') kTeam = TEAM_PLAYER;
    else if (rawKiller.startsWith('barrel')) kTeam = 3;
    else {
      const kb = this.bots.getBot(rawKiller);
      kTeam = kb ? kb.team : (killerTeam ?? 3);
    }
    const playerSide = rawKiller === 'player' || rawKiller === 'sentry' || rawKiller === 'chopper';
    const credited = playerSide && !(this.modeId === 'ffa' && rawKiller !== 'player');
    if (credited) {
      this.kills++;
      this.streak++;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;
      const earned = this.killstreaks.onKill();
      for (const e of earned) {
        const def = STREAK_BY_ID[e.id];
        this.hud.pushNotice(`${e.name.toUpperCase()} READY — PRESS [${def.keyLabel}]`, 'good', 3.6);
        this.foley.streakReady();
      }
      this.fieldUpgrades.onKill();
      if (this.perks.quickFix) this.player.health.instantRegen();
      const wid = this.weapons.currentStats.id;
      const reward = this.progression.registerKill(wid, headshot);
      const short = WEAPONS[wid]?.shortName ?? wid;
      for (const c of reward.newCamos) {
        this.newCamos.push({ weapon: short, camo: CAMO_INFO[c].name });
        this.hud.pushNotice(`NEW CAMO UNLOCKED: ${CAMO_INFO[c].name.toUpperCase()} — ${short}`, 'good', 3.8);
      }
      if (reward.newCamos.length > 0) this.foley.streakReady();
      if (reward.weaponLevelUp) this.hud.pushNotice(`${short} LEVEL UP`, 'good', 2.2);
      if (this.perks.scavenger && !bot.isZombie) this.spawnPickup('ammo', bot.position);
      this.hitmarker.trigger(headshot ? 'headshotKill' : 'kill');
      if (rawKiller !== 'player') this.foley.hit(headshot ? 'headshotKill' : 'kill');
    }
    this.hud.pushKillFeed(killerName, bot.name, weaponName, headshot, credited, rawKiller === 'player');
    if (bot.isZombie && Math.random() < 0.35) this.foley.zombieGroan(this.worldSound(bot.eye));
    if (this.mode) {
      this.mode.onKill({
        killerId, killerName, killerTeam: killerId === null ? null : kTeam, victimId: bot.id, victimName: bot.name,
        victimTeam: bot.team, headshot, weaponName,
      });
      if (this.mode.ended) this.beginEndSequence();
    }
  }

  // ------------------------------------------------------------------ ballistics & weapon callbacks

  private makeBallisticCallbacks(): BallisticCallbacks {
    return {
      onTargetHit: (ev) => this.onBallisticTargetHit(ev),
      onWorldHit: (ev) => this.onBallisticWorldHit(ev),
      onPenetration: (ev) => this.onBallisticPenetration(ev),
      onRicochet: (ev) => this.particles.spawnSparks(ev.point, ev.normal, 8),
      onTracer: (ev) => this.spawnTracer(ev),
    };
  }

  private onBallisticTargetHit(ev: TargetHitEvent): void {
    const target = ev.target;
    if (target.isPlayer) return;
    this.particles.spawnBlood(ev.point, ev.dir);
    if (ev.spec.isBot) return;
    if (ev.spec.sourceId === 'player') {
      const kind: HitmarkerKind = ev.zone === 'head'
        ? (ev.killed ? 'headshotKill' : 'headshot')
        : ev.killed ? 'kill' : ev.armorHit ? 'armor' : 'hit';
      this.hitmarker.trigger(kind);
      if (target.isZombie && this.zombieMode) this.zombieMode.addHitPoints();
      if (!ev.killed) this.foley.hit(ev.zone === 'head' ? 'headshot' : ev.armorHit ? 'armor' : 'hit');
    }
  }

  private onBallisticWorldHit(ev: WorldHitEvent): void {
    const hit = ev.hit;
    this.particles.spawnImpact(hit.point, hit.normal, hit.material);
    this.decals.addBulletHole(hit.point, hit.normal, hit.material);
    this.props.handleWorldHit(hit, Math.max(ev.spec.damage.chest, 1), ev.spec.sourceId);
  }

  private onBallisticPenetration(ev: PenetrationEvent): void {
    const out = scratchUp.copy(ev.spec.direction).negate();
    this.particles.spawnImpact(ev.exit, out, ev.material);
  }

  private spawnTracer(ev: TracerEvent): void {
    const slot = this.tracers[this.tracerCursor % MAX_TRACERS]!;
    this.tracerCursor++;
    slot.from.copy(ev.from);
    slot.to.copy(ev.to);
    const sid = ev.spec.sourceId;
    const color = sid === 'player' ? (ev.spec.upgraded ? 0x5fe3ff : 0xffb347) : (sid === 'sentry' || sid === 'chopper' ? 0x66e0ff : 0xff6a3d);
    slot.mat.color.setHex(color);
    slot.ttl = slot.max = ev.spec.isBot ? 0.1 : 0.07;
    const posAttr = slot.geo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, ev.from.x, ev.from.y, ev.from.z);
    posAttr.setXYZ(1, ev.to.x, ev.to.y, ev.to.z);
    posAttr.needsUpdate = true;
    slot.line.visible = true;
    slot.mat.opacity = 0.82;
  }

  private updateTracers(dt: number): void {
    for (const t of this.tracers) {
      if (t.ttl <= 0) continue;
      t.ttl -= dt;
      if (t.ttl <= 0) {
        t.ttl = 0;
        t.line.visible = false;
      } else {
        t.mat.opacity = (t.ttl / t.max) * 0.82;
      }
    }
  }

  private makeWeaponCallbacks() {
    return {
      onFire: (specs: ShotSpec[], stats: import('./weapons/WeaponDefinitions').ResolvedWeaponStats, isAds: boolean) => {
        const targets = this.getBallisticTargets();
        for (let i = 0; i < specs.length; i++) {
          const sp = specs[i]!;
          this.ballistics.firePellet(sp, sp.direction, this.world, targets, this.ballisticCallbacks, i);
        }
        const first = specs[0];
        const muzzle = first ? first.muzzlePosition : this.engine.camera.position;
        const dir = first ? first.direction : scratchForward.set(0, 0, -1);
        this.particles.spawnMuzzleFlash(muzzle, dir, stats.suppressed);
        const radius = 38 * stats.loudnessMult * (stats.suppressed ? 0.24 : 1);
        this.noises.push({ pos: muzzle.clone(), radius, team: TEAM_PLAYER, time: this.bots.now, kind: 'gunfire' });
        if (this.audio.sfx) {
          synthesizeGunshot(this.audio, this.audio.sfx, {
            category: mapGunCategory(stats.def.cls), suppressed: stats.suppressed,
            upgraded: this.weapons.currentSlot.upgraded, indoor: this.isIndoor(this.player.position), volume: 1,
          });
        }
        this.foley.shell(0.55);
        this.player.rig.addShake(isAds ? 0.012 : 0.024 + stats.recoilV * 0.006);
      },
      onReloadStart: (_stats: import('./weapons/WeaponDefinitions').ResolvedWeaponStats, duration: number) => {
        this.foley.magOut();
        this.timedAudio.push({ at: this.clock + duration * 0.56, fn: () => this.foley.magIn() });
        this.timedAudio.push({ at: this.clock + duration * 0.9, fn: () => this.foley.bolt() });
      },
      onReloadEnd: (_stats: import('./weapons/WeaponDefinitions').ResolvedWeaponStats) => {
        // Reload completion is silent; the bolt foley fires from the timed queue.
      },
      onDryFire: (stats: import('./weapons/WeaponDefinitions').ResolvedWeaponStats) => {
        this.foley.dryFire();
        if (this.weapons.currentSlot.reserve <= 0) this.hud.pushNotice('OUT OF AMMO', 'warn', 1.6);
        void stats;
      },
      onFireMode: (label: string, _stats: import('./weapons/WeaponDefinitions').ResolvedWeaponStats) => {
        this.foley.click();
        this.hud.pushNotice(`FIRE MODE: ${label}`, 'info', 1.4);
      },
      onSwap: (_stats: import('./weapons/WeaponDefinitions').ResolvedWeaponStats) => {
        this.foley.swap();
      },
    };
  }

  private onPlayerFootstep(surface: import('./core/GameTypes').SurfaceKind): void {
    if (!this.matchActive || !this.player) return;
    const p = this.player;
    const silent = this.fieldUpgrades.deadSilenceActive;
    const noisy = p.state === 'sprint' || p.state === 'tacSprint';
    const vol = silent ? 0.12 : p.state === 'crouch' ? 0.22 : noisy ? 0.95 : 0.6;
    this.foley.footstep(surface, vol);
    if (!silent) {
      this.noises.push({
        pos: p.position.clone(), radius: noisy ? 15 : p.state === 'crouch' ? 3 : 7,
        team: TEAM_PLAYER, time: this.bots.now, kind: 'footstep',
      });
    }
  }

  // ------------------------------------------------------------------ active match tick

  private updatePlaying(dt: number): void {
    this.clock += dt;
    const input = this.input;
    const p = this.player;
    const w = this.weapons;

    if (input.consumePressed('pause')) {
      this.pauseGame();
      return;
    }

    this.hitFlash = Math.max(0, this.hitFlash - dt * 1.5);
    this.suppression = Math.max(0, this.suppression - dt * 0.85);
    if (this.blindRemaining > 0) this.blindRemaining = Math.max(0, this.blindRemaining - dt);
    if (this.equipCooldown > 0) this.equipCooldown = Math.max(0, this.equipCooldown - dt);

    const now = this.bots.now;
    while (this.noises.length > 0 && this.noises[0]!.time < now - 1.2) this.noises.shift();
    for (let i = this.timedAudio.length - 1; i >= 0; i--) {
      const t = this.timedAudio[i]!;
      if (this.clock >= t.at) {
        this.timedAudio.splice(i, 1);
        t.fn();
      }
    }

    p.speedMult = this.fieldUpgrades.deadSilenceActive ? 1.1 : 1.0;
    w.setCombatModifiers({
      reloadMult: this.perks.reloadMult * (this.zombieSpeedCola ? 0.5 : 1),
      swapMult: this.perks.swapMult * (this.zombieSpeedCola ? 0.65 : 1),
      fireRateMult: this.zombieDoubleTap ? 1.33 : 1,
      swapOverrideMs: this.perks.amped ? 90 : undefined,
    });
    this.fieldUpgrades.update(dt);
    const prevSweep = this.killstreaks.uavSweepTimer;
    this.killstreaks.update(dt);
    if (this.killstreaks.uavActive && this.killstreaks.uavSweepTimer > prevSweep + 0.5) this.foley.uavBeep();

    const alive = p.health.alive;
    const missile = this.missile.active;

    if (alive && missile) {
      this.updateMissile(dt, input);
      w.update(dt, input, false);
    } else if (alive) {
      p.update(dt, input, this.settings);
      p.health.update(dt);
      w.update(dt, input, true);
      this.handleEquipment(dt, input);
      this.handleFieldUpgrade(input);
      this.handleStreaks(input);
      this.handleZombieInteract(input);
      if (p.justLanded > 2.0) this.foley.land(clamp(p.justLanded / 12, 0.3, 1));
    } else {
      input.consumeMouseDelta();
      w.update(dt, input, false);
    }

    if (this.mode) {
      this.mode.update(dt);
      if (this.mode.ended) {
        this.beginEndSequence();
        return;
      }
    }

    if (this.navDirtyAt !== null && this.clock >= this.navDirtyAt) {
      this.navDirtyAt = null;
      this.nav = generateNavGrid(this.world);
      this.bots.notifyNavChanged();
    }

    this.bots.update(dt);
    if (this.screen !== 'playing') return;

    this.ballistics.update(dt, this.world, this.getBallisticTargets(), this.ballisticCallbacks);
    this.updateThrown(dt);
    if (this.screen !== 'playing') return;
    this.props.update(dt);
    if (this.screen !== 'playing') return;
    this.updateSmokes(dt);
    this.updateSentries(dt);
    this.updateChoppers(dt);
    this.updateDeployables(dt);

    this.syncZoneVisuals(this.mode ? this.mode.getZoneMarkers() : []);

    this.particles.update(dt);
    this.decals.update(dt);
    this.updateTracers(dt);
    this.lighting.update(dt, this.clock);
    this.recordFrame();
    this.audio.updateListener(this.engine.camera);
    this.updateHud(dt, alive, missile);
    const highAlert = this.computeHighAlert(alive);
    const lowHealth = alive ? clamp(1 - p.health.hpFraction, 0, 1) : 0;
    this.hitmarker.update(dt, { lowHealth, suppression: this.suppression, highAlert });
  }

  // ------------------------------------------------------------------ equipment

  private forwardXZ(): { x: number; z: number } {
    return { x: -Math.sin(this.player.yaw), z: -Math.cos(this.player.yaw) };
  }

  private handleEquipment(dt: number, input: InputManager): void {
    const lethal = EQUIPMENT[this.lethalId];
    if (lethal.action === 'cook') {
      if (!this.cooking) {
        if (this.lethalCount > 0 && input.consumePressed('lethal')) {
          this.cooking = { time: 0, weaponName: lethal.name };
          this.foley.click();
        }
      } else {
        if (input.isDown('lethal')) this.cooking.time += dt;
        if (this.cooking.time >= lethal.fuse) {
          this.cooking = null;
          this.lethalCount = Math.max(0, this.lethalCount - 1);
          this.throwGrenade('frag', 0.03, true);
          this.equipCooldown = 0.5;
        } else if (!input.isDown('lethal')) {
          const remaining = Math.max(0.1, lethal.fuse - this.cooking.time);
          this.cooking = null;
          this.lethalCount = Math.max(0, this.lethalCount - 1);
          this.throwGrenade('frag', remaining, false);
          this.equipCooldown = 0.5;
        }
      }
    } else if (this.equipCooldown <= 0 && this.lethalCount > 0 && input.consumePressed('lethal')) {
      if (this.lethalId === 'knife') {
        this.lethalCount--;
        this.equipCooldown = 0.55;
        this.throwKnife();
      } else if (this.lethalId === 'semtex') {
        this.lethalCount--;
        this.equipCooldown = 0.55;
        this.throwGrenade('semtex', lethal.fuse, false);
      }
    }

    const tac = EQUIPMENT[this.tacticalId];
    if (this.equipCooldown <= 0 && this.tacticalCount > 0 && input.consumePressed('tactical')) {
      if (tac.action === 'instant') {
        this.tacticalCount--;
        this.equipCooldown = 0.4;
        this.player.health.fullHeal();
        this.player.refillTac();
        this.foley.buy();
        this.hud.pushNotice('STIM INJECTED', 'good', 1.4);
      } else {
        this.tacticalCount--;
        this.equipCooldown = 0.55;
        this.throwGrenade(this.tacticalId === 'flash' ? 'flash' : 'smoke', tac.fuse, false);
      }
    }
  }

  private viewBasis(): { f: THREE.Vector3; r: THREE.Vector3; eye: THREE.Vector3 } {
    const yaw = this.player.yaw;
    const pitch = this.player.pitch;
    const cp = Math.cos(pitch);
    return {
      f: new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp),
      r: new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
      eye: this.engine.camera.position.clone(),
    };
  }

  private makeGrenadeMesh(kind: ThrowKind): THREE.Object3D {
    const g = new THREE.Group();
    if (kind === 'frag') {
      const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.078, 1), new THREE.MeshStandardMaterial({ color: 0x3b4436, roughness: 0.62, metalness: 0.35 }));
      g.add(body);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0x8a8f93, metalness: 0.8, roughness: 0.3 }));
      cap.position.y = 0.085;
      g.add(cap);
    } else if (kind === 'semtex') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.075, 0.17), new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 0.7 }));
      g.add(body);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, 0.04), new THREE.MeshBasicMaterial({ color: 0xff3226, toneMapped: false }));
      led.position.set(0, 0.045, 0.03);
      g.add(led);
    } else if (kind === 'flash') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.17, 10), new THREE.MeshStandardMaterial({ color: 0xb9bfc5, metalness: 0.75, roughness: 0.32 }));
      g.add(body);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 10), new THREE.MeshStandardMaterial({ color: 0x4d6b52, roughness: 0.6 }));
      g.add(body);
    }
    return g;
  }

  private throwGrenade(kind: ThrowKind, fuse: number, dropAtFeet: boolean): void {
    const { f, r, eye } = this.viewBasis();
    const start = new THREE.Vector3(eye.x + f.x * 0.45 + r.x * 0.26, eye.y + f.y * 0.3 - 0.16, eye.z + f.z * 0.45 + r.z * 0.26);
    const vel = dropAtFeet
      ? new THREE.Vector3(this.player.velocity.x * 0.25, 0.6, this.player.velocity.z * 0.25)
      : new THREE.Vector3(f.x * 16.5 + this.player.velocity.x * 0.55 + r.x * 1.1, f.y * 16.5 + 4.4, f.z * 16.5 + this.player.velocity.z * 0.55 + r.z * 1.1);
    const mesh = this.makeGrenadeMesh(kind);
    mesh.position.copy(start);
    this.transient.add(mesh);
    const body = new RigidBodyLight(kind === 'smoke' ? 0.11 : 0.075, 0.3, 0.5);
    body.launch(start, vel);
    body.angVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    const equipId: EquipmentId = kind === 'frag' ? 'frag' : kind === 'semtex' ? 'semtex' : kind === 'flash' ? 'flash' : 'smoke';
    this.thrown.push({
      kind, body, mesh, fuse, sourceId: 'player', sourceTeam: TEAM_PLAYER, ownerIsPlayer: true, stuck: false,
      weaponName: EQUIPMENT[equipId].name, alive: true, age: 0, beepTimer: 0,
    });
    this.foley.meleeSwing(0.7);
  }

  private makeKnifeMesh(): THREE.Object3D {
    const g = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.055, 0.3), new THREE.MeshStandardMaterial({ color: 0xd0d8de, metalness: 0.9, roughness: 0.22 }));
    blade.position.z = -0.1;
    g.add(blade);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.12), new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.85 }));
    handle.position.z = 0.1;
    g.add(handle);
    return g;
  }

  private throwKnife(): void {
    const { f, r, eye } = this.viewBasis();
    const start = new THREE.Vector3(eye.x + f.x * 0.5 + r.x * 0.2, eye.y + f.y * 0.3 - 0.1, eye.z + f.z * 0.5 + r.z * 0.2);
    const vel = new THREE.Vector3(f.x * 34 + this.player.velocity.x * 0.4, f.y * 34 + 1.4, f.z * 34 + this.player.velocity.z * 0.4);
    const mesh = this.makeKnifeMesh();
    mesh.position.copy(start);
    mesh.lookAt(start.clone().add(vel));
    this.transient.add(mesh);
    const body = new RigidBodyLight(0.05, 0.15, 0.3);
    body.gravityScale = 0.35;
    body.launch(start, vel);
    this.thrown.push({
      kind: 'knife', body, mesh, fuse: 999, sourceId: 'player', sourceTeam: TEAM_PLAYER, ownerIsPlayer: true, stuck: false,
      weaponName: 'Throwing Knife', alive: true, age: 0, beepTimer: 0,
    });
    this.foley.meleeSwing(1);
  }

  private throwBotGrenade(bot: BotActor, target: THREE.Vector3): void {
    if (this.thrown.length > 40) return;
    const from = new THREE.Vector3(bot.eye.x, bot.eye.y, bot.eye.z);
    const dist = Math.hypot(target.x - bot.position.x, target.z - bot.position.z);
    const flight = clamp(dist / 11, 0.9, 2.2);
    const landX = target.x + (Math.random() - 0.5) * 2.2;
    const landZ = target.z + (Math.random() - 0.5) * 2.2;
    const landY = this.nav.heightAt(landX, landZ) + 0.08;
    const vel = new THREE.Vector3((landX - from.x) / flight, (landY - from.y) / flight + 0.5 * 9.81 * flight, (landZ - from.z) / flight);
    const mesh = this.makeGrenadeMesh('frag');
    mesh.position.copy(from);
    this.transient.add(mesh);
    const body = new RigidBodyLight(0.075, 0.3, 0.5);
    body.launch(from, vel);
    body.angVel.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
    this.thrown.push({
      kind: 'frag', body, mesh, fuse: flight + 1.2 + Math.random() * 0.5, sourceId: bot.id, sourceTeam: bot.team,
      ownerIsPlayer: false, stuck: false, weaponName: 'M67 Frag', alive: true, age: 0, beepTimer: 0,
    });
  }

  private removeThrown(index: number): void {
    const g = this.thrown[index];
    if (!g) return;
    this.transient.remove(g.mesh);
    disposeObject(g.mesh);
    this.thrown.splice(index, 1);
  }

  private updateThrown(dt: number): void {
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i]!;
      if (!g.alive) {
        this.removeThrown(i);
        continue;
      }
      g.age += dt;
      if (g.kind === 'knife') {
        this.updateKnife(g, dt, i);
        continue;
      }
      if (!g.stuck) {
        const impact = g.body.step(dt, this.world);
        g.mesh.position.copy(g.body.pos);
        g.mesh.quaternion.copy(g.body.quat);
        if (g.kind === 'semtex' && impact > 2.2) {
          g.stuck = true;
          g.body.vel.set(0, 0, 0);
          g.fuse = Math.min(g.fuse, 1.4);
          this.foley.click();
        } else if (impact > 5 && this.audio.ctx) {
          this.foley.footstep('metal', 0.4, this.worldSound(g.body.pos));
        }
        if (g.body.pos.y < -2) g.fuse = 0;
      }
      if (g.kind === 'semtex') {
        g.beepTimer -= dt;
        if (g.beepTimer <= 0) {
          g.beepTimer = 0.45;
          this.foley.click();
        }
      }
      g.fuse -= dt;
      if (g.fuse <= 0) {
        g.alive = false;
        const pos = g.body.pos.clone();
        this.removeThrown(i);
        this.detonateThrown(g, pos);
        if (this.screen !== 'playing') return;
      }
    }
  }

  private updateKnife(g: ThrownProjectile, dt: number, index: number): void {
    const body = g.body;
    const from = scratchV1.copy(body.pos);
    const stepLen = body.vel.length() * dt;
    if (stepLen < 1e-5) return;
    const dir = scratchV2.copy(body.vel).divideScalar(body.vel.length());
    const dirClone = dir.clone();
    let bestT = stepLen;
    let hitBot: BotActor | null = null;
    let zone: 'head' | 'torso' | 'limb' = 'torso';
    let hitPoint: THREE.Vector3 | null = null;
    for (const t of this.getBallisticTargets()) {
      if (t.team === TEAM_PLAYER || t.id === 'player') continue;
      const hit = intersectTarget(from, dir, t, bestT);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        hitBot = t as BotActor;
        zone = hit.zone;
        hitPoint = hit.point;
      }
    }
    const worldHit = this.world.raycast(from, dir, stepLen);
    if (worldHit && (!hitBot || worldHit.distance < bestT)) {
      hitBot = null;
      bestT = worldHit.distance;
      hitPoint = worldHit.point;
    }
    if (hitBot && hitPoint) {
      const spec = makeShotSpec({
        sourceId: 'player', sourceTeam: TEAM_PLAYER, weaponId: 'knife', weaponName: 'Throwing Knife',
        origin: from.clone(), direction: dirClone, muzzlePosition: from.clone(),
        damage: { head: KNIFE_DAMAGE, chest: KNIFE_DAMAGE, limb: KNIFE_DAMAGE }, range: 60, muzzleVelocity: 34, isBot: false, loudnessMult: 0,
      });
      this.bots.applyShotDamage(hitBot, KNIFE_DAMAGE, zone, 'player', TEAM_PLAYER, dirClone, hitPoint, spec);
      this.particles.spawnBlood(hitPoint, dirClone);
      this.foley.knifeHit(this.worldSound(hitPoint));
      this.removeThrown(index);
      this.spawnPickup('knife', hitPoint);
      return;
    }
    if (worldHit && hitPoint) {
      this.particles.spawnImpact(hitPoint, worldHit.normal, worldHit.material);
      this.decals.addBulletHole(hitPoint, worldHit.normal, worldHit.material);
      this.foley.footstep('metal', 0.5, this.worldSound(hitPoint));
      this.removeThrown(index);
      this.spawnPickup('knife', hitPoint);
      return;
    }
    body.vel.y -= 9.81 * body.gravityScale * dt;
    body.pos.addScaledVector(body.vel, dt);
    g.mesh.position.copy(body.pos);
    g.mesh.lookAt(scratchV1.copy(body.pos).add(body.vel));
    if (g.age > 3.5 || body.pos.y < 0.05) {
      this.removeThrown(index);
      this.spawnPickup('knife', body.pos);
    }
  }

  private detonateThrown(g: ThrownProjectile, pos: THREE.Vector3): void {
    if (g.kind === 'frag' || g.kind === 'semtex') {
      this.explode(pos, GRENADE_RADIUS, GRENADE_DAMAGE, g.sourceId, g.sourceTeam, g.weaponName, false);
    } else if (g.kind === 'flash') {
      this.flashbang(pos, g.sourceTeam);
    } else if (g.kind === 'smoke') {
      this.spawnSmoke(pos);
    }
  }

  explode(
    center: THREE.Vector3,
    radius: number,
    maxDamage: number,
    sourceId: string,
    sourceTeam: number,
    weaponName: string,
    isKillstreak: boolean,
  ): void {
    this.particles.spawnExplosion(center, Math.min(6, Math.max(2, radius * 0.55)));
    const hit = this.world.raycast(scratchV1.set(center.x, center.y + 2.4, center.z), scratchUp.set(0, -1, 0), 6);
    if (hit) this.decals.addScorch(hit.point, hit.normal, Math.min(2.4, Math.max(0.8, radius * 0.26)));
    this.foley.explosion(this.worldSound(center), clamp(1.2 - center.distanceTo(this.engine.camera.position) / 70, 0.25, 1.1));
    if (this.bots) this.bots.applyExplosion(center, radius, maxDamage, sourceId, sourceTeam, weaponName);
    if (this.props) this.props.damageInRadius(center, radius, maxDamage, sourceId);
    if (!this.matchActive || this.screen !== 'playing' || sourceTeam === TEAM_PLAYER) return;
    const p = this.player;
    if (!p.health.alive) return;
    const px = p.position.x;
    const py = p.position.y + 0.95;
    const pz = p.position.z;
    const dist = Math.max(0, Math.hypot(px - center.x, py - center.y, pz - center.z) - 0.25);
    if (dist > radius) return;
    const falloff = Math.max(0.11, 1 - (dist / radius) * 0.89);
    const dir = new THREE.Vector3(px - center.x, 0.4, pz - center.z);
    if (dir.lengthSq() < 1e-4) dir.set(0, 1, 0);
    dir.normalize();
    p.rig.addShake(clamp(1 - dist / radius, 0.15, 1) * 0.9);
    this.hurtPlayer(maxDamage * falloff, sourceId, this.killerNameFor(sourceId), weaponName, dir, new THREE.Vector3(px, py, pz), true, isKillstreak);
  }

  private flashbang(pos: THREE.Vector3, sourceTeam: number): void {
    this.particles.spawnSparks(pos, scratchUp.set(0, 1, 0), 26);
    this.foley.explosion(this.worldSound(pos), 0.32);
    if (!this.matchActive) return;
    this.bots.applyFlash(pos, FLASH_RADIUS, FLASH_DURATION, sourceTeam);
    if (sourceTeam === TEAM_PLAYER || this.screen !== 'playing' || !this.player.health.alive) return;
    const cam = this.engine.camera.position;
    const dx = cam.x - pos.x;
    const dy = cam.y - pos.y;
    const dz = cam.z - pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > FLASH_RADIUS) return;
    const yaw = this.player.yaw;
    const pitch = this.player.pitch;
    const cp = Math.cos(pitch);
    const fx = -Math.sin(yaw) * cp;
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * cp;
    const facing = dist > 0.01 ? (-dx * fx - dy * fy - dz * fz) / dist : 1;
    if (facing < -0.25 && dist > 3.5) return;
    const falloff = 1 - 0.45 * (dist / FLASH_RADIUS);
    const dur = FLASH_DURATION * falloff * (facing > 0.35 ? 1 : 0.62);
    this.blindRemaining = Math.max(this.blindRemaining, dur);
    this.blindStrength = 1;
    this.foley.flashRing();
    this.player.rig.addShake(0.3);
    this.hud.pushNotice('FLASHED', 'warn', 1.4);
  }

  private spawnSmoke(pos: THREE.Vector3): void {
    const geo = new THREE.SphereGeometry(1, 20, 14);
    const mat = new THREE.MeshBasicMaterial({ color: 0xb9c0c8, transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    const gy = Math.max(0, pos.y);
    mesh.position.set(pos.x, gy + 1.2, pos.z);
    mesh.scale.setScalar(1.0);
    mesh.renderOrder = 4;
    this.transient.add(mesh);
    this.smokes.push({ pos: new THREE.Vector3(pos.x, gy, pos.z), until: this.clock + SMOKE_DURATION, mesh, puffTimer: 0, seed: Math.random() * 10 });
  }

  private updateSmokes(dt: number): void {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i]!;
      const remain = s.until - this.clock;
      if (remain <= 0) {
        this.transient.remove(s.mesh);
        disposeObject(s.mesh);
        this.smokes.splice(i, 1);
        continue;
      }
      const age = SMOKE_DURATION - remain;
      const grow = Math.min(1, age / 1.6);
      const fade = Math.min(1, remain / 1.5);
      const sc = 0.9 + (SMOKE_RADIUS - 0.9) * grow;
      s.mesh.scale.set(sc, sc * 0.72, sc);
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.42 * fade * Math.min(1, age / 0.5);
      s.puffTimer -= dt;
      if (s.puffTimer <= 0 && age < SMOKE_DURATION - 1.5) {
        s.puffTimer = 0.22;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * SMOKE_RADIUS * 0.75;
        const pp = scratchV1.set(s.pos.x + Math.cos(a) * r, s.pos.y + 0.5 + Math.random() * 1.8, s.pos.z + Math.sin(a) * r);
        this.particles.spawnSmokePuff(pp, scratchV2.set(Math.cos(a) * 0.6, 0.4, Math.sin(a) * 0.6));
      }
    }
  }

  private onPropShatter(pos: THREE.Vector3, kind: ShatterKind): void {
    if (kind === 'glass') {
      this.particles.spawnGlass(pos);
      this.foley.glassShatter(this.worldSound(pos));
    } else if (kind === 'wood') {
      this.particles.spawnDust(pos, 'wood');
      this.foley.doorBreak(this.worldSound(pos));
    } else {
      this.particles.spawnSparks(pos, scratchUp.set(0, 1, 0), 16);
      this.foley.footstep('metal', 0.7, this.worldSound(pos));
    }
  }

  // ------------------------------------------------------------------ player damage

  private damagePlayerFromShot(
    amount: number,
    zone: 'head' | 'torso' | 'limb',
    sourceId: string,
    sourceTeam: number,
    dir: THREE.Vector3,
    point: THREE.Vector3,
    spec: ShotSpec,
  ): DamageApplyResult {
    if (!this.matchActive || sourceTeam === TEAM_PLAYER) return { killed: false };
    if (this.screen !== 'playing' || !this.player.health.alive) return { killed: false };
    const explosive = spec.weaponId === 'explosive';
    return this.hurtPlayer(amount, sourceId, this.killerNameFor(sourceId), spec.weaponName, dir, point, explosive, false, !explosive && zone === 'head');
  }

  private hurtPlayer(
    amount: number,
    sourceId: string,
    sourceName: string,
    weaponName: string,
    dir: THREE.Vector3,
    point: THREE.Vector3,
    explosive: boolean,
    isKillstreak: boolean,
    headshot = false,
  ): DamageApplyResult {
    if (!this.matchActive || !this.player || !this.player.health.alive) return { killed: false };
    if (this.mode && this.mode.ended) return { killed: false };
    let dmg = amount;
    if (explosive && !isKillstreak) dmg *= 1 - this.perks.explosiveResist;
    const res = this.player.health.damage(dmg);
    if (res.actual + res.armorAbsorbed <= 0.01 && !res.killed) return { killed: false, armorHit: res.armorHit };

    const yaw = this.player.yaw;
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const dotR = dir.x * rx + dir.z * rz;
    const dotF = dir.x * fx + dir.z * fz;
    const angle = Math.atan2(-dotR, -dotF);
    this.hitmarker.damageFrom(angle, explosive);
    this.bloodX = -dotR;
    this.bloodY = -dotF;
    const total = res.actual + res.armorAbsorbed;
    this.hitFlash = Math.min(1, this.hitFlash + 0.22 + total / 60);
    this.suppression = Math.min(0.85, this.suppression + (explosive ? 0.4 : 0.22));
    this.player.rig.addShake(explosive ? 0.55 : 0.14 + Math.min(0.4, dmg * 0.004));
    void point;
    if (res.killed) {
      this.onPlayerDeath(sourceId, sourceName, weaponName, headshot);
      return { killed: true, armorHit: res.armorHit };
    }
    return { killed: false, armorHit: res.armorHit };
  }

  private onPlayerDeath(killerId: string, killerName: string, weaponName: string, headshot: boolean): void {
    if (!this.matchActive || !this.mode) return;
    this.deaths++;
    this.streak = 0;
    this.killstreaks.onPlayerDeath();
    this.cooking = null;
    if (this.missile.active) this.restoreCameraFromMissile();
    this.lastKilledBy = { killerId, killerName };
    this.weapons.setHidden(true);
    this.hitmarker.clear();
    this.hud.pushKillFeed(killerName, 'YOU', weaponName, headshot, true, true);
    this.hud.pushNotice(`KILLED BY ${killerName.toUpperCase()}`, 'bad', 2.4);
    let kTeam: number;
    if (killerId === 'player' || killerId === 'sentry' || killerId === 'chopper') kTeam = TEAM_PLAYER;
    else if (killerId.startsWith('barrel')) kTeam = 3;
    else {
      const kb = this.bots.getBot(killerId);
      kTeam = kb ? kb.team : killerId.startsWith('zombie') ? TEAM_ZOMBIE : TEAM_ENEMY;
    }
    const info: ModeKillInfo = {
      killerId, killerName, killerTeam: kTeam, victimId: 'player', victimName: 'YOU', victimTeam: TEAM_PLAYER, headshot, weaponName,
    };
    const mode = this.mode;
    mode.onKill(info);
    if (!mode.ended) mode.onPlayerDeath();
    if (this.mode && this.mode.ended) this.beginEndSequence();
  }

  // ------------------------------------------------------------------ field upgrade & killstreaks

  private handleFieldUpgrade(input: InputManager): void {
    if (!input.consumePressed('fieldUpgrade')) return;
    if (!this.fieldUpgrades.isReady) {
      this.foley.deny();
      this.hud.pushNotice('FIELD UPGRADE CHARGING', 'warn', 1.2);
      return;
    }
    const id = this.fieldUpgrades.use();
    if (!id) return;
    const p = this.player.position;
    const f = this.forwardXZ();
    if (id === 'dead_silence') {
      this.hud.pushNotice('DEAD SILENCE ACTIVE', 'good', 2.0);
      this.foley.click();
    } else if (id === 'trophy_system') {
      const gx = p.x + f.x * 1.2;
      const gz = p.z + f.z * 1.2;
      const gy = this.nav.heightAt(gx, gz);
      this.spawnTrophy(new THREE.Vector3(gx, gy, gz));
      this.hud.pushNotice('TROPHY SYSTEM DEPLOYED', 'good', 2.0);
      this.foley.buy();
    } else if (id === 'munitions_box') {
      const gx = p.x + f.x * 1.3;
      const gz = p.z + f.z * 1.3;
      const gy = this.nav.heightAt(gx, gz);
      this.spawnCrate(new THREE.Vector3(gx, gy, gz));
      this.hud.pushNotice('MUNITIONS BOX DEPLOYED', 'good', 2.0);
      this.foley.buy();
    } else if (id === 'tactical_insertion') {
      if (this.insertion) {
        this.transient.remove(this.insertion.group);
        disposeObject(this.insertion.group);
      }
      const gy = this.nav.heightAt(p.x, p.z);
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: 0x2b3238, metalness: 0.6, roughness: 0.4 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 10), mat);
      base.position.y = 0.04;
      group.add(base);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.52, 6), new THREE.MeshBasicMaterial({ color: 0x5fd8c8, toneMapped: false }));
      rod.position.y = 0.3;
      group.add(rod);
      group.position.set(p.x, gy, p.z);
      this.transient.add(group);
      this.insertion = { group, pos: new THREE.Vector3(p.x, gy, p.z), yaw: this.player.yaw };
      this.hud.pushNotice('TACTICAL INSERTION SET', 'good', 2.0);
      this.foley.click();
    }
  }

  private spawnTrophy(pos: THREE.Vector3): void {
    const g = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x2d3339, metalness: 0.7, roughness: 0.4 });
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.72, 6), metal);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2);
      leg.rotation.z = Math.cos(a) * 0.38;
      leg.rotation.x = -Math.sin(a) * 0.38;
      g.add(leg);
    }
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.16, 10), metal);
    core.position.y = 0.68;
    g.add(core);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0x5fd8ff, toneMapped: false }));
    glow.position.y = 0.82;
    g.add(glow);
    g.position.copy(pos);
    this.transient.add(g);
    this.trophies.push({ group: g, pos: pos.clone(), charges: 3, until: this.clock + 45, pulse: 0 });
  }

  private spawnCrate(pos: THREE.Vector3): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.42, 0.48), new THREE.MeshStandardMaterial({ color: 0x3b4a34, roughness: 0.7, metalness: 0.2 }));
    body.position.y = 0.21;
    g.add(body);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.06, 0.5), new THREE.MeshBasicMaterial({ color: 0x5fd8ff, toneMapped: false }));
    strip.position.y = 0.36;
    g.add(strip);
    g.position.copy(pos);
    this.transient.add(g);
    this.crates.push({ group: g, pos: pos.clone(), until: this.clock + 45, nextRefill: 0 });
  }

  private handleStreaks(input: InputManager): void {
    for (let i = 0; i < STREAK_ORDER.length; i++) {
      if (!input.consumePressed(`streak${i + 1}` as Action)) continue;
      const id = STREAK_ORDER[i]!;
      if (!this.killstreaks.canUse(id) || (id === 'missile' && (this.missile.active || !this.player.health.alive))) {
        this.foley.deny();
        continue;
      }
      if (!this.killstreaks.use(id)) {
        this.foley.deny();
        continue;
      }
      this.activateStreak(id);
    }
  }

  private activateStreak(id: StreakId): void {
    if (id === 'uav') {
      this.hud.pushNotice('UAV RECON ONLINE — ENEMIES REVEALED', 'good', 3.0);
      this.foley.uavBeep();
    } else if (id === 'missile') {
      this.startMissile();
    } else if (id === 'sentry') {
      this.deploySentry();
    } else if (id === 'chopper') {
      this.deployChopper();
    }
  }

  private handleZombieInteract(input: InputManager): void {
    if (this.modeId !== 'zombies' || !this.zombieMode) return;
    if (!input.consumePressed('use')) return;
    const res = this.zombieMode.tryInteract(this.player.position);
    if (!res) return;
    if (res.startsWith('buy:')) {
      this.foley.buy();
    } else if (res.startsWith('box:')) {
      this.foley.mysteryBox();
      this.hud.pushBanner(res.slice(4).toUpperCase(), 'good', 2.0);
    } else if (res.startsWith('pack:')) {
      this.foley.packAPunch();
    } else {
      this.foley.deny();
      this.hud.pushNotice(res, 'warn', 1.8);
    }
  }

  // ------------------------------------------------------------------ cruise missile

  private startMissile(): void {
    const p = this.player.position;
    const sx = p.x;
    const sz = clamp(p.z, -24, 24) + 30;
    const yaw = Math.atan2(-(0 - sx), -(4 - sz));
    this.weapons.setHidden(true);
    this.cooking = null;
    this.hitmarker.clear();
    this.missile = {
      active: true, pos: new THREE.Vector3(sx, 46, sz), yaw, pitch: -0.72, speed: 27, time: 0, smokeTimer: 0, boost: false,
    };
    this.engine.camera.fov = 80;
    this.engine.camera.updateProjectionMatrix();
    this.hud.pushNotice('CRUISE MISSILE INBOUND — MOUSE TO STEER · LMB TO BOOST', 'good', 3.6);
    this.foley.streakAlarm();
  }

  private restoreCameraFromMissile(): void {
    this.missile.active = false;
    const cam = this.engine.camera;
    cam.fov = this.settings.fov;
    cam.updateProjectionMatrix();
    if (this.weapons) this.weapons.setHidden(false);
  }

  private updateMissile(dt: number, input: InputManager): void {
    const m = this.missile;
    if (!m.active) return;
    const { dx, dy } = input.consumeMouseDelta();
    m.yaw -= dx * 0.0016;
    m.pitch = clamp(m.pitch - dy * 0.0016, -1.35, 0.25);
    m.boost = input.isDown('fire');
    m.speed = m.boost ? 46 : 27;
    m.time += dt;
    const cp = Math.cos(m.pitch);
    const dir = scratchV1.set(-Math.sin(m.yaw) * cp, Math.sin(m.pitch), -Math.cos(m.yaw) * cp);
    m.pos.addScaledVector(dir, m.speed * dt);

    const cam = this.engine.camera;
    cam.position.copy(m.pos).addScaledVector(dir, -3.2);
    cam.lookAt(scratchV2.copy(m.pos).addScaledVector(dir, 12));
    const targetFov = m.boost ? 94 : 80;
    if (Math.abs(cam.fov - targetFov) > 0.05) {
      cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 6);
      cam.updateProjectionMatrix();
    }

    m.smokeTimer -= dt;
    if (m.smokeTimer <= 0) {
      m.smokeTimer = 0.035;
      this.particles.spawnSmokePuff(m.pos, scratchV2.set(0, 0.2, 0));
      this.particles.spawnMuzzleFlash(m.pos, dir, true);
    }

    let hit = false;
    if (this.world.raycast(m.pos, dir, m.speed * dt + 1.4)) hit = true;
    if (m.pos.y <= 0.35) hit = true;
    if (!hit) {
      for (const b of this.bots.bots) {
        if (!b.alive || b.team === TEAM_PLAYER) continue;
        if (Math.hypot(b.position.x - m.pos.x, b.position.z - m.pos.z) < 2.6 && m.pos.y - b.position.y < 3.4) {
          hit = true;
          break;
        }
      }
    }
    if (hit || m.time > 16) {
      const at = m.pos.clone();
      at.y = Math.max(0.25, at.y);
      this.restoreCameraFromMissile();
      this.explode(at, 14, 260, 'player', TEAM_PLAYER, 'Cruise Missile', true);
    }
  }

  // ------------------------------------------------------------------ sentry turret

  private buildSentryModel(): THREE.Group {
    const g = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2f35, metalness: 0.75, roughness: 0.38 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14171b, metalness: 0.5, roughness: 0.5 });
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.86, 6), dark);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.28, 0.38, Math.sin(a) * 0.28);
      leg.rotation.z = Math.cos(a) * 0.42;
      leg.rotation.x = -Math.sin(a) * 0.42;
      g.add(leg);
    }
    const head = new THREE.Group();
    head.position.y = 0.95;
    g.add(head);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.42), metal);
    head.add(body);
    for (const side of [-1, 1]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.55, 8), dark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 0.1, 0.02, -0.42);
      barrel.name = side < 0 ? 'barrelL' : 'barrelR';
      head.add(barrel);
    }
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.04), new THREE.MeshBasicMaterial({ color: 0xff3b30, toneMapped: false }));
    lens.position.set(0, 0.13, -0.2);
    head.add(lens);
    return g;
  }

  private deploySentry(): void {
    const yaw = this.player.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const x = clamp(this.player.position.x + fx * 1.7, -44, 44);
    const z = clamp(this.player.position.z + fz * 1.7, -31, 31);
    const y = this.nav.heightAt(x, z);
    const group = this.buildSentryModel();
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.transient.add(group);
    const barrelL = group.getObjectByName('barrelL') ?? group;
    const barrelR = group.getObjectByName('barrelR') ?? group;
    this.sentries.push({
      group, pos: new THREE.Vector3(x, y, z), yaw, until: this.clock + STREAK_BY_ID.sentry.duration, cooldown: 0.5,
      burstLeft: 0, burstPause: 0, target: null, retarget: 0, barrelL, barrelR, alive: true,
    });
    this.hud.pushNotice('SENTRY TURRET DEPLOYED', 'good', 2.2);
    this.foley.streakAlarm();
  }

  private findStreakTarget(from: THREE.Vector3, maxRange: number): BotActor | null {
    let best: BotActor | null = null;
    let bestD = maxRange;
    const dir = scratchV2;
    for (const b of this.bots.bots) {
      if (!b.alive || b.team === TEAM_PLAYER) continue;
      const dx = b.position.x - from.x;
      const dy = b.position.y + b.height * 0.6 - from.y;
      const dz = b.position.z - from.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > bestD || d < 0.5) continue;
      dir.set(dx / d, dy / d, dz / d);
      const blocked = this.world.raycast(from, dir, d - 0.7);
      if (blocked) continue;
      bestD = d;
      best = b;
    }
    return best;
  }

  private streakFire(
    sourceId: string,
    weaponName: string,
    from: THREE.Vector3,
    target: BotActor,
    damage: { head: number; chest: number; limb: number },
    range: number,
    category: GunCategory,
  ): void {
    const origin = from.clone();
    const aim = scratchV1.set(
      target.position.x + (Math.random() - 0.5) * 0.6,
      target.position.y + target.height * (target.crouching ? 0.56 : 0.62) + (Math.random() - 0.5) * 0.4,
      target.position.z + (Math.random() - 0.5) * 0.6,
    );
    const dir = new THREE.Vector3().subVectors(aim, origin);
    if (dir.lengthSq() < 1e-5) return;
    dir.normalize();
    const spec = makeShotSpec({
      sourceId, sourceTeam: TEAM_PLAYER, weaponId: sourceId, weaponName, origin, direction: dir, muzzlePosition: origin.clone(),
      damage: { ...damage }, range, muzzleVelocity: 900, isBot: true, loudnessMult: 1,
    });
    this.ballistics.firePellet(spec, dir, this.world, this.getBallisticTargets(), this.ballisticCallbacks);
    this.noises.push({ pos: origin.clone(), radius: 30, team: TEAM_PLAYER, time: this.bots.now, kind: 'gunfire' });
    this.particles.spawnMuzzleFlash(origin, dir, true);
    this.playSpatialGunshot(origin, category, true, 0.55);
  }

  private updateSentries(dt: number): void {
    for (let i = this.sentries.length - 1; i >= 0; i--) {
      const s = this.sentries[i]!;
      if (!s.alive || this.clock >= s.until) {
        this.transient.remove(s.group);
        disposeObject(s.group);
        this.sentries.splice(i, 1);
        continue;
      }
      s.retarget -= dt;
      if (s.retarget <= 0 || !s.target || !s.target.alive) {
        s.retarget = 0.35;
        s.target = this.findStreakTarget(scratchV1.set(s.pos.x, s.pos.y + 0.98, s.pos.z), 34);
      }
      if (s.target) {
        const want = Math.atan2(-(s.target.position.x - s.pos.x), -(s.target.position.z - s.pos.z));
        let d = want - s.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        s.yaw += clamp(d, -dt * 4.5, dt * 4.5);
      } else {
        s.yaw += dt * 0.55;
      }
      s.group.rotation.y = s.yaw;
      if (s.cooldown > 0) s.cooldown -= dt;
      if (s.target && s.cooldown <= 0 && s.burstLeft <= 0) {
        s.burstLeft = 4;
        s.burstPause = 0;
      }
      if (s.burstLeft > 0) {
        s.burstPause -= dt;
        if (s.burstPause <= 0) {
          s.burstPause = 0.085;
          s.burstLeft--;
          if (!s.target || !s.target.alive) {
            s.burstLeft = 0;
            s.cooldown = 0.55;
          } else {
            s.barrelL.rotation.z = 0.04;
            s.barrelR.rotation.z = -0.04;
            this.streakFire('sentry', 'Sentry Turret', scratchV2.set(s.pos.x + Math.sin(s.yaw) * -0.35, s.pos.y + 0.97, s.pos.z + Math.cos(s.yaw) * -0.35), s.target, { head: 30, chest: 22, limb: 16 }, 36, 'smg');
            if (s.burstLeft <= 0) {
              s.cooldown = 0.62;
              s.burstPause = 0;
            }
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ attack chopper

  private buildChopperModel(): { group: THREE.Group; rotor: THREE.Object3D } {
    const g = new THREE.Group();
    const hull = new THREE.MeshStandardMaterial({ color: 0x232a2e, metalness: 0.65, roughness: 0.42 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x101316, metalness: 0.5, roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 4.2), hull);
    g.add(body);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.3), hull);
    nose.position.set(0, -0.2, -2.5);
    g.add(nose);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 4.4), hull);
    boom.position.set(0, 0.25, 4.1);
    g.add(boom);
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.8), hull);
    tailFin.position.set(0, 0.8, 6.2);
    g.add(tailFin);
    const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.16), dark);
    tailRotor.position.set(0.16, 0.8, 6.1);
    tailRotor.name = 'tailRotor';
    g.add(tailRotor);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.5, 8), dark);
    mast.position.y = 0.86;
    g.add(mast);
    const rotor = new THREE.Group();
    rotor.position.y = 1.12;
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 5.6), dark);
      blade.rotation.y = (i / 4) * Math.PI * 2 + 0.35;
      blade.position.y = 0.02 * i;
      rotor.add(blade);
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(4.2, 28), new THREE.MeshBasicMaterial({ color: 0x9fb2bd, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    rotor.add(disc);
    g.add(rotor);
    for (const side of [-1, 1]) {
      const stub = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.6), hull);
      stub.position.set(side * 1.05, -0.1, -0.2);
      g.add(stub);
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.2, 8), dark);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 1.5, -0.22, -0.4);
      g.add(pod);
      const skid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.0), dark);
      skid.position.set(side * 0.85, -0.95, 0);
      g.add(skid);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.55, 0.07), dark);
      strut.position.set(side * 0.72, -0.68, 0.8);
      g.add(strut);
    }
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff4033, toneMapped: false }));
    light.position.set(0, -0.45, -3.1);
    g.add(light);
    return { group: g, rotor };
  }

  private deployChopper(): void {
    const { group, rotor } = this.buildChopperModel();
    this.transient.add(group);
    const pos = new THREE.Vector3(27, 24, 4);
    group.position.copy(pos);
    this.choppers.push({
      group, rotor, angle: Math.random() * Math.PI * 2, pos, until: this.clock + STREAK_BY_ID.chopper.duration, cooldown: 0.8,
      burstLeft: 0, burstPause: 0, target: null, retarget: 0, muzzleTimer: 0, alive: true,
    });
    this.hud.pushNotice('ATTACK CHOPPER ON STATION', 'good', 2.4);
    this.foley.streakAlarm();
  }

  private updateChoppers(dt: number): void {
    for (let i = this.choppers.length - 1; i >= 0; i--) {
      const c = this.choppers[i]!;
      if (!c.alive || this.clock >= c.until) {
        this.transient.remove(c.group);
        disposeObject(c.group);
        this.choppers.splice(i, 1);
        continue;
      }
      c.angle += dt * 0.5;
      c.pos.set(Math.cos(c.angle) * 27, 24 + Math.sin(c.angle * 2.1) * 1.2, 4 + Math.sin(c.angle) * 27);
      c.group.position.copy(c.pos);
      c.group.rotation.y = -c.angle - Math.PI / 2;
      c.rotor.rotation.y += dt * 46;
      const tail = c.group.getObjectByName('tailRotor');
      if (tail) tail.rotation.x += dt * 38;
      c.retarget -= dt;
      if (c.retarget <= 0 || !c.target || !c.target.alive) {
        c.retarget = 0.5;
        c.target = this.findStreakTarget(c.pos, 62);
      }
      if (c.cooldown > 0) c.cooldown -= dt;
      if (c.target && c.cooldown <= 0 && c.burstLeft <= 0) {
        c.burstLeft = 5;
        c.burstPause = 0;
      }
      if (c.burstLeft > 0) {
        c.burstPause -= dt;
        if (c.burstPause <= 0) {
          c.burstPause = 0.08;
          c.burstLeft--;
          if (!c.target || !c.target.alive) {
            c.burstLeft = 0;
            c.cooldown = 0.8;
          } else {
            this.streakFire('chopper', 'Attack Chopper', scratchV2.set(c.pos.x, c.pos.y - 0.4, c.pos.z + 1.2), c.target, { head: 30, chest: 19, limb: 15 }, 70, 'rifle');
            if (c.burstLeft <= 0) {
              c.cooldown = 0.9;
              c.burstPause = 0;
            }
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ deployables, pickups, trackers

  private updateDeployables(dt: number): void {
    for (let i = this.trophies.length - 1; i >= 0; i--) {
      const t = this.trophies[i]!;
      t.pulse += dt;
      if (this.clock >= t.until || t.charges <= 0) {
        this.transient.remove(t.group);
        disposeObject(t.group);
        this.trophies.splice(i, 1);
        continue;
      }
      t.group.rotation.y += dt * 0.9;
      for (let j = this.thrown.length - 1; j >= 0; j--) {
        const g = this.thrown[j]!;
        if (g.kind === 'knife' || g.sourceTeam === TEAM_PLAYER) continue;
        if (g.body.pos.distanceTo(t.pos) > 6) continue;
        this.particles.spawnSparks(g.body.pos, scratchUp.set(0, 1, 0), 14);
        this.foley.click();
        t.charges--;
        this.hud.pushNotice('TROPHY SYSTEM INTERCEPT', 'good', 1.6);
        this.removeThrown(j);
        break;
      }
    }

    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i]!;
      if (this.clock >= c.until) {
        this.transient.remove(c.group);
        disposeObject(c.group);
        this.crates.splice(i, 1);
        continue;
      }
      if (
        this.clock >= c.nextRefill && this.player.health.alive &&
        Math.hypot(this.player.position.x - c.pos.x, this.player.position.z - c.pos.z) < 2.4 &&
        Math.abs(this.player.position.y - c.pos.y) < 2.0
      ) {
        c.nextRefill = this.clock + 3.0;
        this.weapons.refillAll();
        this.lethalCount = EQUIPMENT[this.lethalId].maxCarry;
        this.tacticalCount = EQUIPMENT[this.tacticalId].maxCarry;
        this.foley.buy();
        this.hud.pushNotice('MUNITIONS RESUPPLIED', 'good', 1.6);
      }
    }

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i]!;
      pk.group.rotation.y += dt * 2.2;
      pk.group.position.y = pk.pos.y + Math.sin(this.clock * 3 + i) * 0.05;
      if (this.clock >= pk.until) {
        this.transient.remove(pk.group);
        disposeObject(pk.group);
        this.pickups.splice(i, 1);
        continue;
      }
      if (!this.player.health.alive) continue;
      const dx = this.player.position.x - pk.pos.x;
      const dz = this.player.position.z - pk.pos.z;
      if (dx * dx + dz * dz > 1.6 * 1.6) continue;
      if (pk.kind === 'ammo') {
        this.weapons.addAmmo(1);
        if (this.lethalId === 'knife' && this.lethalCount < EQUIPMENT.knife.maxCarry) this.lethalCount++;
        this.foley.click();
        this.hud.pushNotice('AMMO +1 MAG', 'good', 1.2);
        this.transient.remove(pk.group);
        disposeObject(pk.group);
        this.pickups.splice(i, 1);
      } else if (this.lethalId === 'knife' && this.lethalCount < EQUIPMENT.knife.maxCarry) {
        this.lethalCount++;
        this.foley.click();
        this.hud.pushNotice('THROWING KNIFE RECOVERED', 'good', 1.4);
        this.transient.remove(pk.group);
        disposeObject(pk.group);
        this.pickups.splice(i, 1);
      }
    }

    for (let i = this.trackers.length - 1; i >= 0; i--) {
      const m = this.trackers[i]!;
      const remain = m.until - this.clock;
      if (remain <= 0) {
        this.transient.remove(m.mesh);
        m.geo.dispose();
        m.mat.dispose();
        this.trackers.splice(i, 1);
        continue;
      }
      m.mat.opacity = Math.min(1, remain / 1.2) * 0.85;
    }
  }

  // ------------------------------------------------------------------ HUD & objectives

  private syncZoneVisuals(markers: ZoneMarker[]): void {
    const key = markers.map((m) => `${m.label}:${m.radius}:${m.style}`).join('|');
    if (key !== this.zoneVisualKey) {
      for (const zv of this.zoneVisuals) {
        this.engine.scene.remove(zv.group);
        disposeObject(zv.group);
      }
      this.zoneVisuals = markers.map((m) => new ZoneVisual(this.engine.scene, m.pos, m.radius, m.label, m.style));
      this.zoneVisualKey = key;
    }
    for (let i = 0; i < markers.length && i < this.zoneVisuals.length; i++) {
      const m = markers[i]!;
      const zv = this.zoneVisuals[i]!;
      zv.setState(m.owner, m.contested, true);
      zv.update(this.clock);
    }
  }

  private computeHighAlert(alive: boolean): boolean {
    if (!alive || !this.perks.highAlert || !this.bots) return false;
    for (const b of this.bots.bots) {
      if (!b.alive || b.team === TEAM_PLAYER || b.isZombie) continue;
      const t = b.perception.target;
      if (t && t.isPlayer && b.perception.visible) return true;
    }
    return false;
  }

  private buildRadar(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    if (!this.bots) return blips;
    const uav = this.killstreaks.uavActive;
    const px = this.player.position.x;
    const pz = this.player.position.z;
    for (const b of this.bots.bots) {
      if (!b.alive) continue;
      if (b.isZombie || b.team === TEAM_ZOMBIE) {
        if (Math.hypot(b.position.x - px, b.position.z - pz) <= 26) blips.push({ x: b.position.x, z: b.position.z, kind: 'zombie' });
        continue;
      }
      if (b.team === TEAM_PLAYER) {
        blips.push({ x: b.position.x, z: b.position.z, kind: 'ally', yaw: b.yaw });
        continue;
      }
      if (uav || (this.revealedUntil.get(b.id) ?? 0) > this.clock) {
        blips.push({ x: b.position.x, z: b.position.z, kind: 'uav', yaw: b.yaw });
      }
    }
    return blips;
  }

  private buildScoreRows(): ScoreRow[] {
    if (!this.mode) return [];
    if (this.mode instanceof FreeForAll) {
      return this.mode.getScoreEntries().map((e) => ({
        name: e.name, teamLabel: 'SOLO', team: e.isPlayer ? 0 : 3, value: String(e.score),
        sub: `${e.score} KILLS`, highlight: e.isPlayer,
      }));
    }
    if (this.modeId === 'zombies') {
      const snap = this.mode.getSnapshot();
      return [{
        name: 'YOU', teamLabel: 'SURVIVOR', team: 0, value: String(snap.points ?? 0),
        sub: `ROUND ${snap.round ?? 1} · ${this.kills} KILLS`, highlight: true,
      }];
    }
    const rows: ScoreRow[] = [];
    for (const r of this.roster.values()) {
      if (r.isZombie) continue;
      const label = r.team === TEAM_PLAYER ? 'COALITION' : 'TASKFORCE';
      if (r.id === 'player') {
        rows.push({ name: 'YOU', teamLabel: label, team: r.team, value: String(this.kills), sub: `${this.kills} KILLS · ${this.deaths} DEATHS`, highlight: true });
      } else {
        const k = this.botKills.get(r.id) ?? 0;
        const d = this.botDeaths.get(r.id) ?? 0;
        rows.push({ name: r.name, teamLabel: label, team: r.team, value: String(k), sub: `${k} KILLS · ${d} DEATHS`, highlight: false });
      }
    }
    rows.sort((a, b) => a.team - b.team || Number(b.value) - Number(a.value));
    return rows;
  }

  private updateHud(dt: number, alive: boolean, missileActive: boolean): void {
    const mode = this.mode;
    if (!mode || !this.matchActive) return;
    const p = this.player;
    const snap = mode.getSnapshot();
    let prompt = '';
    let respawnText = '';
    if (missileActive) {
      prompt = 'LMB BOOST · MOUSE STEER · IMPACT TO DETONATE';
    } else if (!alive) {
      respawnText = this.modeId === 'zombies' ? '' : 'K.I.A. // REDEPLOYING';
    } else if (this.modeId === 'zombies' && this.zombieMode) {
      const it = this.zombieMode.getNearestInteractable(p.position);
      if (it) prompt = it.prompt;
    }
    if (this.cooking) prompt = 'FRAG COOKING — RELEASE TO THROW';
    const showScore = this.input.isDown('scoreboard');
    if (showScore) this.hud.setScoreboard(true, this.buildScoreRows());
    else if (this.hud.isScoreboardOpen) this.hud.setScoreboard(false, []);
    const frame: HudFrame = {
      mode: snap,
      weapon: this.weapons.getHudState(),
      yaw: p.yaw,
      hp: Math.ceil(p.health.hp),
      maxHp: Math.round(p.health.maxHp),
      armor: Math.ceil(p.health.armor),
      maxArmor: p.health.maxArmor,
      lethalName: SHORT_EQUIP[this.lethalId],
      lethalCount: this.lethalCount,
      tacticalName: SHORT_EQUIP[this.tacticalId],
      tacticalCount: this.tacticalCount,
      fieldUpgrade: {
        name: this.fieldUpgrades.def.name, progress: this.fieldUpgrades.charge, ready: this.fieldUpgrades.isReady,
        active: this.fieldUpgrades.deadSilenceActive, activeSeconds: this.fieldUpgrades.deadSilenceRemaining,
      },
      streaks: STREAKS.map((s) => ({
        name: s.name, key: s.keyLabel, count: this.killstreaks.earned[s.id], active: s.id === 'uav' && this.killstreaks.uavActive,
      })),
      radar: this.buildRadar(),
      uavActive: this.killstreaks.uavActive,
      uavSweep: this.killstreaks.uavActive ? clamp(1 - this.killstreaks.uavSweepTimer / 2, 0, 1) : 0,
      prompt,
      respawnText,
      showFps: this.settings.showFps,
      fps: Math.round(this.fps),
      zombiePoints: snap.points,
      roundMessage: snap.roundMessage,
    };
    this.hud.setPlayerPosition(p.position.x, p.position.z);
    this.hud.update(frame, dt);
  }

  // ------------------------------------------------------------------ killcam recording & results

  private recordFrame(): void {
    if (this.clock < this.nextRecordAt) return;
    this.nextRecordAt = this.clock + RECORD_INTERVAL;
    const p = this.player;
    const actors: RecordActor[] = [];
    for (const b of this.bots.bots) {
      if (!b.alive) continue;
      actors.push({ id: b.id, x: b.position.x, y: b.position.y, z: b.position.z, yaw: b.yaw, scale: b.visualScaleY });
    }
    this.frames.push({
      t: this.clock, px: p.position.x, py: p.position.y, pz: p.position.z, eye: p.eyeHeight, yaw: p.yaw, pitch: p.pitch, actors,
    });
    while (this.frames.length > 0 && this.frames[0]!.t < this.clock - RECORD_WINDOW) this.frames.shift();
  }

  private beginEndSequence(): void {
    if (this.endSequenceStarted) return;
    this.endSequenceStarted = true;
    this.cancelCooking();
    if (this.missile.active) this.restoreCameraFromMissile();
    this.input.clearState();
    this.input.releasePointerLock();
    this.hud.setScoreboard(false, []);
    this.weapons.setHidden(true);
    this.hitmarker.setVisible(false);
    const lk = this.lastKilledBy;
    const canKillcam = this.modeId !== 'zombies' && lk !== null && !this.player.health.alive &&
      (lk.killerId === 'player' || lk.killerId.startsWith('bot-')) && this.frames.length > 6 &&
      this.mode !== null && !this.mode.won;
    if (canKillcam && lk) {
      const first = this.frames[0]!.t;
      const span = this.clock - first;
      const len = Math.min(1.8, Math.max(0.5, span));
      const startT = this.clock - len;
      this.killcam = { active: true, killerId: lk.killerId, startT, endT: this.clock + 0.02, t: startT };
      this.screen = 'ended';
      this.hud.setKillcam(true);
      this.engine.camera.fov = 62;
      this.engine.camera.updateProjectionMatrix();
    } else {
      this.screen = 'ended';
      this.finishResults();
    }
  }

  private finishResults(): void {
    this.killcam.active = false;
    this.hud.setKillcam(false);
    this.screen = 'ended';
    const mode = this.mode;
    if (!mode) return;
    const reward = this.progression.registerMatch(this.modeId, mode.won, this.kills, this.deaths, this.bestStreak);
    const snap = mode.getSnapshot();
    const score = `${snap.scoreLeft.label} ${snap.scoreLeft.value} — ${snap.scoreRight.value} ${snap.scoreRight.label}`;
    this.hud.setVisible(false);
    this.hitmarker.setVisible(false);
    this.hud.setScoreboard(false, []);
    this.menu.showResults({
      modeTitle: mode.title, title: mode.endMessage, subtitle: mode.endSubMessage, won: mode.won,
      kills: this.kills, deaths: this.deaths, score, xpGained: reward.xpGained,
      levelBefore: reward.levelBefore, levelAfter: reward.levelAfter, newCamos: [...this.newCamos], bestStreak: this.bestStreak,
    });
  }

  private sampleFrame(t: number): { a: RecordFrame; b: RecordFrame } | null {
    if (this.frames.length === 0) return null;
    const first = this.frames[0]!;
    if (t <= first.t) return { a: first, b: first };
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const f = this.frames[i]!;
      if (f.t <= t) return { a: f, b: this.frames[Math.min(this.frames.length - 1, i + 1)]! };
    }
    const last = this.frames[this.frames.length - 1]!;
    return { a: last, b: last };
  }

  private updateKillcam(dt: number): void {
    const kc = this.killcam;
    if (!kc.active) return;
    kc.t += dt * 0.5;
    if (kc.t >= kc.endT) {
      this.finishResults();
      return;
    }
    const sa = this.sampleFrame(kc.t);
    if (!sa) {
      this.finishResults();
      return;
    }
    const sb = this.sampleFrame(kc.t + RECORD_INTERVAL);
    const a = sa.a;
    const b = sb ? sb.a : sa.a;
    const u = clamp((kc.t - a.t) / RECORD_INTERVAL, 0, 1);
    for (const bot of this.bots.bots) {
      if (!bot.alive || !bot.model) continue;
      const fa = a.actors.find((x) => x.id === bot.id);
      if (!fa) continue;
      const fb = b.actors.find((x) => x.id === bot.id) ?? fa;
      bot.model.group.position.set(lerp(fa.x, fb.x, u), lerp(fa.y, fb.y, u), lerp(fa.z, fb.z, u));
      bot.model.group.rotation.y = lerpAngle(fa.yaw, fb.yaw, u);
    }
    const vx = lerp(a.px, b.px, u);
    const vy = lerp(a.py, b.py, u);
    const vz = lerp(a.pz, b.pz, u);
    const victim = scratchV1.set(vx, vy + 1.15, vz);
    const cam = this.engine.camera;
    const killerActor = a.actors.find((x) => x.id === kc.killerId);
    if (kc.killerId === 'player') {
      const ry = lerpAngle(a.yaw, b.yaw, u);
      const rp = lerp(a.pitch, b.pitch, u);
      const eye = lerp(a.eye, b.eye, u);
      cam.position.set(vx, vy + eye, vz);
      cam.rotation.set(rp, ry, 0);
    } else if (killerActor) {
      const kb = b.actors.find((x) => x.id === kc.killerId) ?? killerActor;
      const kx = lerp(killerActor.x, kb.x, u);
      const ky = lerp(killerActor.y, kb.y, u);
      const kz = lerp(killerActor.z, kb.z, u);
      const kyaw = lerpAngle(killerActor.yaw, kb.yaw, u);
      const bx = Math.sin(kyaw);
      const bz = Math.cos(kyaw);
      const rx = Math.cos(kyaw);
      const rz = -Math.sin(kyaw);
      cam.position.set(kx + bx * 2.7 + rx * 0.6, ky + 1.9, kz + bz * 2.7 + rz * 0.6);
      cam.lookAt(victim);
    } else {
      const ang = kc.t * 0.9 + 0.6;
      cam.position.set(vx + Math.sin(ang) * 4.6, vy + 2.7, vz + Math.cos(ang) * 4.6);
      cam.lookAt(victim);
    }
    this.particles.update(dt);
    this.decals.update(dt);
    this.updateTracers(dt);
    this.lighting.update(dt, this.clock);
    this.audio.updateListener(cam);
  }
}
