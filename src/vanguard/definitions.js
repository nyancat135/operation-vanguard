/* Operation Vanguard: shared rules, loadout data and profile helpers.
   This file has no DOM or Three.js imports, so the same rules run in the game and in tests. */

export const PLAYER_NAME = 'Nyan_Cat';

export const LINKS = {
  nightfall: 'https://operation-nightfall-bbtt3i.freebuff.site',
  projectVanguard: 'https://browser-game-7dyiug-preview.freebuff.site',
  vanguard: 'https://operation-vanguard-9tgznk.freebuff.site',
};

export const PROFILE_KEY = 'operation_vanguard_profile_v1';

export const VANGUARD_MODE_IDS = ['ffa', 'domination', 'hardpoint'];

export const VANGUARD_MODES = {
  ffa: { id: 'ffa', label: 'FREE-FOR-ALL', short: 'FFA', goal: 30, desc: '7 hostile bots · first to 30 kills · instant respawn' },
  domination: { id: 'domination', label: 'DOMINATION', short: 'DOM', goal: 200, desc: 'Capture and hold zones A, B and C · first team to 200' },
  hardpoint: { id: 'hardpoint', label: 'HARDPOINT', short: 'HP', goal: 200, desc: 'One moving hill · hold it to score · first team to 200' },
};

export const CROSSPLAY_MODE_LABELS = {
  classic: 'CLASSIC', endless: 'ZOMBIE ENDLESS', waves: 'ZOMBIE WAVES', nightmare: 'NIGHTMARE',
  gungame: 'GUN GAME', battlefield: 'BATTLEFIELD', multiplayer: '1V1',
};

/* Every gun in the shared gunsmith: 5 Nightfall primaries, 2 melee, 6 pistols and 3 Vanguard guns. */
export const WEAPON_META = {
  m4: { label: 'M4A1-S "Vanguard"', short: 'M4A1-S', cls: 'AR' },
  ak: { label: 'AK-74M "Kastov"', short: 'KASTOV', cls: 'AR' },
  mp5: { label: 'MP5-K "Specter"', short: 'SPECTER', cls: 'SMG' },
  spas: { label: 'R870 "Breacher"', short: 'BREACHER', cls: 'SG' },
  sniper: { label: 'MCPR-300 "Longbow"', short: 'LONGBOW', cls: 'SR' },
  knife: { label: 'Combat Knife', short: 'KNIFE', cls: 'MELEE' },
  karambit: { label: 'Karambit', short: 'KARAMBIT', cls: 'MELEE' },
  scarh: { label: 'SCAR-H "Heavy"', short: 'SCAR-H', cls: 'BR' },
  vector45: { label: 'Vector-45 "Viper"', short: 'VECTOR', cls: 'SMG' },
  mcpr300: { label: 'MCPR-300 "Longbow II"', short: 'MCPR-300', cls: 'SR' },
  'gg-pistol-1': { label: 'Pistol 1', short: 'PISTOL 1', cls: 'PISTOL' },
  'gg-pistol-2': { label: 'Pistol 2', short: 'PISTOL 2', cls: 'PISTOL' },
  'gg-pistol-3': { label: 'Pistol 3', short: 'PISTOL 3', cls: 'PISTOL' },
  'gg-pistol-4': { label: 'Pistol 4', short: 'PISTOL 4', cls: 'PISTOL' },
  'gg-pistol-5': { label: 'Pistol 5', short: 'PISTOL 5', cls: 'PISTOL' },
  'gg-pistol-6': { label: 'Pistol 6', short: 'PISTOL 6', cls: 'PISTOL' },
};

export const SLOTS = ['optic', 'muzzle', 'barrel', 'underbarrel', 'magazine'];
export const SLOT_LABELS = { optic: 'OPTIC', muzzle: 'MUZZLE', barrel: 'BARREL', underbarrel: 'UNDERBARREL', magazine: 'MAGAZINE' };

