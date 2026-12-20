import { GameModeBase, type ModeKillInfo, type ZoneMarker } from './GameModeBase';
import type { GameModeId, ModeSnapshot } from '../core/GameTypes';
import { TEAM_ENEMY, TEAM_PLAYER } from '../core/GameTypes';
import { DOMINATION_ZONES } from '../world/ArenaBuilder';
import type * as THREE from 'three';

const SCORE_LIMIT = 200;
const TIME_LIMIT = 720; // 12 minutes
const FLAG_LABELS = ['A', 'B', 'C'];

interface DomZone {
  label: string;
  pos: THREE.Vector3;
  radius: number;
  control: number; // +1 owned by team 0, -1 owned by team 1
  owner: number;
  contested: boolean;
}

/** 6v6 Domination across flags A / B / C: first team to 200 points. */
export class Domination extends GameModeBase {
  readonly id: GameModeId = 'domination';
  readonly title = 'DOMINATION';
  readonly subtitle = 'CAPTURE AND HOLD A · B · C';
  private zones: DomZone[] = [];
  private score = [0, 0];
  private scoreAcc = [0, 0];

  protected onStart(): void {
    this.score = [0, 0];
    this.scoreAcc = [0, 0];
    this.zones = DOMINATION_ZONES.map((z, i) => ({
      label: FLAG_LABELS[i] ?? z.label,
      pos: z.pos.clone(),
      radius: z.radius,
      control: 0,
      owner: -1,
      contested: false,
    }));
    for (let i = 0; i < 5; i++) this.host.spawnBot(TEAM_PLAYER);
    for (let i = 0; i < 6; i++) this.host.spawnBot(TEAM_ENEMY);
  }

  protected tick(dt: number): void {
    const combatants = this.host.getCombatants();
    let owned0 = 0;
    let owned1 = 0;
    for (const zone of this.zones) {
      let c0 = 0;
      let c1 = 0;
      for (const c of combatants) {
        if (!c.alive) continue;
        const dx = c.position.x - zone.pos.x;
        const dz = c.position.z - zone.pos.z;
        if (Math.hypot(dx, dz) > zone.radius) continue;
        if (Math.abs(c.position.y - zone.pos.y) > 2.2) continue;
        if (c.team === TEAM_PLAYER) c0++;
        else if (c.team === TEAM_ENEMY) c1++;
      }
      zone.contested = c0 > 0 && c1 > 0;
      const prevOwner = zone.owner;
      if (!zone.contested) {
        if (c0 > 0 && c1 === 0) {
          const rate = 0.22 + 0.045 * Math.min(4, c0);
          zone.control = Math.min(1, zone.control + rate * dt);
        } else if (c1 > 0 && c0 === 0) {
          const rate = 0.22 + 0.045 * Math.min(4, c1);
          zone.control = Math.max(-1, zone.control - rate * dt);
        }
      }
      if (zone.control >= 0.999) zone.owner = TEAM_PLAYER;
      else if (zone.control <= -0.999) zone.owner = TEAM_ENEMY;
      else zone.owner = -1;
      if (zone.owner !== prevOwner) {
        if (zone.owner === TEAM_PLAYER) this.host.onModeEvent(`FLAG ${zone.label} CAPTURED`, 'good');
        else if (zone.owner === TEAM_ENEMY) this.host.onModeEvent(`ENEMY CAPTURED FLAG ${zone.label}`, 'bad');
        else if (prevOwner !== -1) this.host.onModeEvent(`FLAG ${zone.label} NEUTRALIZED`, 'warn');
      }
      if (zone.owner === TEAM_PLAYER) owned0++;
      else if (zone.owner === TEAM_ENEMY) owned1++;
    }

    // Score ticks: each owned flag accrues one point per second for its team.
    this.scoreAcc[0]! += owned0 * dt;
    this.scoreAcc[1]! += owned1 * dt;
    while (this.scoreAcc[0]! >= 1) {
      this.scoreAcc[0]! -= 1;
      this.score[0]!++;
      if (this.score[0]! >= SCORE_LIMIT) {
        this.finish(true, 'VICTORY', `DOMINATION ${this.score[0]} — ${this.score[1]}`);
        return;
      }
    }
    while (this.scoreAcc[1]! >= 1) {
      this.scoreAcc[1]! -= 1;
      this.score[1]!++;
      if (this.score[1]! >= SCORE_LIMIT) {
        this.finish(false, 'DEFEAT', `DOMINATION ${this.score[0]} — ${this.score[1]}`);
        return;
      }
    }
    if (this.elapsed >= TIME_LIMIT) this.evaluateTimeUp();
  }

  protected evaluateTimeUp(): void {
    if (this.score[0]! > this.score[1]!) this.finish(true, 'VICTORY', `TIME — ${this.score[0]} — ${this.score[1]}`);
    else if (this.score[1]! > this.score[0]!) this.finish(false, 'DEFEAT', `TIME — ${this.score[0]} — ${this.score[1]}`);
    else this.finish(false, 'DRAW', `TIME — TIED ${this.score[0]} — ${this.score[1]}`);
  }

  onKill(info: ModeKillInfo): void {
    if (this.ended) return;
    if (info.victimId !== 'player') {
      this.queueRespawn(info.victimTeam, 2.6 + Math.random() * 1.2);
    }
  }

  getGoals(): THREE.Vector3[] {
    return this.zones.map((z) => z.pos);
  }

  getZoneMarkers(): ZoneMarker[] {
    return this.zones.map((z) => ({
      label: z.label,
      pos: z.pos,
      radius: z.radius,
      owner: z.owner,
      contested: z.contested,
      progress: Math.abs(z.control),
      style: 'flag' as const,
    }));
  }

  getSnapshot(): ModeSnapshot {
    return {
      id: this.id,
      title: this.title,
      subtitle: this.subtitle,
      scoreLeft: { label: 'COALITION', value: this.score[0]! },
      scoreRight: { label: 'TASKFORCE', value: this.score[1]! },
      progressLeft: Math.min(1, this.score[0]! / SCORE_LIMIT),
      progressRight: Math.min(1, this.score[1]! / SCORE_LIMIT),
      timer: Math.max(0, TIME_LIMIT - this.elapsed),
      timerLabel: 'TO 200 POINTS',
      badges: this.zones.map((z) => ({
        label: z.label,
        owner: z.owner,
        contested: z.contested,
        progress: Math.abs(z.control),
      })),
    };
  }
}
