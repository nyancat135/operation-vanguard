export type WeaponClass = 'ar' | 'br' | 'smg' | 'shotgun' | 'sniper' | 'pistol';
export type FireMode = 'auto' | 'semi' | 'burst' | 'pump' | 'bolt';
export type AttachmentSlot = 'optic' | 'muzzle' | 'barrel' | 'underbarrel' | 'magazine';
export type OpticType = 'iron' | 'reflex' | 'holo' | 'acog' | 'sniper';

export interface OpticSpec {
  type: OpticType;
  zoom: number;
  color: number;
  label: string;
}

export interface WeaponDefinition {
  id: string;
  name: string;
  shortName: string;
  className: string;
  cls: WeaponClass;
  slot: 'primary' | 'secondary';
  fireModes: FireMode[];
  burstCount: number;
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  damage: { head: number; chest: number; limb: number };
  pellets: number;
  adsMs: number;
  reloadMs: number;
  swapMs: number;
  hipSpread: number; // degrees
  adsSpread: number; // degrees
  recoilV: number; // degrees per shot
  recoilH: number; // degrees per shot
  muzzleVelocity: number;
  range: number; // meters before falloff
  moveSpeedMult: number;
  penetrationBonus: number;
  bodyColor: number;
  accentColor: number;
  description: string;
}

export interface StatModifiers {
  damageMult?: number;
  rangeMult?: number;
  velocityMult?: number;
  adsMsAdd?: number;
  adsMult?: number;
  recoilVMult?: number;
  recoilHMult?: number;
  hipSpreadMult?: number;
  adsSpreadMult?: number;
  moveSpeedMult?: number;
  magMult?: number;
  reloadMult?: number;
  reloadMsAdd?: number;
  sprintToFireMult?: number;
  penetrationBonus?: number;
  suppressed?: boolean;
  loudnessMult?: number;
  pelletsAdd?: number;
}

export interface AttachmentDef {
  id: string;
  name: string;
  shortName: string;
  slot: AttachmentSlot;
  description: string;
  mods: StatModifiers;
  optic?: OpticSpec;
  allowedClasses?: WeaponClass[];
}

export interface ResolvedWeaponStats {
  def: WeaponDefinition;
  id: string;
  name: string;
  shortName: string;
  className: string;
  slot: 'primary' | 'secondary';
  fireModes: FireMode[];
  burstCount: number;
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  damage: { head: number; chest: number; limb: number };
  pellets: number;
  adsMs: number;
  reloadMs: number;
  swapMs: number;
  hipSpread: number;
  adsSpread: number;
  recoilV: number;
  recoilH: number;
  muzzleVelocity: number;
  range: number;
  moveSpeedMult: number;
  sprintToFireMult: number;
  penetrationBonus: number;
  suppressed: boolean;
  loudnessMult: number;
  optic: OpticSpec;
  zoom: number;
  attachments: AttachmentDef[];
  attachmentIds: string[];
}

export const IRON_OPTIC: OpticSpec = { type: 'iron', zoom: 1.15, color: 0xff5a3c, label: 'IRON' };

export const WEAPON_ORDER = [
  'm4a1', 'ak74m', 'scarh', 'mp5k', 'vector45', 'r870', 'mcpr300', 'x12',
] as const;

