export type PerkId =
  | 'double_time' | 'scavenger' | 'eod'
  | 'ghost' | 'quick_fix' | 'high_alert'
  | 'fast_hands' | 'tracker' | 'amped';

export type FieldUpgradeId = 'dead_silence' | 'trophy_system' | 'munitions_box' | 'tactical_insertion';

export interface PerkDef {
  id: PerkId;
  name: string;
  tier: 1 | 2 | 3;
  tag: string;
  description: string;
}

export interface FieldUpgradeDef {
  id: FieldUpgradeId;
  name: string;
  tag: string;
  description: string;
  rechargeSeconds: number;
  duration: number;
}

export const PERKS: PerkDef[] = [
  {
    id: 'double_time', name: 'Double Time', tier: 1, tag: 'MOBILITY',
    description: 'Doubles Tactical Sprint duration (5.2s) and increases crouch speed by 30%.',
  },
  {
    id: 'scavenger', name: 'Scavenger', tier: 1, tag: 'UTILITY',
    description: 'Dead enemies drop blue ammo packs: +1 magazine and +1 throwing knife.',
  },
  {
    id: 'eod', name: 'E.O.D.', tier: 1, tag: 'SURVIVAL',
    description: 'Reduces incoming non-killstreak explosive and fire damage by 45%.',
  },
  {
    id: 'ghost', name: 'Ghost', tier: 2, tag: 'STEALTH',
    description: 'Undetectable by enemy UAVs while moving faster than 1.0 m/s.',
  },
  {
    id: 'quick_fix', name: 'Quick Fix', tier: 2, tag: 'RECOVERY',
    description: 'A kill starts health regeneration immediately instead of waiting 4.5 seconds.',
  },
  {
    id: 'high_alert', name: 'High Alert', tier: 2, tag: 'AWARENESS',
    description: 'Screen edges pulse amber when an enemy outside your view aims at you.',
  },
  {
    id: 'fast_hands', name: 'Fast Hands', tier: 3, tag: 'HANDLING',
    description: 'Reload, use equipment, and swap weapons 35% faster.',
  },
  {
    id: 'tracker', name: 'Tracker', tier: 3, tag: 'PURSUIT',
    description: 'Enemies leave glowing crimson footprints for 4 seconds after walking.',
  },
  {
    id: 'amped', name: 'Amped', tier: 3, tag: 'TEMPO',
    description: 'Near-instant 90ms weapon swap and faster equipment windup.',
  },
];

export const FIELD_UPGRADES: FieldUpgradeDef[] = [
  {
    id: 'dead_silence', name: 'Dead Silence', tag: 'STEALTH', rechargeSeconds: 42, duration: 15,
    description: 'Silences footsteps completely for 15s, +10% speed, refreshes on each kill.',
  },
  {
    id: 'trophy_system', name: 'Trophy System', tag: 'DEFENSE', rechargeSeconds: 40, duration: 45,
    description: 'Tripod device intercepts up to 3 incoming enemy grenades or missiles within 6m.',
  },
  {
    id: 'munitions_box', name: 'Munitions Box', tag: 'SUPPORT', rechargeSeconds: 48, duration: 45,
    description: 'Ammo crate refills ammo and equipment for you and teammates. It explodes if shot.',
  },
  {
    id: 'tactical_insertion', name: 'Tactical Insertion', tag: 'REINSERT', rechargeSeconds: 55, duration: 90,
    description: 'Beacon marks a field respawn point for your next death.',
  },
];

export interface PerkEffects {
  tacDurationMult: number;
  crouchSpeedMult: number;
  scavenger: boolean;
  explosiveResist: number;
  ghost: boolean;
  quickFix: boolean;
  highAlert: boolean;
  fastHands: boolean;
  reloadMult: number;
  swapMult: number;
  tracker: boolean;
  amped: boolean;
  fieldUpgradeRechargeMult: number;
}

export function resolvePerkEffects(perkIds: readonly string[]): PerkEffects {
  const has = (id: PerkId): boolean => perkIds.includes(id);
  const fastHands = has('fast_hands');
  const amped = has('amped');
  return {
    tacDurationMult: has('double_time') ? 2.0 : 1.0,
    crouchSpeedMult: has('double_time') ? 1.3 : 1.0,
    scavenger: has('scavenger'),
    explosiveResist: has('eod') ? 0.45 : 0,
    ghost: has('ghost'),
    quickFix: has('quick_fix'),
    highAlert: has('high_alert'),
    fastHands,
    reloadMult: fastHands ? 0.65 : 1.0,
    swapMult: amped ? 0.42 : fastHands ? 0.65 : 1.0,
    tracker: has('tracker'),
    amped,
    fieldUpgradeRechargeMult: 1.0,
  };
}

export function getPerk(id: string): PerkDef | undefined {
  return PERKS.find((p) => p.id === id);
}

export function getFieldUpgrade(id: string): FieldUpgradeDef | undefined {
  return FIELD_UPGRADES.find((f) => f.id === id);
}
