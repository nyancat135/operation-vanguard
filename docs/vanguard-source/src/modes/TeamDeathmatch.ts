import { GameModeBase, type ModeKillInfo } from './GameModeBase';
import type { GameModeId, ModeHost, ModeSnapshot } from '../core/GameTypes';
import { TEAM_ENEMY, TEAM_PLAYER } from '../core/GameTypes';

const SCORE_LIMIT = 75;
const TIME_LIMIT = 600; // 10 minutes
const TEAMMATE_BOTS = 5;
const ENEMY_BOTS = 6;

/** 6v6 Team Deathmatch to 75 kills with respawn waves. */
export class TeamDeathmatch extends GameModeBase {
  readonly id: GameModeId = 'tdm';
  readonly title = 'TEAM DEATHMATCH';
  readonly subtitle = 'KILLHOUSE // SECTOR 7';
  private score0 = 0;
  private score1 = 0;

  protected onStart(): void {
    this.score0 = 0;
    this.score1 = 0;
    for (let i = 0; i < TEAMMATE_BOTS; i++) this.host.spawnBot(TEAM_PLAYER);
    for (let i = 0; i < ENEMY_BOTS; i++) this.host.spawnBot(TEAM_ENEMY);
  }

  protected tick(_dt: number): void {
    if (this.elapsed >= TIME_LIMIT) {
      this.evaluateTimeUp();
      return;
    }
    if (this.score0 >= SCORE_LIMIT) {
      this.finish(true, 'VICTORY', `COALITION ${this.score0} — ${this.score1} TASKFORCE`);
    } else if (this.score1 >= SCORE_LIMIT) {
      this.finish(false, 'DEFEAT', `COALITION ${this.score0} — ${this.score1} TASKFORCE`);
    }
  }

  protected evaluateTimeUp(): void {
    if (this.score0 > this.score1) this.finish(true, 'VICTORY', `TIME — COALITION ${this.score0} — ${this.score1} TASKFORCE`);
    else if (this.score1 > this.score0) this.finish(false, 'DEFEAT', `TIME — COALITION ${this.score0} — ${this.score1} TASKFORCE`);
    else this.finish(false, 'DRAW', `TIME — ${this.score0} — ${this.score1}`);
  }

  onKill(info: ModeKillInfo): void {
    if (this.ended) return;
    if (info.killerTeam === TEAM_PLAYER && info.victimTeam === TEAM_ENEMY) {
      this.score0++;
      if (this.score0 >= SCORE_LIMIT) {
        this.finish(true, 'VICTORY', `COALITION ${this.score0} — ${this.score1} TASKFORCE`);
        return;
      }
    } else if (info.killerTeam === TEAM_ENEMY && info.victimTeam === TEAM_PLAYER) {
      this.score1++;
      if (this.score1 >= SCORE_LIMIT) {
        this.finish(false, 'DEFEAT', `COALITION ${this.score0} — ${this.score1} TASKFORCE`);
        return;
      }
    }
    // Respawn bot victims after a short tactical delay.
    if (info.victimId !== 'player') {
      this.queueRespawn(info.victimTeam, 2.4 + Math.random() * 1.4);
    }
  }

  getSnapshot(): ModeSnapshot {
    const remaining = Math.max(0, TIME_LIMIT - this.elapsed);
    return {
      id: this.id,
      title: this.title,
      subtitle: this.subtitle,
      scoreLeft: { label: 'COALITION', value: this.score0 },
      scoreRight: { label: 'TASKFORCE', value: this.score1 },
      progressLeft: Math.min(1, this.score0 / SCORE_LIMIT),
      progressRight: Math.min(1, this.score1 / SCORE_LIMIT),
      timer: remaining,
      timerLabel: 'TO 75 KILLS',
      badges: [],
    };
  }

  get hostRef(): ModeHost {
    return this.host;
  }
}
