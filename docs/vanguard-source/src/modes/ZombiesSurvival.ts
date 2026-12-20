import * as THREE from 'three';
import type { GameModeId, ModeHost, ModeSnapshot } from '../core/GameTypes';
import { GameModeBase, type ModeKillInfo, type ZoneMarker } from './GameModeBase';
import { ZombieDirector } from '../ai/ZombieDirector';
import type { PerkMachineKind, ZombieAreaData } from '../world/ArenaBuilder';
import { WEAPONS, WEAPON_ORDER } from '../weapons/WeaponDefinitions';

/** Extended host capabilities used by the Zombies economy (weapon grants, perks, Pack-a-Punch). */
export interface ZombiesHost extends ModeHost {
  getPlayerPos(): THREE.Vector3;
  getZombieArea(): ZombieAreaData;
  grantWeaponById(weaponId: string): boolean;
  upgradePlayerWeapon(): boolean;
  grantZombiePerk(kind: PerkMachineKind): boolean;
}

export interface ZombiesInteractable {
  id: string;
  kind: 'machine' | 'wallbuy' | 'box' | 'pack';
  label: string;
  prompt: string;
  pos: THREE.Vector3;
  cost: number;
  affordable: boolean;
  owned: boolean;
  weaponId?: string;
  perk?: PerkMachineKind;
}

const BOX_COST = 950;
const PACK_COST = 5000;

/**
 * Endless round-based Zombies: horde direction via ZombieDirector, points
 * economy, four wall-buys, three perk machines (Juggernog / Speed Cola /
 * Double Tap), the cycling Mystery Box and Pack-a-Punch.
 */
export class ZombiesSurvival extends GameModeBase {
  readonly id: GameModeId = 'zombies';
  readonly title = 'ZOMBIES SURVIVAL';
  readonly subtitle = 'SECTOR 7 // NIGHT CONTAINMENT BREACH';
  private zhost!: ZombiesHost;
  private director!: ZombieDirector;
  private area!: ZombieAreaData;
  points = 500;
  kills = 0;
  round = 1;
  private readonly ownedPerks = new Set<PerkMachineKind>();
  private isEnded = false;

  protected onStart(): void {
    this.zhost = this.host as ZombiesHost;
    this.area = this.zhost.getZombieArea();
    this.points = 500;
    this.kills = 0;
    this.round = 1;
    this.isEnded = false;
    this.ownedPerks.clear();
    this.director = new ZombieDirector({
      spawnZombie: (round) => this.zhost.spawnZombie(round),
      getAliveZombies: () => this.zhost.getCombatants().filter((c) => c.isZombie && c.alive).length,
      onRoundStart: (round) => {
        this.round = round;
        this.host.onModeEvent(`ROUND ${round}`, 'warn');
      },
      onRoundClear: (round, bonus) => {
        this.addPoints(bonus);
        this.host.onModeEvent(`ROUND ${round} SURVIVED  +${bonus} PTS`, 'good');
      },
    });
    this.director.start();
  }

  addPoints(amount: number): void {
    if (amount <= 0) return;
    this.points += amount;
  }

  addHitPoints(): void {
    this.addPoints(10);
  }

  private spend(cost: number): boolean {
    if (this.points < cost) return false;
    this.points -= cost;
    return true;
  }

  protected tick(dt: number): void {
    if (this.isEnded) return;
    this.director.update(dt);
  }

  onKill(info: ModeKillInfo): void {
    if (this.ended) return;
    if (info.victimId === 'player') {
      this.isEnded = true;
      this.director.end();
      this.finish(false, 'GAME OVER', `SURVIVED ${this.round} ROUNDS · ${this.kills} KILLS · ${this.points} POINTS`);
      return;
    }
    if (info.victimId.startsWith('zombie-') && info.killerId === 'player') {
      this.kills++;
      this.addPoints(info.headshot ? 100 : 60);
    }
  }

  onPlayerDeath(): void {
    if (this.ended) return;
    this.isEnded = true;
    this.director.end();
    this.finish(false, 'GAME OVER', `SURVIVED ${this.round} ROUNDS · ${this.kills} KILLS · ${this.points} POINTS`);
  }

  protected evaluateTimeUp(): void {
    // Zombies has no time limit.
  }

  getGoals(): THREE.Vector3[] {
    return [];
  }

  getZoneMarkers(): ZoneMarker[] {
    return [];
  }