/* 24 attachments: 5 optics, 6 muzzles, 4 barrels, 4 underbarrels, 5 magazines. */
export const ATTACHMENTS = [
  // Optics
  { id: 'optic_iron', name: 'Iron Sights', short: 'IRON', slot: 'optic', zoom: 1.15, desc: 'Factory sights. Fastest aim-down-sights alignment.', mods: { adsMsAdd: -15 } },
  { id: 'optic_reflex', name: 'Cronen Mini Reflex', short: 'MINI REFLEX', slot: 'optic', zoom: 1.25, desc: 'Clean 1.25x red dot with fast target acquisition.', mods: { adsMsAdd: 10 } },
  { id: 'optic_holo', name: 'Holo-Sight EOTech', short: 'HOLO', slot: 'optic', zoom: 1.4, desc: '1.4x holographic ring reticle with a wide sight picture.', mods: { adsMsAdd: 18 } },
  { id: 'optic_acog', name: 'ACOG 3.5x Prism', short: 'ACOG 3.5x', slot: 'optic', zoom: 3.5, desc: '3.5x prism scope. Better control at long range.', mods: { adsMsAdd: 32, recoilVMult: 0.94, adsSpreadMult: 0.85 } },
  { id: 'optic_sniper', name: 'Variable Sniper Scope 4x-8x', short: 'SNIPER 5x', slot: 'optic', zoom: 5.0, desc: 'High-magnification scope. Strong zoom, slower handling.', mods: { adsMsAdd: 45, hipSpreadMult: 1.15, adsSpreadMult: 0.7 } },
  // Muzzles
  { id: 'muzzle_suppressor', name: 'Monolithic Suppressor', short: 'MONOLITHIC', slot: 'muzzle', desc: 'Suppresses the shot and hides muzzle flash. +12% range, +20ms ADS.', mods: { suppressed: true, loudnessMult: 0.34, rangeMult: 1.12, velocityMult: 1.05, adsMsAdd: 20 } },
  { id: 'muzzle_compensator', name: 'Compensator', short: 'COMPENSATOR', slot: 'muzzle', desc: 'Ported muzzle brake. -22% vertical recoil, +5ms ADS.', mods: { recoilVMult: 0.78, adsMsAdd: 5 } },
  { id: 'muzzle_brake', name: 'Muzzle Brake', short: 'BRAKE', slot: 'muzzle', desc: 'Lateral vents. -20% horizontal bounce, +6% vertical kick.', mods: { recoilHMult: 0.8, recoilVMult: 1.06, adsMsAdd: 5 } },
  { id: 'muzzle_tactical_supp', name: 'Tactical Suppressor', short: 'TACTICAL SUPP', slot: 'muzzle', desc: 'Compact suppressor. Lower sound and flash with less handling cost.', mods: { suppressed: true, loudnessMult: 0.42, rangeMult: 1.04, adsMsAdd: 12 } },
  { id: 'muzzle_flash_hider', name: 'Flash Hider', short: 'FLASH HIDER', slot: 'muzzle', desc: 'Tames muzzle flash and tightens recoil by 8%.', mods: { recoilHMult: 0.9, recoilVMult: 0.92, adsMsAdd: 2 } },
  { id: 'muzzle_breacher', name: 'Breacher Choke', short: 'BREACHER CHOKE', slot: 'muzzle', allowed: ['spas'], desc: 'Shotgun only. Tightens pellet spread by 18% with extra kick.', mods: { hipSpreadMult: 0.82, adsSpreadMult: 0.9, recoilVMult: 1.08 } },
  // Barrels
  { id: 'barrel_marksman', name: '16.5" Marksman Barrel', short: 'MARKSMAN 16.5"', slot: 'barrel', desc: '+25% range and velocity, -5% movement speed.', mods: { velocityMult: 1.25, rangeMult: 1.25, moveSpeedMult: 0.95, adsMsAdd: 15 } },
  { id: 'barrel_cqb', name: '10.5" CQB Commando Barrel', short: 'CQB 10.5"', slot: 'barrel', desc: '-30ms ADS, faster sprint-out, shorter range.', mods: { adsMsAdd: -30, sprintToFireMult: 0.92, rangeMult: 0.88, velocityMult: 0.9, hipSpreadMult: 1.08 } },
  { id: 'barrel_heavy', name: '20" Heavy Match Barrel', short: 'HEAVY 20"', slot: 'barrel', desc: '+20% range, -10% vertical recoil, heavier handling.', mods: { velocityMult: 1.18, rangeMult: 1.2, adsMsAdd: 22, recoilVMult: 0.9, moveSpeedMult: 0.94 } },
  { id: 'barrel_light', name: '14" Lightweight Barrel', short: 'LIGHT 14"', slot: 'barrel', desc: 'Fast handling, +4% movement speed, less horizontal stability.', mods: { adsMsAdd: -18, moveSpeedMult: 1.04, hipSpreadMult: 1.05, recoilHMult: 1.08, rangeMult: 0.93 } },
  // Underbarrels
  { id: 'under_merc', name: 'Merc Foregrip', short: 'MERC GRIP', slot: 'underbarrel', desc: '-18% hip-fire spread and better vertical control.', mods: { hipSpreadMult: 0.82, recoilVMult: 0.88, adsMsAdd: 10 } },
  { id: 'under_angled', name: 'Angled Commando Grip', short: 'ANGLED GRIP', slot: 'underbarrel', desc: '-15ms ADS and -15% horizontal recoil.', mods: { adsMsAdd: -15, recoilHMult: 0.85, adsSpreadMult: 0.9 } },
  { id: 'under_vertical', name: 'Vertical Foregrip', short: 'VERTICAL GRIP', slot: 'underbarrel', desc: '-16% vertical recoil for sustained fire.', mods: { recoilVMult: 0.84, moveSpeedMult: 0.98 } },
  { id: 'under_rubber', name: 'Rubberized Grip', short: 'RUBBER GRIP', slot: 'underbarrel', desc: 'Faster sprint-out and tighter ADS spread.', mods: { recoilHMult: 0.86, sprintToFireMult: 0.93, adsSpreadMult: 0.9 } },
  // Magazines
  { id: 'mag_extended', name: '45-Round Extended Mag', short: 'EXTENDED', slot: 'magazine', desc: '+50% magazine capacity, +180ms reload.', mods: { magMult: 1.5, reloadMsAdd: 180 } },
  { id: 'mag_fast', name: 'Fast-Mag Tape', short: 'FAST MAG', slot: 'magazine', desc: '-28% reload time with a fast flip-mag reload.', mods: { reloadMult: 0.72 } },
  { id: 'mag_drum', name: '60-Round Drum', short: 'DRUM', slot: 'magazine', desc: 'Doubles magazine capacity. Slower reload and handling.', mods: { magMult: 2.0, reloadMsAdd: 320, moveSpeedMult: 0.97, adsMsAdd: 15 } },
  { id: 'mag_light', name: 'Lightweight Mag', short: 'LIGHT MAG', slot: 'magazine', desc: '-14% reload and faster ADS, -15% magazine capacity.', mods: { reloadMult: 0.86, adsMsAdd: -8, magMult: 0.85 } },
  { id: 'mag_ap', name: 'Armor-Piercing Rounds', short: 'AP ROUNDS', slot: 'magazine', desc: '+8% damage and much stronger wall penetration.', mods: { damageMult: 1.08, velocityMult: 1.12, recoilVMult: 1.06, penetrationBonus: 0.12 } },
];

