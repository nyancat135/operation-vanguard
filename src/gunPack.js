/*
 * Quaternius 50+ LowPoly Guns (CC0 1.0) -> Operation Nightfall weapon definitions.
 * The pack has 40 guns (pistols, revolvers, SMGs, shotguns, assault rifles, carbines,
 * bullpups and sniper rifles) plus attachments. The Gun Game mode walks through all
 * 40 guns in the order of GG_LIST below.
 */

// Material names inside the pack GLBs -> shared PBR gun materials (see gunKit.js getGunMats).
export const PACK_MAT_KEYS = {
  Metal: 'gunmetal', DarkMetal: 'darkSteel', LightMetal: 'steel', LightMetal2: 'steel', Grey: 'greySteel',
  Black: 'black', Black2: 'black', DarkWood: 'woodDark', Wood: 'wood', Glass: 'lensBlue', Green: 'olive',
  Main: 'gunmetal', MainDark: 'darkSteel', MainLight: 'steel',
};

// Scope attachment -> [scope overlay class, HUD tag]
export const PACK_SCOPE_KINDS = {
  'scope-1': ['acog', '2.5× PRISM'],
  'scope-2': ['pso', '4× PSO'],
  'scope-3': ['sniper', '8× SCOPE'],
  builtin: ['sniper', '8× SCOPE'],
};
const SCOPE_FOV = { acog: 34, pso: 32, sniper: 17 };

/* Per-category feel. Positions are in gun space: barrel along -Z, origin on the bore line at the grip. */
const CAT = {
  pistol: {
    mode: 'SEMI', magSize: 15, reserve: 45, rpm: 420, damage: 32, pellets: 1, spread: 0.95, adsSpread: 0.26,
    reloadTime: 1.45, range: 95, falloffStart: 14, recoilPitch: 0.0125, recoilYaw: 0.0048, cycleTime: 0.12, shake: 0.2,
    viewPos: [0.125, -0.135, -0.48], adsZ: -0.38, viewScale: 0.95,
    rightHand: [0.0, -0.105, 0.055], leftHand: [-0.024, -0.125, 0.012],
    sound: 'pistol', tracer: 0xffe0a0, muzzleScale: 0.7,
  },
  revolver: {
    mode: 'SEMI', magSize: 6, reserve: 24, rpm: 230, damage: 64, pellets: 1, spread: 1.05, adsSpread: 0.2,
    reloadTime: 2.2, range: 115, falloffStart: 18, recoilPitch: 0.03, recoilYaw: 0.009, cycleTime: 0.2, shake: 0.46,
    viewPos: [0.125, -0.135, -0.48], adsZ: -0.38, viewScale: 0.95,
    rightHand: [0.0, -0.105, 0.055], leftHand: [-0.024, -0.125, 0.012],
    sound: 'revolver', tracer: 0xffd890, muzzleScale: 0.85,
  },
  smg: {
    mode: 'AUTO', magSize: 30, reserve: 90, rpm: 820, damage: 23, pellets: 1, spread: 1.05, adsSpread: 0.35,
    reloadTime: 1.7, range: 105, falloffStart: 16, recoilPitch: 0.0075, recoilYaw: 0.0038, cycleTime: 0.1, shake: 0.16,
    viewPos: [0.155, -0.16, -0.46], adsZ: -0.39, viewScale: 0.92,
    rightHand: [0.0, -0.125, 0.04], leftHand: [0.0, -0.055, -0.20],
    sound: 'mp5', tracer: 0xffe09a, muzzleScale: 0.8,
  },
  shotgun: {
    mode: 'PUMP', magSize: 6, reserve: 24, rpm: 70, damage: 15, pellets: 8, spread: 4.6, adsSpread: 3.2,
    reloadTime: 2.5, range: 52, falloffStart: 8, recoilPitch: 0.034, recoilYaw: 0.009, cycleTime: 0.55, shake: 0.6,
    viewPos: [0.175, -0.18, -0.50], adsZ: -0.44, viewScale: 0.9,
    rightHand: [0.0, -0.12, 0.055], leftHand: [0.0, -0.06, -0.34],
    sound: 'spas', tracer: 0xffd9a0, muzzleScale: 1.4,
  },
  rifle: {
    mode: 'AUTO', magSize: 30, reserve: 90, rpm: 620, damage: 36, pellets: 1, spread: 1.35, adsSpread: 0.28,
    reloadTime: 2.1, range: 145, falloffStart: 28, recoilPitch: 0.0155, recoilYaw: 0.006, cycleTime: 0.14, shake: 0.3,
    viewPos: [0.165, -0.175, -0.48], adsZ: -0.41, viewScale: 0.92,
    rightHand: [0.0, -0.12, 0.05], leftHand: [0.0, -0.07, -0.27],
    sound: 'ak', tracer: 0xffc46a, muzzleScale: 1.05,
  },
  carbine: {
    mode: 'AUTO', magSize: 30, reserve: 90, rpm: 720, damage: 32, pellets: 1, spread: 1.15, adsSpread: 0.22,
    reloadTime: 1.9, range: 150, falloffStart: 30, recoilPitch: 0.0105, recoilYaw: 0.0042, cycleTime: 0.12, shake: 0.22,
    viewPos: [0.165, -0.175, -0.47], adsZ: -0.40, viewScale: 0.92,
    rightHand: [0.0, -0.12, 0.05], leftHand: [0.0, -0.07, -0.27],
    sound: 'm4', tracer: 0xffd27a, muzzleScale: 1.0,
  },
  bullpup: {
    mode: 'AUTO', magSize: 30, reserve: 90, rpm: 680, damage: 35, pellets: 1, spread: 1.25, adsSpread: 0.24,
    reloadTime: 2.05, range: 148, falloffStart: 30, recoilPitch: 0.0125, recoilYaw: 0.005, cycleTime: 0.13, shake: 0.26,
    viewPos: [0.16, -0.175, -0.46], adsZ: -0.40, viewScale: 0.9,
    rightHand: [0.0, -0.125, 0.06], leftHand: [0.0, -0.065, -0.25],
    sound: 'm4', tracer: 0xffd27a, muzzleScale: 1.05,
  },
  sniper: {
    mode: 'BOLT', magSize: 5, reserve: 15, rpm: 46, damage: 120, pellets: 1, spread: 8.5, adsSpread: 0.02,
    reloadTime: 2.8, range: 260, falloffStart: 80, recoilPitch: 0.045, recoilYaw: 0.007, cycleTime: 0.8, shake: 0.7,
    viewPos: [0.175, -0.185, -0.52], adsZ: -0.46, viewScale: 0.86,
    rightHand: [0.0, -0.115, 0.055], leftHand: [0.0, -0.055, -0.30],
    sound: 'sniper', tracer: 0xfff0c0, muzzleScale: 1.6,
  },
};

