import type * as THREE from 'three';
import { GameModeBase, type ModeKillInfo, type ZoneMarker } from './GameModeBase';
import type { GameModeId, ModeSnapshot } from '../core/GameTypes';
import { TEAM_ENEMY, TEAM_PLAYER } from '../core/GameTypes';
import { HARDPOINT_HILLS, type ZoneDef } from '../world/ArenaBuilder';

const SCORE_LIMIT = 250;
const TIME_LIMIT = 720; // 12 minutes
const HILL_DURATION = 55;
const ROTATION_GAP = 4;

/** Rotating contested hill zones. Stand inside the active hill to bank points for your team. */
export class Hardpoint extends GameModeBase {
  readonly id: GameModeId = 'hardpoint';
  readonly title = 'HARDPOINT';
  readonly subtitle = 'HOLD THE ROTATING HILL';
  private hills: ZoneDef[] = [];
  private activeIndex = 0;
  private hillTimer = HILL_DURATION;
  private gap = 0;
  private score = [0, 0];
  private contested = false;

  protected onStart(): void {
    this.hills = HARDPOINT_HILLS.map((h) => ({ label: h.label, pos: h.pos.clone(), radius: h.radius }));
    this.activeIndex = 0;
    this.hillTimer = HILL_DURATION;
    this.gap = 0;
    this.score = [0, 0];
    this.contested = false;
    for (let i = 0; i < 4; i++) this.host.spawnBot(TEAM_PLAYER);
    for (let i = 0; i < 5; i++) this.host.spawnBot(TEAM_ENEMY);
    this.host.onModeEvent(`HARDPOINT ACTIVE: ${this.hills[0]!.label}`, 'info');
  }

  getActiveHill(): ZoneDef | null {
    if (this.gap > 0 || this.ended) return null;
    return this.hills[this.activeIndex] ?? null;
  }

  protected tick(dt: number): void {
    if (this.elapsed >= TIME_LIMIT) {
      this.evaluateTimeUp();
      return;
    }
    if (this.gap > 0) {
      this.gap -= dt;
      this.contested = false;
      if (this.gap <= 0) {
        this.activeIndex = (this.activeIndex + 1) % this.hills.length;
        this.hillTimer = HILL_DURATION;
        this.gap = 0;
        this.host.onModeEvent(`HARDPOINT ACTIVE: ${this.hills[this.activeIndex]!.label}`, 'info');
      }
      return;
    }
    const hill = this.hills[this.activeIndex]!;
    let c0 = 0;
    let c1 = 0;
    for (const c of this.host.getCombatants()) {
      if (!c.alive) continue;
      if (Math.hypot(c.position.x - hill.pos.x, c.position.z - hill.pos.z) > hill.radius) continue;
      if (Math.abs(c.position.y - hill.pos.y) > 2.4) continue;
      if (c.team === TEAM_PLAYER) c0++;
      else if (c.team === TEAM_ENEMY) c1++;
    }
    this.contested = c0 > 0 && c1 > 0;
    if (!this.contested) {
      if (c0 > 0 && c1 === 0) this.score[0]! += c0 * dt;
      else if (c1 > 0 && c0 === 0) this.score[1]! += c1 * dt;
    }
    this.hillTimer -= dt;
    if (this.score[0]! >= SCORE_LIMIT) {
      this.finish(true, 'VICTORY', `HARDPOINT ${Math.floor(this.score[0]!)} — ${Math.floor(this.score[1]!)}`);
      return;
    }
    if (this.score[1]! >= SCORE_LIMIT) {
      this.finish(false, 'DEFEAT', `HARDPOINT ${Math.floor(this.score[0]!)} — ${Math.floor(this.score[1]!)}`);
      return;
    }
    if (this.hillTimer <= 0) {
      this.gap = ROTATION_GAP;
      this.contested = false;
      this.host.onModeEvent('HARDPOINT ROTATING…', 'warn');
    }
  }

  protected evaluateTimeUp(): void {
    if (this.score[0]! > this.score[1]!) this.finish(true, 'VICTORY', `TIME — ${Math.floor(this.score[0]!)} — ${Math.floor(this.score[1]!)}`);
    else if (this.score[1]! > this.score[0]!) this.finish(false, 'DEFEAT', `TIME — ${Math.floor(this.score[0]!)} — ${Math.floor(this.score[1]!)}`);
    else this.finish(false, 'DRAW', `TIME — TIED ${Math.floor(this.score[0]!)}`);
  }

  onKill(info: ModeKillInfo): void {
    if (this.ended) return;
    if (info.victimId !== 'player') {
      this.queueRespawn(info.victimTeam, 2.5 + Math.random() * 1.2);
    }
  }

  getGoals(): THREE.Vector3[] {
    const hill = this.getActiveHill();
    return hill ? [hill.pos] : [this.hills[this.activeIndex]?.pos ?? this.hills[0]!.pos];
  }

  private occupantOwner(): number {
    const hill = this.hills[this.activeIndex];
    if (!hill) return -1;
    let c0 = 0;
    let c1 = 0;
    for (const c of this.host.getCombatants()) {
      if (!c.alive) continue;
      if (Math.hypot(c.position.x - hill.pos.x, c.position.z - hill.pos.z) > hill.radius) continue;
      if (c.team === TEAM_PLAYER) c0++;
      else if (c.team === TEAM_ENEMY) c1++;
    }
    if (c0 > 0 && c1 === 0) return TEAM_PLAYER;
    if (c1 > 0 && c0 === 0) return TEAM_ENEMY;
    return -1;
  }

  getZoneMarkers(): ZoneMarker[] {
    const hill = this.getActiveHill();
    if (!hill) return [];
    return [{
      label: hill.label,
      pos: hill.pos,
      radius: hill.radius,
      owner: this.occupantOwner(),
      contested: this.contested,
      progress: Math.max(0, Math.min(1, this.hillTimer / HILL_DURATION)),
      style: 'hill',
    }];
  }

  getSnapshot(): ModeSnapshot {
    const hill = this.getActiveHill();
    const activeOwner = this.occupantOwner();
    return {
      id: this.id,
      title: this.title,
      subtitle: this.subtitle,
      scoreLeft: { label: 'COALITION', value: Math.floor(this.score[0]!) },
      scoreRight: { label: 'TASKFORCE', value: Math.floor(this.score[1]!) },
      progressLeft: Math.min(1, this.score[0]! / SCORE_LIMIT),
      progressRight: Math.min(1, this.score[1]! / SCORE_LIMIT),
      timer: Math.max(0, TIME_LIMIT - this.elapsed),
      timerLabel: 'TO 250 POINTS',
      badges: hill ? [{
        label: hill.label,
        owner: activeOwner,
        contested: this.contested,
        progress: Math.max(0, Math.min(1, this.hillTimer / HILL_DURATION)),
      }] : [],
      roundMessage: hill ? (this.contested ? `${hill.label} CONTESTED` : this.gap > 0 ? 'ROTATING…' : `${hill.label} ACTIVE`) : 'ROTATING…',
    };
  }
}
