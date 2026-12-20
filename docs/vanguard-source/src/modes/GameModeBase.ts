import type * as THREE from 'three';
import type { GameModeId, ModeHost, ModeSnapshot } from '../core/GameTypes';
import { TEAM_PLAYER } from '../core/GameTypes';

export interface ModeKillInfo {
  killerId: string | null;
  killerName: string;
  killerTeam: number | null;
  victimId: string;
  victimName: string;
  victimTeam: number;
  headshot: boolean;
  weaponName: string;
}

export interface ZoneMarker {
  label: string;
  pos: THREE.Vector3;
  radius: number;
  owner: number; // -1 neutral, 0 player team, 1 enemy
  contested: boolean;
  progress: number; // 0..1 capture or hill time progress
  style: 'flag' | 'hill';
}

interface RespawnTicket {
  team: number;
  at: number;
  isPlayer: boolean;
}

/** Abstract ruleset: shared respawn queue, timer bookkeeping and end state. */
export abstract class GameModeBase {
  abstract readonly id: GameModeId;
  abstract readonly title: string;
  abstract readonly subtitle: string;
  protected host!: ModeHost;
  elapsed = 0;
  ended = false;
  won = false;
  endMessage = '';
  endSubMessage = '';
  protected respawnQueue: RespawnTicket[] = [];

  init(host: ModeHost): void {
    this.host = host;
    this.elapsed = 0;
    this.ended = false;
    this.won = false;
    this.endMessage = '';
    this.endSubMessage = '';
    this.respawnQueue = [];
    this.onStart();
  }

  protected abstract onStart(): void;
  protected abstract tick(dt: number): void;
  protected abstract evaluateTimeUp(): void;
  abstract onKill(info: ModeKillInfo): void;
  abstract getSnapshot(): ModeSnapshot;

  getGoals(): THREE.Vector3[] {
    return [];
  }

  getZoneMarkers(): ZoneMarker[] {
    return [];
  }

  onPlayerDeath(): void {
    this.queueRespawn(TEAM_PLAYER, 2.0, true);
  }

  onPlayerRespawned(): void {
    // Optional hook for modes (e.g. Zombies ends instead of respawning).
  }

  protected queueRespawn(team: number, delay: number, isPlayer = false): void {
    if (this.ended) return;
    this.respawnQueue.push({ team, at: this.elapsed + delay, isPlayer });
  }

  protected finish(won: boolean, message: string, sub: string): void {
    if (this.ended) return;
    this.ended = true;
    this.won = won;
    this.endMessage = message;
    this.endSubMessage = sub;
  }

  update(dt: number): void {
    if (this.ended) return;
    this.elapsed += dt;
    this.tick(dt);
    if (this.ended) return;
    // Process respawn tickets due this tick.
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      const t = this.respawnQueue[i]!;
      if (this.elapsed >= t.at) {
        this.respawnQueue.splice(i, 1);
        if (this.ended) return;
        if (t.isPlayer) {
          this.host.respawnPlayer();
          this.onPlayerRespawned();
        } else {
          this.host.spawnBot(t.team);
        }
      }
    }
  }

  dispose(): void {
    this.respawnQueue.length = 0;
  }
}