export const ATTACHMENT_BY_ID = Object.fromEntries(ATTACHMENTS.map((a) => [a.id, a]));

export const PERKS = [
  { id: 'double_time', name: 'Double Time', tier: 1, tag: 'MOBILITY', desc: '+6% movement speed and faster reload while moving.' },
  { id: 'scavenger', name: 'Scavenger', tier: 1, tag: 'UTILITY', desc: 'A kill adds one magazine to your reserve ammo and a medkit charge.' },
  { id: 'eod', name: 'E.O.D.', tier: 1, tag: 'SURVIVAL', desc: 'Takes 45% less damage from explosions and fire.' },
  { id: 'ghost', name: 'Ghost', tier: 2, tag: 'STEALTH', desc: 'Moving fast makes enemy bots 30% less accurate against you.' },
  { id: 'quick_fix', name: 'Quick Fix', tier: 2, tag: 'RECOVERY', desc: 'A kill starts health regeneration at once and restores 15 HP.' },
  { id: 'high_alert', name: 'High Alert', tier: 2, tag: 'AWARENESS', desc: 'Your screen pulses amber when a close enemy is alerted.' },
  { id: 'fast_hands', name: 'Fast Hands', tier: 3, tag: 'HANDLING', desc: 'Reload 35% faster.' },
  { id: 'tracker', name: 'Tracker', tier: 3, tag: 'PURSUIT', desc: 'Nearby enemies show on your radar even without a UAV.' },
  { id: 'amped', name: 'Amped', tier: 3, tag: 'TEMPO', desc: 'Weapon swaps and draws are 58% faster.' },
];