export const WEAPONS: Record<string, WeaponDefinition> = {
  m4a1: {
    id: 'm4a1', name: 'M4A1-S "Vanguard"', shortName: 'M4A1-S', className: 'Assault Rifle', cls: 'ar',
    slot: 'primary', fireModes: ['auto', 'semi'], burstCount: 3, rpm: 760, magSize: 30, reserveAmmo: 120,
    damage: { head: 56, chest: 32, limb: 26 }, pellets: 1, adsMs: 210, reloadMs: 2250, swapMs: 420,
    hipSpread: 1.45, adsSpread: 0.09, recoilV: 0.62, recoilH: 0.36, muzzleVelocity: 900, range: 62,
    moveSpeedMult: 1.0, penetrationBonus: 0, bodyColor: 0x23272b, accentColor: 0x6d7e88,
    description: 'Balanced 5.56 carbine. Razor-flat recoil and a fast 760 RPM cycle.',
  },
  ak74m: {
    id: 'ak74m', name: 'AK-74M "Kastov"', shortName: 'KASTOV', className: 'Assault Rifle', cls: 'ar',
    slot: 'primary', fireModes: ['auto', 'semi'], burstCount: 3, rpm: 620, magSize: 30, reserveAmmo: 120,
    damage: { head: 68, chest: 38, limb: 30 }, pellets: 1, adsMs: 240, reloadMs: 2500, swapMs: 460,
    hipSpread: 1.6, adsSpread: 0.11, recoilV: 0.92, recoilH: 0.48, muzzleVelocity: 880, range: 58,
    moveSpeedMult: 0.97, penetrationBonus: 0.05, bodyColor: 0x2a2520, accentColor: 0x8a5a2e,
    description: 'Hard-hitting 5.45 rifle with heavy vertical kick and excellent wall penetration.',
  },
  scarh: {
    id: 'scarh', name: 'SCAR-H "Heavy"', shortName: 'SCAR-H', className: 'Battle Rifle', cls: 'br',
    slot: 'primary', fireModes: ['auto', 'semi'], burstCount: 2, rpm: 540, magSize: 20, reserveAmmo: 80,
    damage: { head: 82, chest: 46, limb: 36 }, pellets: 1, adsMs: 270, reloadMs: 2450, swapMs: 480,
    hipSpread: 1.65, adsSpread: 0.085, recoilV: 1.05, recoilH: 0.42, muzzleVelocity: 920, range: 74,
    moveSpeedMult: 0.94, penetrationBonus: 0.08, bodyColor: 0x4a4434, accentColor: 0x6a6a5a,
    description: '7.62 battle rifle. Three-shot potential at range and strong material punch.',
  },
  mp5k: {
    id: 'mp5k', name: 'MP5-K "Specter"', shortName: 'SPECTER', className: 'SMG', cls: 'smg',
    slot: 'primary', fireModes: ['auto', 'burst'], burstCount: 3, rpm: 890, magSize: 35, reserveAmmo: 140,
    damage: { head: 44, chest: 27, limb: 21 }, pellets: 1, adsMs: 145, reloadMs: 2000, swapMs: 340,
    hipSpread: 1.15, adsSpread: 0.14, recoilV: 0.42, recoilH: 0.28, muzzleVelocity: 760, range: 34,
    moveSpeedMult: 1.05, penetrationBonus: 0, bodyColor: 0x1c1f22, accentColor: 0x3f4a44,
    description: 'Fast-handling close-range SMG with a surgical 3-round burst mode.',
  },
  vector45: {
    id: 'vector45', name: 'Vector-45 "Viper"', shortName: 'VIPER', className: 'SMG', cls: 'smg',
    slot: 'primary', fireModes: ['auto', 'burst'], burstCount: 2, rpm: 1080, magSize: 25, reserveAmmo: 125,
    damage: { head: 39, chest: 24, limb: 19 }, pellets: 1, adsMs: 135, reloadMs: 2050, swapMs: 320,
    hipSpread: 1.05, adsSpread: 0.16, recoilV: 0.34, recoilH: 0.24, muzzleVelocity: 780, range: 28,
    moveSpeedMult: 1.07, penetrationBonus: 0, bodyColor: 0x17191d, accentColor: 0x9a2f2f,
    description: '1080 RPM shredder. A 2-round hyperburst deletes anything inside 15 meters.',
  },
  r870: {
    id: 'r870', name: 'R870 "Breacher"', shortName: 'BREACHER', className: 'Pump Shotgun', cls: 'shotgun',
    slot: 'primary', fireModes: ['pump'], burstCount: 1, rpm: 78, magSize: 8, reserveAmmo: 32,
    damage: { head: 24, chest: 16, limb: 12 }, pellets: 8, adsMs: 190, reloadMs: 3000, swapMs: 480,
    hipSpread: 4.3, adsSpread: 3.4, recoilV: 1.55, recoilH: 0.7, muzzleVelocity: 420, range: 16,
    moveSpeedMult: 0.96, penetrationBonus: 0, bodyColor: 0x30261d, accentColor: 0x7c5a3a,
    description: '8-pellet pump action. Devastating in doorways, coin-flip at range.',
  },
  mcpr300: {
    id: 'mcpr300', name: 'MCPR-300 "Longbow"', shortName: 'LONGBOW', className: 'Sniper Rifle', cls: 'sniper',
    slot: 'primary', fireModes: ['bolt'], burstCount: 1, rpm: 46, magSize: 5, reserveAmmo: 25,
    damage: { head: 220, chest: 115, limb: 85 }, pellets: 1, adsMs: 360, reloadMs: 3200, swapMs: 560,
    hipSpread: 3.4, adsSpread: 0.02, recoilV: 2.2, recoilH: 0.6, muzzleVelocity: 950, range: 140,
    moveSpeedMult: 0.88, penetrationBonus: 0.15, bodyColor: 0x202521, accentColor: 0x4d5b45,
    description: 'Bolt-action .300 magnum. One shot, one kill — hold Shift while scoped to steady.',
  },
  x12: {
    id: 'x12', name: 'X12 "Sidewinder"', shortName: 'X12', className: 'Sidearm', cls: 'pistol',
    slot: 'secondary', fireModes: ['semi'], burstCount: 1, rpm: 460, magSize: 15, reserveAmmo: 60,
    damage: { head: 64, chest: 38, limb: 28 }, pellets: 1, adsMs: 115, reloadMs: 1600, swapMs: 260,
    hipSpread: 1.3, adsSpread: 0.18, recoilV: 0.55, recoilH: 0.3, muzzleVelocity: 720, range: 36,
    moveSpeedMult: 1.05, penetrationBonus: 0, bodyColor: 0x202327, accentColor: 0x555e66,
    description: 'Reliable semi-auto sidearm. Snaps up fast when your primary runs dry.',
  },
};

