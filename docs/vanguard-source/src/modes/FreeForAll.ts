import { GameModeBase, type ModeKillInfo } from './GameModeBase';
import type { GameModeId, ModeSnapshot } from '../core/GameTypes';
import { TEAM_PLAYER } from '../core/GameTypes';

const SCORE_LIMIT = 30;
const TIME_LIMIT = 600;
const BOT_COUNT = 7;

/** 8-combatant free-for-all to 30 kills. Each bot gets its own team so everyone is hostile. */
export class FreeForAll extends GameModeBase {
  readonly id: GameModeId = 'ffa';
  readonly title = 'FREE-FOR-ALL';
  readonly subtitle = 'EVERY OPERATOR FOR THEMSELVES';
  private scores = new Map<string, number>();
  private names = new Map<string, string>();

  protected onStart(): void {
    this.scores.clear();
    this.names.clear();
    this.names.set('player', 'YOU');
    this.scores.set('player', 0);
    for (let i = 0; i < BOT_COUNT; i++) {
      const team = 2 + i;
      this.host.spawnBot(team);
    }
  }

  noteBotName(id: string, name: string): void {
    this.names.set(id, name);
    if (!this.scores.has(id)) this.scores.set(id, 0);
  }

  private topBot(): { id: string; name: string; score: number } {
    let best = { id: '', name: 'FIELD', score: 0 };
    for (const [id, score] of this.scores) {
      if (id === 'player') continue;
      if (score > best.score || (score === best.score && id < best.id)) {
        best = { id, name: this.names.get(id) ?? 'OPERATOR', score };
      }
    }
    return best;
  }

  protected tick(_dt: number): void {
    if (this.elapsed >= TIME_LIMIT) {
      this.evaluateTimeUp();
      return;
    }
    const player = this.scores.get('player') ?? 0;
    for (const [id, score] of this.scores) {
      if (id === 'player') continue;
      if (score >= SCORE_LIMIT) {
        const won = player >= score && player >= SCORE_LIMIT;
        this.finish(won, won ? 'VICTORY' : 'DEFEAT', `${this.names.get(id) ?? 'OPERATOR'} REACHED ${SCORE_LIMIT} KILLS`);
        return;
      }
    }
    if (player >= SCORE_LIMIT) {
      this.finish(true, 'VICTORY', `YOU REACHED ${SCORE_LIMIT} KILLS`);
    }
  }

  protected evaluateTimeUp(): void {
    const player = this.scores.get('player') ?? 0;
    const top = this.topBot();
    if (player > top.score) this.finish(true, 'VICTORY', `TIME — YOU ${player} / ${top.score} ${top.name}`);
    else if (player < top.score) this.finish(false, 'DEFEAT', `TIME — YOU ${player} / ${top.score} ${top.name}`);
    else this.finish(false, 'DRAW', `TIME — TIED AT ${player}`);
  }

  onKill(info: ModeKillInfo): void {
    if (this.ended) return;
    if (info.killerId && info.killerId !== info.victimId && (info.killerId === 'player' || info.killerId.startsWith('bot-'))) {
      this.scores.set(info.killerId, (this.scores.get(info.killerId) ?? 0) + 1);
      if (!this.names.has(info.killerId)) {
        this.names.set(info.killerId, info.killerName);
      }
    }
    if (info.victimId !== 'player') {
      this.queueRespawn(info.victimTeam, 1.6 + Math.random() * 1.0);
    }
    const player = this.scores.get('player') ?? 0;
    for (const [id, score] of this.scores) {
      if (id === 'player') continue;
      if (score >= SCORE_LIMIT) {
        const won = player >= score;
        this.finish(won, won ? 'VICTORY' : 'DEFEAT', `${this.names.get(id) ?? 'OPERATOR'} REACHED ${SCORE_LIMIT} KILLS`);
        return;
      }
    }
    if (player >= SCORE_LIMIT) {
      this.finish(true, 'VICTORY', `YOU REACHED ${SCORE_LIMIT} KILLS`);
    }
  }

  getSnapshot(): ModeSnapshot {
    const player = this.scores.get('player') ?? 0;
    const top = this.topBot();
    const remaining = Math.max(0, TIME_LIMIT - this.elapsed);
    const sorted = [...this.scores.entries()]
      .filter(([id]) => id !== 'player')
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    return {
      id: this.id,
      title: this.title,
      subtitle: this.subtitle,
      scoreLeft: { label: 'YOU', value: player },
      scoreRight: { label: top.name.toUpperCase(), value: top.score },
      progressLeft: Math.min(1, player / SCORE_LIMIT),
      progressRight: Math.min(1, top.score / SCORE_LIMIT),
      timer: remaining,
      timerLabel: 'TO 30 KILLS',
      badges: sorted.map(([id, score]) => ({
        label: `${this.names.get(id) ?? 'BOT'} ${score}`,
        owner: -1,
      })),
    };
  }

  /** Used by the pause/scoreboard UI to list every combatant. */
  getScoreEntries(): Array<{ id: string; name: string; score: number; isPlayer: boolean }> {
    return [...this.scores.entries()]
      .map(([id, score]) => ({ id, name: this.names.get(id) ?? 'OPERATOR', score, isPlayer: id === 'player' }))
      .sort((a, b) => b.score - a.score);
  }
}