export const FIELD_UPGRADES = [
  { id: 'dead_silence', name: 'Dead Silence', tag: 'STEALTH', recharge: 42, duration: 15, desc: 'Silences footsteps for 15s and adds +10% speed. A kill refreshes it.' },
  { id: 'trophy_system', name: 'Trophy System', tag: 'DEFENSE', recharge: 40, duration: 45, desc: 'Blocks incoming explosion damage for 45s (short cooldown between blocks).' },
  { id: 'munitions_box', name: 'Munitions Box', tag: 'SUPPORT', recharge: 48, duration: 0, desc: 'Refills all weapon ammo and adds one medkit charge.' },
  { id: 'tactical_insertion', name: 'Tactical Insertion', tag: 'REINSERT', recharge: 55, duration: 90, desc: 'Marks this spot as your next respawn point in FFA, Domination and Hardpoint.' },
];

export const STREAKS = [
  { id: 'uav', name: 'UAV Recon', short: 'UAV', cost: 3, key: 'F1', duration: 20, desc: 'Shows enemy positions on your radar for 20s.' },
  { id: 'missile', name: 'Cruise Missile', short: 'MISSILE', cost: 5, key: 'F2', duration: 0, desc: 'A strike hits up to 3 enemies near your aim with a 10m blast.' },
  { id: 'sentry', name: 'Sentry Turret', short: 'SENTRY', cost: 7, key: 'F3', duration: 45, desc: 'A twin-barrel turret fires at nearby enemies for 45s.' },
  { id: 'chopper', name: 'Attack Chopper', short: 'CHOPPER', cost: 10, key: 'F4', duration: 40, desc: 'An overwatch helicopter attacks enemies for 40s.' },
];

export const STREAK_BY_ID = Object.fromEntries(STREAKS.map((s) => [s.id, s]));

export const CAMOS = [
  { id: 'factory', name: 'Factory', kills: 0 },
  { id: 'gold', name: 'Gold', kills: 10 },
  { id: 'platinum', name: 'Platinum', kills: 25 },
  { id: 'obsidian', name: 'Obsidian', kills: 50 },
];

export const RANKS = ['Recruit', 'Private', 'Corporal', 'Sergeant', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'Commander', 'Vanguard'];

/* ------------------------------------------------------------------ */
/* Attachments                                                         */
/* ------------------------------------------------------------------ */

export function isAttachmentAllowed(att, weaponId) {
  if (!att) return false;
  if (att.allowed && !att.allowed.includes(weaponId)) return false;
  return true;
}

export function attachmentOptions(weaponId, slot) {
  return ATTACHMENTS.filter((a) => a.slot === slot && isAttachmentAllowed(a, weaponId));
}

/** Keep one attachment per slot, in slot order, only if it fits the weapon. */
export function sanitizeAttachments(weaponId, ids) {
  const chosen = new Map();
  for (const id of Array.isArray(ids) ? ids : []) {
    const att = ATTACHMENT_BY_ID[id];
    if (!att || !isAttachmentAllowed(att, weaponId) || chosen.has(att.slot)) continue;
    chosen.set(att.slot, id);
  }
  return SLOTS.map((slot) => chosen.get(slot)).filter(Boolean);
}

function product(attachments, pick) {
  return attachments.reduce((acc, a) => acc * (pick(a.mods) ?? 1), 1);
}
function sum(attachments, pick) {
  return attachments.reduce((acc, a) => acc + (pick(a.mods) ?? 0), 0);
}

