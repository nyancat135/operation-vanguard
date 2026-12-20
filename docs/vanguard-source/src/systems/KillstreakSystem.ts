export type StreakId = 'uav' | 'missile' | 'sentry' | 'chopper';

export interface StreakDef {
  id: StreakId;
  name: string;
  cost: number;
  keyLabel: string;
  duration: number;
  description: string;
}

export const STREAKS: StreakDef[] = [
  { id: 'uav', name: 'UAV Recon', cost: 3, keyLabel: '1', duration: 20, description: 'Reveals enemy positions on radar every 2 seconds for 20s.' },
  { id: 'missile', name: 'Cruise Missile', cost: 5, keyLabel: '2', duration: 10, description: 'Steer an overhead missile with LMB boost. 14m lethal blast radius.' },
  { id: 'sentry', name: 'Sentry Turret', cost: 7, keyLabel: '3', duration: 45, description: 'Twin-barrel tripod scans a 120° arc and suppresses enemies for 45s.' },
  { id: 'chopper', name: 'Attack Chopper', cost: 10, keyLabel: '4', duration: 40, description: 'Overwatch helicopter circles for 40s, engaging exposed enemies.' },
];

export const STREAK_BY_ID: Record<StreakId, StreakDef> = Object.fromEntries(
  STREAKS.map((s) => [s.id, s]),
) as Record<StreakId, StreakDef>;

export interface StreakEarned {
  id: StreakId;
  name: string;
}

/** Tracks kill progress, earned streak inventory, and active UAV time. */
export class KillstreakSystem {
  kills = 0;
  uavRemaining = 0;
  uavSweepTimer = 0;
  uavSweepIndex = 0;
  readonly earned: Record<StreakId, number> = { uav: 0, missile: 0, sentry: 0, chopper: 0 };
  private readonly claimed = new Set<number>();

  reset(): void {
    this.kills = 0;
    this.uavRemaining = 0;
    this.uavSweepTimer = 0;
    this.uavSweepIndex = 0;
    this.earned.uav = 0;
    this.earned.missile = 0;
    this.earned.sentry = 0;
    this.earned.chopper = 0;
    this.claimed.clear();
  }

  /** Called on player death: progress resets, already-earned streaks stay available. */
  onPlayerDeath(): void {
    this.kills = 0;
    this.claimed.clear();
  }

  onKill(): StreakEarned[] {
    this.kills++;
    const unlocked: StreakEarned[] = [];
    for (const def of STREAKS) {
      if (this.kills === def.cost && !this.claimed.has(def.cost)) {
        this.claimed.add(def.cost);
        this.earned[def.id]++;
        unlocked.push({ id: def.id, name: def.name });
      }
    }
    // Beyond 10 kills, every 3 additional kills grants another UAV.
    if (this.kills > 10 && (this.kills - 10) % 3 === 0) {
      this.earned.uav++;
      unlocked.push({ id: 'uav', name: 'UAV Recon' });
    }
    return unlocked;
  }

  canUse(id: StreakId): boolean {
    return this.earned[id] > 0;
  }

  use(id: StreakId): boolean {
    if (this.earned[id] <= 0) return false;
    this.earned[id]--;
    if (id === 'uav') {
      this.uavRemaining = STREAK_BY_ID.uav.duration;
      this.uavSweepTimer = 0;
      this.uavSweepIndex = 0;
    }
    return true;
  }

  update(dt: number): void {
    if (this.uavRemaining > 0) {
      this.uavRemaining = Math.max(0, this.uavRemaining - dt);
      this.uavSweepTimer -= dt;
      if (this.uavSweepTimer <= 0) {
        this.uavSweepTimer = 2.0;
        this.uavSweepIndex++;
      }
    }
  }

  get uavActive(): boolean {
    return this.uavRemaining > 0;
  }

  /** Next streak tier the player is working toward. */
  get nextStreak(): StreakDef | null {
    for (const s of STREAKS) {
      if (this.kills < s.cost) return s;
    }
    return null;
  }

  progressFor(def: StreakDef): number {
    const prevCost = STREAKS.filter((s) => s.cost < def.cost).reduce((m, s) => Math.max(m, s.cost), 0);
    if (this.kills >= def.cost) return 1;
    return Math.max(0, Math.min(1, (this.kills - prevCost) / (def.cost - prevCost)));
  }
}