export const ATTACHMENT_SLOTS: AttachmentSlot[] = ['optic', 'muzzle', 'barrel', 'underbarrel', 'magazine'];

export const ATTACHMENT_SLOT_LABELS: Record<AttachmentSlot, string> = {
  optic: 'OPTIC',
  muzzle: 'MUZZLE',
  barrel: 'BARREL',
  underbarrel: 'UNDERBARREL',
  magazine: 'MAGAZINE',
};

export const ATTACHMENTS: AttachmentDef[] = [
  // Optics (5)
  {
    id: 'optic_iron', name: 'Iron Sights', shortName: 'IRON', slot: 'optic',
    description: 'Factory flip-up sights. Fastest ADS alignment.',
    mods: { adsMsAdd: -15 }, optic: { type: 'iron', zoom: 1.15, color: 0xff6a3c, label: 'IRON' },
  },
  {
    id: 'optic_reflex', name: 'Cronen Mini Reflex', shortName: 'MINI REFLEX', slot: 'optic',
    description: '1.25x clean red dot with a parallax-corrected lens.',
    mods: { adsMsAdd: 10 }, optic: { type: 'reflex', zoom: 1.25, color: 0xff2222, label: '1.25x REFLEX' },
  },
  {
    id: 'optic_holo', name: 'Holo-Sight EOTech', shortName: 'HOLO', slot: 'optic',
    description: '1.4x holographic ring reticle. Wide, fast sight picture.',
    mods: { adsMsAdd: 18 }, optic: { type: 'holo', zoom: 1.4, color: 0xff4a22, label: '1.4x HOLO' },
  },
  {
    id: 'optic_acog', name: 'ACOG 3.5x Prism', shortName: 'ACOG 3.5x', slot: 'optic',
    description: '3.5x etched prism scope. Better vertical control at range.',
    mods: { adsMsAdd: 32, recoilVMult: 0.94, adsSpreadMult: 0.85 },
    optic: { type: 'acog', zoom: 3.5, color: 0xff2a1a, label: '3.5x ACOG' },
  },
  {
    id: 'optic_sniper', name: 'Variable Sniper Scope 4x–8x', shortName: 'SNIPER 5x', slot: 'optic',
    description: 'High-magnification optic. Hold Shift to steady your breath.',
    mods: { adsMsAdd: 45, hipSpreadMult: 1.15, adsSpreadMult: 0.7 },
    optic: { type: 'sniper', zoom: 5.0, color: 0xff1a1a, label: '5x SCOPE' },
  },
  // Muzzles (6)
  {
    id: 'muzzle_suppressor', name: 'Monolithic Suppressor', shortName: 'MONOLITHIC', slot: 'muzzle',
    description: 'Hides your red dot from enemy radar, +12% range, +20ms ADS.',
    mods: { suppressed: true, loudnessMult: 0.34, rangeMult: 1.12, velocityMult: 1.05, adsMsAdd: 20 },
  },
  {
    id: 'muzzle_compensator', name: 'Compensator', shortName: 'COMPENSATOR', slot: 'muzzle',
    description: 'Ported muzzle brake. -22% vertical recoil.',
    mods: { recoilVMult: 0.78, adsMsAdd: 5 },
  },
  {
    id: 'muzzle_brake', name: 'Muzzle Brake', shortName: 'BRAKE', slot: 'muzzle',
    description: 'Lateral vents. -20% horizontal bounce, slight vertical kick.',
    mods: { recoilHMult: 0.80, recoilVMult: 1.06, adsMsAdd: 5 },
  },
  {
    id: 'muzzle_tactical_supp', name: 'Tactical Suppressor', shortName: 'TACTICAL SUPP', slot: 'muzzle',
    description: 'Compact can. Lowers radar signature with a smaller handling cost.',
    mods: { suppressed: true, loudnessMult: 0.42, rangeMult: 1.04, adsMsAdd: 12 },
  },
  {
    id: 'muzzle_flash_hider', name: 'Flash Hider', shortName: 'FLASH HIDER', slot: 'muzzle',
    description: 'Tames muzzle flash and tightens the recoil pattern by 8%.',
    mods: { recoilHMult: 0.9, recoilVMult: 0.92, adsMsAdd: 2 },
  },
  {
    id: 'muzzle_breacher', name: 'Breacher Choke', shortName: 'BREACHER CHOKE', slot: 'muzzle',
    description: 'Tightens pellet spread by 18% at the cost of extra kick.',
    mods: { hipSpreadMult: 0.82, adsSpreadMult: 0.9, recoilVMult: 1.08 },
    allowedClasses: ['shotgun'],
  },
  // Barrels (4)
  {
    id: 'barrel_marksman', name: '16.5" Marksman Barrel', shortName: 'MARKSMAN 16.5"', slot: 'barrel',
    description: '+25% bullet velocity and range, -5% movement speed.',
    mods: { velocityMult: 1.25, rangeMult: 1.25, moveSpeedMult: 0.95, adsMsAdd: 15 },
  },
  {
    id: 'barrel_cqb', name: '10.5" CQB Commando Barrel', shortName: 'CQB 10.5"', slot: 'barrel',
    description: '-30ms ADS, +8% sprint-to-fire speed, slightly shorter range.',
    mods: { adsMsAdd: -30, sprintToFireMult: 0.92, rangeMult: 0.88, velocityMult: 0.9, hipSpreadMult: 1.08 },
  },
  {
    id: 'barrel_heavy', name: '20" Heavy Match Barrel', shortName: 'HEAVY 20"', slot: 'barrel',
    description: '+18% velocity, +20% range, -10% vertical recoil, heavier handling.',
    mods: { velocityMult: 1.18, rangeMult: 1.2, adsMsAdd: 22, recoilVMult: 0.9, moveSpeedMult: 0.94 },
  },
  {
    id: 'barrel_light', name: '14" Lightweight Barrel', shortName: 'LIGHT 14"', slot: 'barrel',
    description: 'Fast handling and +4% movement speed, less stable horizontally.',
    mods: { adsMsAdd: -18, moveSpeedMult: 1.04, hipSpreadMult: 1.05, recoilHMult: 1.08, rangeMult: 0.93 },
  },
  // Underbarrels (4)
  {
    id: 'under_merc', name: 'Merc Foregrip', shortName: 'MERC GRIP', slot: 'underbarrel',
    description: '-18% hip-fire spread and improved vertical control.',
    mods: { hipSpreadMult: 0.82, recoilVMult: 0.88, adsMsAdd: 10 },
  },
  {
    id: 'under_angled', name: 'Angled Commando Grip', shortName: 'ANGLED GRIP', slot: 'underbarrel',
    description: '-15ms ADS and -15% horizontal recoil.',
    mods: { adsMsAdd: -15, recoilHMult: 0.85, adsSpreadMult: 0.9 },
  },
  {
    id: 'under_vertical', name: 'Vertical Foregrip', shortName: 'VERTICAL GRIP', slot: 'underbarrel',
    description: '-16% vertical recoil for sustained automatic fire.',
    mods: { recoilVMult: 0.84, moveSpeedMult: 0.98 },
  },
  {
    id: 'under_rubber', name: 'Rubberized Grip', shortName: 'RUBBER GRIP', slot: 'underbarrel',
    description: 'Faster sprint-to-fire and tighter ADS spread.',
    mods: { recoilHMult: 0.86, sprintToFireMult: 0.93, adsSpreadMult: 0.9 },
  },
  // Magazines (5)
  {
    id: 'mag_extended', name: '45-Round Extended Mag', shortName: 'EXTENDED', slot: 'magazine',
    description: '+50% magazine capacity at the cost of +180ms reload time.',
    mods: { magMult: 1.5, reloadMsAdd: 180 },
  },
  {
    id: 'mag_fast', name: 'Fast-Mag Tape', shortName: 'FAST MAG', slot: 'magazine',
    description: '-28% reload duration with a quick flip-mag reload.',
    mods: { reloadMult: 0.72 },
  },
  {
    id: 'mag_drum', name: '60-Round Drum', shortName: 'DRUM', slot: 'magazine',
    description: 'Doubles magazine capacity. Heavy, slow to reload, slower to handle.',
    mods: { magMult: 2.0, reloadMsAdd: 320, moveSpeedMult: 0.97, adsMsAdd: 15 },
  },
  {
    id: 'mag_light', name: 'Lightweight Mag', shortName: 'LIGHT MAG', slot: 'magazine',
    description: 'Quick-swap polymer magazine: -14% reload, -8ms ADS, -15% capacity.',
    mods: { reloadMult: 0.86, adsMsAdd: -8, magMult: 0.85 },
  },
  {
    id: 'mag_ap', name: 'Armor-Piercing Rounds', shortName: 'AP ROUNDS', slot: 'magazine',
    description: '+8% damage and much stronger wall penetration.',
    mods: { damageMult: 1.08, velocityMult: 1.12, recoilVMult: 1.06, penetrationBonus: 0.12 },
  },
];