/**
 * Resolve one Nightfall weapon definition plus Vanguard attachments.
 * Returns a plain stat object; the game copies these values onto its weapon defs.
 */
export function resolveWeaponStats(base, weaponId, attachmentIds) {
  const ids = sanitizeAttachments(weaponId, attachmentIds);
  const chosen = ids.map((id) => ATTACHMENT_BY_ID[id]);
  const opticAtt = chosen.find((a) => a.slot === 'optic');
  const zoom = opticAtt?.zoom ?? 1.15;
  const adsMs = Math.max(60, (base.adsMs + sum(chosen, (m) => m.adsMsAdd)) * product(chosen, (m) => m.adsMult));
  const reloadMs = Math.max(600, (base.reloadMs + sum(chosen, (m) => m.reloadMsAdd)) * product(chosen, (m) => m.reloadMult));
  const damageMult = product(chosen, (m) => m.damageMult);
  const rangeMult = product(chosen, (m) => m.rangeMult);
  const velocityMult = product(chosen, (m) => m.velocityMult);
  const minFov = base.minFov ?? 12;
  const adsFov = Math.max(minFov, Math.min(70, base.adsFov * Math.sqrt(1.15 / zoom)));
  return {
    ids,
    attachments: chosen,
    magSize: Math.max(1, Math.round(base.magSize * product(chosen, (m) => m.magMult))),
    reserve: Math.max(1, Math.round(base.reserve * product(chosen, (m) => m.magMult))),
    damage: base.damage * damageMult,
    range: base.range * rangeMult,
    falloffStart: Math.min(base.range * rangeMult, base.falloffStart * rangeMult),
    adsTime: adsMs / 1000,
    reloadTime: reloadMs / 1000,
    hipSpread: base.spread * product(chosen, (m) => m.hipSpreadMult),
    adsSpread: base.adsSpread * product(chosen, (m) => m.adsSpreadMult),
    recoilPitch: base.recoilPitch * product(chosen, (m) => m.recoilVMult),
    recoilYaw: base.recoilYaw * product(chosen, (m) => m.recoilHMult),
    adsFov,
    moveSpeedMult: product(chosen, (m) => m.moveSpeedMult),
    sprintToFireMult: product(chosen, (m) => m.sprintToFireMult),
    muzzleVelocity: (base.muzzleVelocity ?? 800) * velocityMult,
    penetrationBonus: (base.penetrationBonus ?? 0) + sum(chosen, (m) => m.penetrationBonus),
    suppressed: chosen.some((a) => a.mods.suppressed),
    loudnessMult: product(chosen, (m) => m.loudnessMult),
    zoom,
    opticId: opticAtt?.id ?? null,
  };
}

/** Normalized 0..1 bars for the gunsmith UI. */
export function statBars(base, stats) {
  const baseStats = resolveWeaponStats(base, base.id, []);
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const rows = [
    ['DAMAGE', stats.damage, baseStats.damage, (v) => v / 140],
    ['RANGE', stats.range, baseStats.range, (v) => v / 300],
    ['FIRE RATE', base.rpm, base.rpm, (v) => v / 1000],
    ['RECOIL', 1 / (0.004 + stats.recoilPitch + stats.recoilYaw * 0.45), 1 / (0.004 + baseStats.recoilPitch + baseStats.recoilYaw * 0.45), (v) => v / 120],
    ['HANDLING', 1 / stats.adsTime, 1 / baseStats.adsTime, (v) => v * 0.34],
    ['CAPACITY', stats.magSize, baseStats.magSize, (v) => v / 90],
  ];
  return rows.map(([label, raw, rawBase, norm]) => {
    const value = clamp(norm(raw));
    return { label, value, delta: value - clamp(norm(rawBase)) };
  });
}