  private collectInteractables(playerPos: THREE.Vector3): ZombiesInteractable[] {
    const list: ZombiesInteractable[] = [];
    for (const m of this.area.machines) {
      const owned = this.ownedPerks.has(m.kind);
      list.push({
        id: `machine-${m.kind}`, kind: 'machine', label: m.name,
        prompt: owned ? `${m.name} — ACTIVE` : `[E] ${m.name} · ${m.cost} PTS`,
        pos: m.pos, cost: m.cost, affordable: this.points >= m.cost, owned, perk: m.kind,
      });
    }
    for (const b of this.area.wallBuys) {
      list.push({
        id: `wall-${b.id}`, kind: 'wallbuy', label: b.weaponName,
        prompt: `[E] ${b.weaponName} · ${b.cost} PTS`,
        pos: b.pos, cost: b.cost, affordable: this.points >= b.cost, owned: false, weaponId: b.weaponId,
      });
    }
    list.push({
      id: 'mystery-box', kind: 'box', label: 'Mystery Box',
      prompt: `[E] MYSTERY BOX · ${BOX_COST} PTS`,
      pos: this.area.mysteryBoxPos, cost: BOX_COST, affordable: this.points >= BOX_COST, owned: false,
    });
    list.push({
      id: 'pack-a-punch', kind: 'pack', label: 'Pack-a-Punch',
      prompt: `[E] PACK-A-PUNCH · ${PACK_COST} PTS`,
      pos: this.area.packAPunchPos, cost: PACK_COST, affordable: this.points >= PACK_COST, owned: false,
    });
    void playerPos;
    return list;
  }

  /** Nearest interactable within 2.8m of the player, used for HUD prompts. */
  getNearestInteractable(playerPos: THREE.Vector3, maxDist = 2.9): ZombiesInteractable | null {
    let best: ZombiesInteractable | null = null;
    let bestD = maxDist;
    for (const it of this.collectInteractables(playerPos)) {
      const d = Math.hypot(it.pos.x - playerPos.x, it.pos.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    return best;
  }

  tryInteract(playerPos: THREE.Vector3): string {
    if (this.ended) return '';
    const it = this.getNearestInteractable(playerPos);
    if (!it) return '';
    if (it.kind === 'machine') {
      if (it.owned) return `${it.label} ALREADY ACTIVE`;
      if (!this.spend(it.cost)) return `NEED ${it.cost} POINTS`;
      if (!this.zhost.grantZombiePerk(it.perk!)) {
        this.points += it.cost;
        return `${it.label} UNAVAILABLE`;
      }
      this.ownedPerks.add(it.perk!);
      this.host.onModeEvent(`${it.label.toUpperCase()} ACQUIRED`, 'good');
      return `buy:${it.label}`;
    }
    if (it.kind === 'wallbuy') {
      if (!this.spend(it.cost)) return `NEED ${it.cost} POINTS`;
      const ok = this.zhost.grantWeaponById(it.weaponId!);
      if (!ok) {
        this.points += it.cost;
        return 'CURRENT WEAPON ALREADY EQUIPPED';
      }
      this.host.onModeEvent(`WALL BUY: ${it.label.toUpperCase()}`, 'good');
      return `buy:${it.label}`;
    }
    if (it.kind === 'box') {
      if (!this.spend(BOX_COST)) return `NEED ${BOX_COST} POINTS`;
      const candidates = WEAPON_ORDER.filter((id) => WEAPONS[id]?.slot === 'primary');
      const pick = candidates[Math.floor(Math.random() * candidates.length)]!;
      this.zhost.grantWeaponById(pick);
      this.host.onModeEvent(`MYSTERY BOX: ${WEAPONS[pick]?.name ?? pick}`, 'good');
      return `box:${WEAPONS[pick]?.name ?? pick}`;
    }
    // Pack-a-Punch: try upgrade first so an already upgraded weapon is not charged.
    if (this.points < PACK_COST) return `NEED ${PACK_COST} POINTS`;
    if (!this.zhost.upgradePlayerWeapon()) return 'WEAPON ALREADY UPGRADED';
    this.spend(PACK_COST);
    this.host.onModeEvent('PACK-A-PUNCH COMPLETE', 'good');
    return 'pack:Pack-a-Punch';
  }

  getSnapshot(): ModeSnapshot {
    const message = this.director.state === 'break'
      ? (this.round <= 1 && this.elapsed < 4.2 ? 'GET READY…' : `ROUND ${this.round} INCOMING`)
      : `ROUND ${this.round} · ${this.director.zombiesLeft} HOSTILES`;
    const badges = [...this.ownedPerks].map((p) => ({
      label: p === 'jugg' ? 'JUGG' : p === 'speed' ? 'SPEED' : 'DOUBLE TAP',
      owner: 0,
    }));
    return {
      id: this.id,
      title: this.title,
      subtitle: this.subtitle,
      scoreLeft: { label: 'ROUND', value: this.round },
      scoreRight: { label: 'POINTS', value: this.points },
      progressLeft: this.director.roundTotal > 0 ? Math.min(1, 1 - this.director.zombiesLeft / this.director.roundTotal) : 0,
      progressRight: 0,
      timer: null,
      timerLabel: 'SURVIVE',
      badges,
      round: this.round,
      points: this.points,
      zombiesLeft: this.director.zombiesLeft,
      roundMessage: message,
    };
  }
}
