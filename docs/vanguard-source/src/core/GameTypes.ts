import type { Vector3 } from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';

export type GameModeId = 'tdm' | 'ffa' | 'domination' | 'hardpoint' | 'zombies';
export type ScreenState = 'menu' | 'playing' | 'paused' | 'ended';
export type SurfaceKind = 'concrete' | 'metal' | 'wood' | 'glass' | 'flesh';
export type HitZone = 'head' | 'torso' | 'limb';
export type LocomotionState = 'idle' | 'walk' | 'sprint' | 'tacSprint' | 'crouch' | 'slide' | 'dive' | 'jump' | 'mantle' | 'prone';
export type BotPersonality = 'rusher' | 'anchor' | 'flanker' | 'sniper';
export type GraphicsQuality = 'high' | 'low';

export interface CombatantInfo {
  id: string;
  name: string;
  team: number;
  position: Vector3;
  eye: Vector3;
  yaw: number;
  alive: boolean;
  isPlayer: boolean;
  isZombie: boolean;
}

export interface SpawnPoint {
  id: string;
  pos: Vector3;
  yaw: number;
  team: number; // 0 = south, 1 = north, 2 = neutral
}

export interface BotGoal {
  position: Vector3;
  kind: 'objective' | 'hunt' | 'roam' | 'zombie';
  label?: string;
}

export interface ModeScore {
  label: string;
  value: string | number;
}

export interface ModeBadge {
  label: string;
  owner: number; // -1 neutral, 0 player team, 1 enemy team
  contested?: boolean;
  progress?: number;
}

export interface ModeSnapshot {
  id: GameModeId;
  title: string;
  subtitle: string;
  scoreLeft: ModeScore;
  scoreRight: ModeScore;
  progressLeft: number;
  progressRight: number;
  timer: number | null;
  timerLabel: string;
  badges: ModeBadge[];
  round?: number;
  points?: number;
  zombiesLeft?: number;
  roundMessage?: string;
}

export interface ModeHost {
  getCombatants(): CombatantInfo[];
  getWorld(): CollisionWorld;
  getSpawn(team: number, isPlayer: boolean): SpawnPoint;
  spawnBot(team: number, zombie?: boolean, hp?: number): void;
  spawnZombie(round: number): void;
  respawnPlayer(): void;
  onModeEvent(text: string, tone?: 'info' | 'good' | 'warn' | 'bad'): void;
}

export interface KillEvent {
  killerId: string;
  killerName: string;
  victimId: string;
  victimName: string;
  weapon: string;
  headshot: boolean;
  killerTeam: number;
  victimTeam: number;
  isPlayerKiller: boolean;
  isPlayerVictim: boolean;
}

export interface GameEvents {
  kill: KillEvent;
  notify: { text: string; tone?: 'info' | 'good' | 'warn' | 'bad'; duration?: number };
  hitmarker: { kind: 'hit' | 'armor' | 'headshot' | 'kill' | 'headshotKill' };
  damage: { amount: number; from: Vector3; explosive: boolean };
  streak: { id: string; label: string; active: boolean };
  state: { state: ScreenState };
  objective: { text: string };
}

export interface Settings {
  sensitivity: number;
  adsMultiplier: number;
  fov: number;
  volume: number;
  muted: boolean;
  quality: GraphicsQuality;
  showFps: boolean;
  bindings: Record<string, string>;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1.0,
  adsMultiplier: 0.65,
  fov: 92,
  volume: 0.75,
  muted: false,
  quality: 'high',
  showFps: false,
  bindings: {},
};

export const TEAM_PLAYER = 0;
export const TEAM_ENEMY = 1;
export const TEAM_ZOMBIE = 2;