export function describeMods(att) {
  const parts = [];
  const m = att.mods;
  const pct = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
  if (m.damageMult) parts.push(`${pct(m.damageMult - 1)} damage`);
  if (m.rangeMult) parts.push(`${pct(m.rangeMult - 1)} range`);
  if (m.velocityMult) parts.push(`${pct(m.velocityMult - 1)} velocity`);
  if (m.adsMsAdd) parts.push(`${m.adsMsAdd > 0 ? '+' : ''}${m.adsMsAdd}ms ADS`);
  if (m.reloadMult) parts.push(`${pct(m.reloadMult - 1)} reload`);
  if (m.reloadMsAdd) parts.push(`+${m.reloadMsAdd}ms reload`);
  if (m.recoilVMult) parts.push(`${pct(m.recoilVMult - 1)} vertical recoil`);
  if (m.recoilHMult) parts.push(`${pct(m.recoilHMult - 1)} horizontal recoil`);
  if (m.hipSpreadMult) parts.push(`${pct(m.hipSpreadMult - 1)} hip spread`);
  if (m.adsSpreadMult) parts.push(`${pct(m.adsSpreadMult - 1)} ADS spread`);
  if (m.moveSpeedMult) parts.push(`${pct(m.moveSpeedMult - 1)} move speed`);
  if (m.sprintToFireMult) parts.push(`${pct(m.sprintToFireMult - 1)} sprint-out`);
  if (m.magMult) parts.push(`${pct(m.magMult - 1)} magazine`);
  if (m.suppressed) parts.push('suppressed');
  if (m.penetrationBonus) parts.push(`+${Math.round(m.penetrationBonus * 100)}% wallbang`);
  return parts.join(' · ');
}

export function wallbangRange(penetrationBonus) {
  return 7 + Math.max(0, penetrationBonus) * 40;
}

export function wallbangRetention(penetrationBonus) {
  return Math.max(0.35, Math.min(0.85, 0.45 + Math.max(0, penetrationBonus) * 1.3));
}

/* ------------------------------------------------------------------ */
/* Perks, field upgrades, streaks                                      */
/* ------------------------------------------------------------------ */

export function resolvePerkEffects(perkIds) {
  const has = (id) => perkIds.includes(id);
  const fastHands = has('fast_hands');
  const amped = has('amped');
  return {
    moveSpeedMult: has('double_time') ? 1.06 : 1,
    scavenger: has('scavenger'),
    explosiveResist: has('eod') ? 0.45 : 0,
    ghost: has('ghost'),
    quickFix: has('quick_fix'),
    highAlert: has('high_alert'),
    fastHands,
    reloadMult: fastHands ? 0.65 : 1,
    tracker: has('tracker'),
    amped,
    drawTimeMult: amped ? 0.42 : fastHands ? 0.7 : 1,
  };
}

export function normalizePerks(raw) {
  const out = {};
  for (const tier of [1, 2, 3]) {
    const allowed = PERKS.filter((p) => p.tier === tier);
    const pick = allowed.find((p) => p.id === raw?.[tier]) || allowed[0];
    out[tier] = pick.id;
  }
  return out;
}

export function nextStreak(kills) {
  return STREAKS.find((s) => kills < s.cost) || null;
}

export function streakProgress(kills, def) {
  const prev = STREAKS.filter((s) => s.cost < def.cost).reduce((m, s) => Math.max(m, s.cost), 0);
  if (kills >= def.cost) return 1;
  return Math.max(0, Math.min(1, (kills - prev) / (def.cost - prev)));
}

/* ------------------------------------------------------------------ */
/* Profile and progression                                             */
/* ------------------------------------------------------------------ */

export function defaultProfile() {
  return {
    version: 1,
    name: PLAYER_NAME,
    createdAt: Date.now(),
    xp: 0,
    kills: 0,
    headshots: 0,
    matches: 0,
    wins: 0,
    bestStreak: 0,
    playSeconds: 0,
    weaponKills: {},
    gunsmith: { m4: ['optic_reflex', 'muzzle_compensator', 'under_merc'] },
    perks: normalizePerks({}),
    fieldUpgrade: 'dead_silence',
    camos: {},
  };
}