/* The Gun Game ladder: all 40 guns, easiest to hardest. `sc` attaches one of the pack scopes
 * and `p` picks the 00amza Weapons Pack Lowpoly Pro (CC BY 4.0) model used for the gun.
 * ('builtin' = the sniper rifle already has a scope in its mesh). `t` overrides a few stats. */
export const GG_LIST = [
  { m: 'pistol-1', c: 'pistol', n: 'PISTOL 1', s: 'PISTOL 1' , p: 'ThirdPersonM9' },
  { m: 'pistol-2', c: 'pistol', n: 'PISTOL 2', s: 'PISTOL 2', t: { rpm: 460 } , p: 'ThirdPersonG18' },
  { m: 'pistol-3', c: 'pistol', n: 'PISTOL 3', s: 'PISTOL 3', t: { damage: 35, magSize: 13, reserve: 39 } , p: 'ThirdPersonM1917' },
  { m: 'pistol-4', c: 'pistol', n: 'PISTOL 4', s: 'PISTOL 4', t: { damage: 38, rpm: 380 } , p: 'ThirdPersonDesertEagle' },
  { m: 'pistol-5', c: 'pistol', n: 'PISTOL 5', s: 'PISTOL 5', t: { magSize: 18, reserve: 54, rpm: 480 } , p: 'ThirdPersonM9' },
  { m: 'pistol-6', c: 'pistol', n: 'PISTOL 6', s: 'PISTOL 6', t: { damage: 40, rpm: 400, range: 110 } , p: 'ThirdPersonDesertEagle' },
  { m: 'revolver-1', c: 'revolver', n: 'REVOLVER 1', s: 'REVOLVER 1' , p: 'ThirdPersonM1873' },
  { m: 'revolver-2', c: 'revolver', n: 'REVOLVER 2', s: 'REVOLVER 2', t: { damage: 72, rpm: 200 } , p: 'ThirdPersonM1917' },
  { m: 'revolver-3', c: 'revolver', n: 'REVOLVER 3', s: 'REVOLVER 3', t: { magSize: 7, reserve: 28 } , p: 'ThirdPersonM1873' },
  { m: 'revolver-4', c: 'revolver', n: 'REVOLVER 4', s: 'REVOLVER 4', t: { rpm: 280, damage: 58, reloadTime: 1.9 } , p: 'ThirdPersonM1917' },
  { m: 'revolver-5', c: 'revolver', n: 'REVOLVER 5', s: 'REVOLVER 5', t: { damage: 80, rpm: 190, range: 130 } , p: 'ThirdPersonM1873' },
  { m: 'submachinegun-1', c: 'smg', n: 'SMG 1', s: 'SMG 1' , p: 'ThirdPersonMiniUzi' },
  { m: 'submachinegun-2', c: 'smg', n: 'SMG 2', s: 'SMG 2', t: { rpm: 900, damage: 21 } , p: 'ThirdPersonMiniUzi' },
  { m: 'submachinegun-3', c: 'smg', n: 'SMG 3', s: 'SMG 3', t: { rpm: 760, damage: 26 } , p: 'ThirdPersonMiniUzi' },
  { m: 'submachinegun-4', c: 'smg', n: 'SMG 4', s: 'SMG 4', t: { rpm: 950, magSize: 25, reserve: 75 } , p: 'ThirdPersonMiniUzi' },
  { m: 'submachinegun-5', c: 'smg', n: 'SMG 5', s: 'SMG 5', t: { magSize: 35, reserve: 105, range: 115 } , p: 'ThirdPersonMiniUzi' },
  { m: 'shotgun-1', c: 'shotgun', n: 'SHOTGUN 1', s: 'SHOTGUN 1' , p: 'ThirdPersonM1014' },
  { m: 'shotgun-2', c: 'shotgun', n: 'SHOTGUN 2', s: 'SHOTGUN 2', t: { damage: 17, pellets: 9 } , p: 'ThirdPersonM1014' },
  { m: 'shotgun-3', c: 'shotgun', n: 'SHOTGUN 3', s: 'SHOTGUN 3', t: { range: 60, damage: 16 } , p: 'ThirdPersonM1014' },
  { m: 'shotgun-4', c: 'shotgun', n: 'SHOTGUN 4', s: 'SHOTGUN 4', t: { rpm: 80, magSize: 5, reserve: 20 } , p: 'ThirdPersonM1014' },
  { m: 'shotgun-sawedoff', c: 'shotgun', n: 'SAWED-OFF SHOTGUN', s: 'SAWED-OFF', t: { magSize: 2, reserve: 12, spread: 6.0, adsSpread: 4.4, range: 34, damage: 18, reloadTime: 1.9, rpm: 120, cycleTime: 0.3 } , p: 'ThirdPersonM1014' },
  { m: 'shotgun-shortstock', c: 'shotgun', n: 'SHORT-STOCK SHOTGUN', s: 'SHORT STOCK', t: { rpm: 85, spread: 5.0 } , p: 'ThirdPersonM1014' },
  { m: 'assaultrifle-1', c: 'rifle', n: 'ASSAULT RIFLE 1', s: 'AR-1', t: { damage: 34, rpm: 680 } , p: 'ThirdPersonM4A1' },
  { m: 'assaultrifle-2', c: 'rifle', n: 'ASSAULT RIFLE 2', s: 'AR-2' , p: 'ThirdPersonAK47' },
  { m: 'assaultrifle-3', c: 'rifle', n: 'ASSAULT RIFLE 3', s: 'AR-3', t: { rpm: 700, damage: 33, spread: 1.2 } , p: 'AN94' },
  { m: 'assaultrifle-4', c: 'rifle', n: 'ASSAULT RIFLE 4', s: 'AR-4', t: { rpm: 580, damage: 40 } , p: 'ThirdPersonSCARL' },
  { m: 'assaultrifle-5', c: 'rifle', n: 'ASSAULT RIFLE 5', s: 'AR-5', t: { rpm: 650, damage: 37 } , p: 'M249' },
  { m: 'assaultrifle2-1', c: 'carbine', n: 'CARBINE 1', s: 'CARBINE 1', sc: 'scope-1' , p: 'G36' },
  { m: 'assaultrifle2-2', c: 'carbine', n: 'CARBINE 2', s: 'CARBINE 2', sc: 'scope-1' , p: 'ThirdPersonM4A1' },
  { m: 'assaultrifle2-3', c: 'carbine', n: 'CARBINE 3', s: 'CARBINE 3', sc: 'scope-3', t: { rpm: 520, damage: 38 } , p: 'ThirdPersonSCARL' },
  { m: 'assaultrifle2-4', c: 'carbine', n: 'CARBINE 4', s: 'CARBINE 4', sc: 'scope-1', t: { rpm: 780, damage: 30 } , p: 'ThirdPersonGROZA' },
  { m: 'bullpup-1', c: 'bullpup', n: 'BULLPUP 1', s: 'BULLPUP 1', sc: 'scope-2' , p: 'AN94' },
  { m: 'bullpup-2', c: 'bullpup', n: 'BULLPUP 2', s: 'BULLPUP 2', sc: 'scope-1', t: { rpm: 740 } , p: 'ThirdPersonGROZA' },
  { m: 'bullpup-3', c: 'bullpup', n: 'BULLPUP 3', s: 'BULLPUP 3', sc: 'scope-2', t: { damage: 38, rpm: 640 } , p: 'G36' },
  { m: 'sniperrifle-1', c: 'sniper', n: 'SNIPER RIFLE 1', s: 'SNIPER 1', sc: 'builtin' , p: 'ThirdPersonAWP' },
  { m: 'sniperrifle-2', c: 'sniper', n: 'SNIPER RIFLE 2', s: 'SNIPER 2', sc: 'builtin', t: { damage: 130 } , p: 'ThirdPersonM24' },
  { m: 'sniperrifle-3', c: 'sniper', n: 'SNIPER RIFLE 3', s: 'SNIPER 3', sc: 'builtin', t: { magSize: 10, reserve: 30, rpm: 60, damage: 100, reloadTime: 2.4 } , p: 'ThirdPersonKAR98K' },
  { m: 'sniperrifle-4', c: 'sniper', n: 'SNIPER RIFLE 4', s: 'SNIPER 4', sc: 'builtin', t: { rpm: 52 } , p: 'ThirdPersonM82B' },
  { m: 'sniperrifle-5', c: 'sniper', n: 'SNIPER RIFLE 5', s: 'SNIPER 5', sc: 'builtin', t: { damage: 150, rpm: 42 } , p: 'ThirdPersonAWP' },
  { m: 'sniperrifle-6', c: 'sniper', n: 'SNIPER RIFLE 6', s: 'SNIPER 6', sc: 'builtin', t: { damage: 140, magSize: 4, reserve: 16 } , p: 'ThirdPersonM82B' },
];

