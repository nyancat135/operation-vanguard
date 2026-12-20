import { CAMO_IDS, CAMO_INFO, WEAPONS, type CamoId } from '../weapons/WeaponDefinitions';
import type { GameModeId } from '../core/GameTypes';

export interface WeaponProgress {
  xp: number;
  kills: number;
  headshots: number;
  level: number;
}

export interface ProgressionData {
  xp: number;
  level: number;
  totalKills: number;
  totalDeaths: number;
  headshots: number;
  wins: number;
  matches: number;
  bestStreak: number;
  modesPlayed: Record<string, number>;
  weapons: Record<string, WeaponProgress>;
  unlockedCamos: Record<string, CamoId[]>;
}

export interface KillReward {
  xpGained: number;
  weaponLevelUp: boolean;
  newCamos: CamoId[];
}

export interface MatchReward {
  xpGained: number;
  levelBefore: number;
  levelAfter: number;
  won: boolean;
}

const STORAGE_KEY = 'pv_progress_v1';

function defaultData(): ProgressionData {
  const weapons: Record<string, WeaponProgress> = {};
  const unlockedCamos: Record<string, CamoId[]> = {};
  for (const id of Object.keys(WEAPONS)) {
    weapons[id] = { xp: 0, kills: 0, headshots: 0, level: 1 };
    unlockedCamos[id] = ['factory'];
  }
  return {
    xp: 0, level: 1, totalKills: 0, totalDeaths: 0, headshots: 0, wins: 0, matches: 0, bestStreak: 0,
    modesPlayed: {}, weapons, unlockedCamos,
  };
}

export class ProgressionSystem {
  data: ProgressionData;

  constructor() {
    this.data = defaultData();
    this.load();
  }

  load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<ProgressionData>;
      const base = defaultData();
      this.data = {
        ...base,
        ...parsed,
        weapons: { ...base.weapons, ...(parsed.weapons ?? {}) },
        unlockedCamos: { ...base.unlockedCamos, ...(parsed.unlockedCamos ?? {}) },
        modesPlayed: { ...(parsed.modesPlayed ?? {}) },
      };
    } catch {
      this.data = defaultData();
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage unavailable.
    }
  }

  get level(): number {
    return this.data.level;
  }

  get xpIntoLevel(): number {
    return this.data.xp % 1000;
  }

  get xpForLevel(): number {
    return 1000;
  }

  private applyXp(amount: number): { before: number; after: number } {
    const before = this.data.level;
    this.data.xp += amount;
    this.data.level = Math.floor(this.data.xp / 1000) + 1;
    return { before, after: this.data.level };
  }

  getWeapon(weaponId: string): WeaponProgress {
    if (!this.data.weapons[weaponId]) {
      this.data.weapons[weaponId] = { xp: 0, kills: 0, headshots: 0, level: 1 };
    }
    return this.data.weapons[weaponId]!;
  }

  registerKill(weaponId: string, headshot: boolean): KillReward {
    this.data.totalKills++;
    if (headshot) this.data.headshots++;
    const wp = this.getWeapon(weaponId);
    const prevLevel = wp.level;
    const gain = 100 + (headshot ? 50 : 0);
    wp.xp += gain;
    wp.kills++;
    if (headshot) wp.headshots++;
    wp.level = Math.floor(wp.xp / 500) + 1;
    const playerBefore = this.data.level;
    this.applyXp(25 + (headshot ? 10 : 0));
    const newCamos: CamoId[] = [];
    const unlocked = this.data.unlockedCamos[weaponId] ?? ['factory'];
    for (const camo of CAMO_IDS) {
      if (!unlocked.includes(camo) && wp.kills >= CAMO_INFO[camo].kills) {
        unlocked.push(camo);
        newCamos.push(camo);
      }
    }
    this.data.unlockedCamos[weaponId] = unlocked;
    void playerBefore;
    this.save();
    return { xpGained: gain, weaponLevelUp: wp.level > prevLevel, newCamos };
  }

  registerMatch(mode: GameModeId, won: boolean, kills: number, deaths: number, streak: number): MatchReward {
    this.data.matches++;
    this.data.totalDeaths += deaths;
    if (won) this.data.wins++;
    this.data.bestStreak = Math.max(this.data.bestStreak, streak);
    this.data.modesPlayed[mode] = (this.data.modesPlayed[mode] ?? 0) + 1;
    const xpGained = Math.round(kills * 15 + (won ? 500 : 150) + Math.max(0, streak) * 20);
    const { before, after } = this.applyXp(xpGained);
    this.save();
    return { xpGained, levelBefore: before, levelAfter: after, won };
  }

  isCamoUnlocked(weaponId: string, camo: CamoId): boolean {
    if (camo === 'factory') return true;
    return (this.data.unlockedCamos[weaponId] ?? ['factory']).includes(camo);
  }

  camoProgress(weaponId: string, camo: CamoId): { kills: number; required: number; unlocked: boolean } {
    const wp = this.getWeapon(weaponId);
    const required = CAMO_INFO[camo].kills;
    return { kills: Math.min(wp.kills, required), required, unlocked: this.isCamoUnlocked(weaponId, camo) };
  }

  forceUnlockCamo(weaponId: string, camo: CamoId): void {
    const unlocked = this.data.unlockedCamos[weaponId] ?? ['factory'];
    if (!unlocked.includes(camo)) unlocked.push(camo);
    this.data.unlockedCamos[weaponId] = unlocked;
    this.save();
  }

  reset(): void {
    this.data = defaultData();
    this.save();
  }
}