export function normalizeProfile(raw) {
  const base = defaultProfile();
  if (!raw || typeof raw !== 'object') return base;
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const p = {
    ...base,
    ...raw,
    version: 1,
    name: PLAYER_NAME,
    createdAt: Number(raw.createdAt) || base.createdAt,
    xp: num(raw.xp),
    kills: num(raw.kills),
    headshots: num(raw.headshots),
    matches: num(raw.matches),
    wins: num(raw.wins),
    bestStreak: num(raw.bestStreak),
    playSeconds: num(raw.playSeconds),
    weaponKills: {},
    gunsmith: {},
    perks: normalizePerks(raw.perks),
    fieldUpgrade: FIELD_UPGRADES.some((f) => f.id === raw.fieldUpgrade) ? raw.fieldUpgrade : base.fieldUpgrade,
    camos: {},
  };
  if (raw.weaponKills && typeof raw.weaponKills === 'object') {
    for (const id of Object.keys(WEAPON_META)) p.weaponKills[id] = num(raw.weaponKills[id]);
  }
  if (raw.gunsmith && typeof raw.gunsmith === 'object') {
    for (const id of Object.keys(WEAPON_META)) {
      if (Array.isArray(raw.gunsmith[id])) p.gunsmith[id] = sanitizeAttachments(id, raw.gunsmith[id]);
      else if (id === 'm4') p.gunsmith[id] = sanitizeAttachments(id, base.gunsmith.m4);
    }
  } else {
    p.gunsmith.m4 = sanitizeAttachments('m4', base.gunsmith.m4);
  }
  if (raw.camos && typeof raw.camos === 'object') {
    for (const id of Object.keys(WEAPON_META)) {
      const camo = CAMOS.find((c) => c.id === raw.camos[id]);
      if (camo && p.weaponKills[id] >= camo.kills) p.camos[id] = camo.id;
    }
  }
  return p;
}

export function loadProfile(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(PROFILE_KEY) || 'null');
    return normalizeProfile(raw);
  } catch {
    return defaultProfile();
  }
}

export function saveProfile(profile, storage = globalThis.localStorage) {
  try {
    storage?.setItem(PROFILE_KEY, JSON.stringify(normalizeProfile(profile)));
    return true;
  } catch {
    return false;
  }
}

export function rankInfo(xp) {
  const step = 1000;
  const level = Math.min(100, 1 + Math.floor(xp / step));
  const name = RANKS[Math.min(RANKS.length - 1, Math.floor((level - 1) / 3))];
  const into = xp % step;
  return { level, name, into, needed: step, progress: into / step, nextAt: xp + (step - into) };
}

export function unlockedCamos(weaponKills) {
  return CAMOS.map((c) => ({ ...c, unlocked: weaponKills >= c.kills }));
}

export function addKillXp(profile, { headshot = false, weaponId = null, streak = 0 } = {}) {
  const p = normalizeProfile(profile);
  p.kills += 1;
  if (headshot) p.headshots += 1;
  const gained = 100 + (headshot ? 50 : 0);
  p.xp += gained;
  p.bestStreak = Math.max(p.bestStreak, streak);
  if (weaponId && WEAPON_META[weaponId]) p.weaponKills[weaponId] = (p.weaponKills[weaponId] || 0) + 1;
  return { profile: p, gained };
}

export function finishMatchProfile(profile, { won = false, playerScore = 0, enemyScore = 0, mode = 'ffa', seconds = 0 } = {}) {
  const p = normalizeProfile(profile);
  p.matches += 1;
  if (won) p.wins += 1;
  p.playSeconds += Math.max(0, Math.floor(seconds));
  const gained = won ? 500 : 100;
  p.xp += gained;
  return { profile: p, gained };
}

export function aggregateOnStats(highscores, mikuUnlocked = false) {
  const out = { records: 0, bestScore: 0, bestRound: 0, mapsPlayed: 0, mikuUnlocked: !!mikuUnlocked };
  if (!highscores || typeof highscores !== 'object') return out;
  for (const mapId of Object.keys(highscores)) {
    const modes = highscores[mapId];
    if (!modes || typeof modes !== 'object') continue;
    let has = false;
    for (const mode of Object.keys(modes)) {
      const r = modes[mode];
      const round = Number(r?.round) || 0;
      const score = Number(r?.score) || 0;
      if (round > 0 || score > 0) out.records += 1;
      if (round > 0 || score > 0) has = true;
      out.bestRound = Math.max(out.bestRound, round);
      out.bestScore = Math.max(out.bestScore, score);
    }
    if (has) out.mapsPlayed += 1;
  }
  return out;
}