export const ATTACHMENT_BY_ID: Record<string, AttachmentDef> = Object.fromEntries(
  ATTACHMENTS.map((a) => [a.id, a]),
);

export type EquipmentId = 'frag' | 'semtex' | 'knife' | 'flash' | 'smoke' | 'stim';

export interface EquipmentDef {
  id: EquipmentId;
  name: string;
  slot: 'lethal' | 'tactical';
  description: string;
  fuse: number;
  maxCarry: number;
  action: 'cook' | 'throw' | 'instant';
}

export const EQUIPMENT: Record<EquipmentId, EquipmentDef> = {
  frag: {
    id: 'frag', name: 'M67 Frag Grenade', slot: 'lethal',
    description: '4.0s cookable fuse. 185 max shrapnel damage tapering to 20 at 8.5m.',
    fuse: 4.0, maxCarry: 2, action: 'cook',
  },
  semtex: {
    id: 'semtex', name: 'Semtex Sticky Grenade', slot: 'lethal',
    description: 'Sticks to walls, floors, and enemies. 2.5s fuse with a warning beep.',
    fuse: 2.5, maxCarry: 2, action: 'throw',
  },
  knife: {
    id: 'knife', name: 'Throwing Knife', slot: 'lethal',
    description: 'Instant 150 damage lethal on any hit. Retrievable from the world.',
    fuse: 0, maxCarry: 1, action: 'throw',
  },
  flash: {
    id: 'flash', name: 'M84 Flashbang', slot: 'tactical',
    description: 'Blinds enemies looking at the detonation within 14m for up to 2.8s.',
    fuse: 1.6, maxCarry: 2, action: 'throw',
  },
  smoke: {
    id: 'smoke', name: 'M18 Smoke Grenade', slot: 'tactical',
    description: 'Dense 10m smoke screen for 16 seconds. Breaks enemy line of sight.',
    fuse: 1.4, maxCarry: 2, action: 'throw',
  },
  stim: {
    id: 'stim', name: 'Stim Shot', slot: 'tactical',
    description: 'Instant injection: restores full health and refreshes Tactical Sprint.',
    fuse: 0, maxCarry: 2, action: 'instant',
  },
};

export const LETHAL_IDS: EquipmentId[] = ['frag', 'semtex', 'knife'];
export const TACTICAL_IDS: EquipmentId[] = ['flash', 'smoke', 'stim'];

export const CAMO_IDS = ['factory', 'gold', 'platinum', 'obsidian'] as const;
export type CamoId = (typeof CAMO_IDS)[number];

export const CAMO_INFO: Record<CamoId, { name: string; kills: number; body: number; accent: number; metalness: number; roughness: number; emissive?: number }> = {
  factory: { name: 'Factory', kills: 0, body: 0xffffff, accent: 0xffffff, metalness: 1, roughness: 1 },
  gold: { name: 'Gold', kills: 10, body: 0xffc24a, accent: 0xffdf8a, metalness: 1.4, roughness: 0.28, emissive: 0x221100 },
  platinum: { name: 'Platinum', kills: 25, body: 0xd8e2e8, accent: 0xf4fbff, metalness: 1.5, roughness: 0.22, emissive: 0x0a1218 },
  obsidian: { name: 'Obsidian', kills: 50, body: 0x14161c, accent: 0x8b5cf6, metalness: 1.3, roughness: 0.2, emissive: 0x160a2e },
};