export const GG_DEFS = GG_LIST.map((e, i) => {
  const c = CAT[e.c];
  const kind = e.sc ? PACK_SCOPE_KINDS[e.sc] : null;
  const def = {
    id: `gg-${e.m}`, name: e.n, short: e.s, type: 'gun', key: '',
    mode: c.mode, magSize: c.magSize, reserve: c.reserve, rpm: c.rpm, damage: c.damage, pellets: c.pellets,
    spread: c.spread, adsSpread: c.adsSpread, reloadTime: c.reloadTime, range: c.range, falloffStart: c.falloffStart,
    recoilPitch: c.recoilPitch, recoilYaw: c.recoilYaw, adsFov: c.mode === 'BOLT' ? 17 : 44, cycleTime: c.cycleTime, shake: c.shake,
    viewPos: c.viewPos.slice(), adsPos: [0, 0, c.adsZ], viewScale: c.viewScale,
    rightHand: c.rightHand.slice(), leftHand: c.leftHand.slice(),
    sound: c.sound, tracer: c.tracer, muzzleScale: c.muzzleScale,
    model: e.m, wpModel: e.p || null, cat: e.c, ggIndex: i, icon: `/assets/guns/icons/${e.m}.webp`,
    ...(e.t || {}),
  };
  if (e.sc && e.sc !== 'builtin') def.scopeModel = e.sc;
  if (kind) {
    def.scope = kind[0];
    def.scopeName = kind[1];
    def.adsFov = SCOPE_FOV[kind[0]] || def.adsFov;
  }
  return def;
});
