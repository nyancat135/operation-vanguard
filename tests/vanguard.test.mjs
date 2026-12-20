import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYER_NAME, PROFILE_KEY, LINKS, VANGUARD_MODE_IDS, VANGUARD_MODES, CROSSPLAY_MODE_LABELS, WEAPON_META, SLOTS, SLOT_LABELS,
  ATTACHMENTS, ATTACHMENT_BY_ID, PERKS, FIELD_UPGRADES, STREAKS, CAMOS,
  attachmentOptions, sanitizeAttachments, resolveWeaponStats, statBars, wallbangRange, wallbangRetention,
  resolvePerkEffects, normalizePerks, nextStreak, streakProgress,
  defaultProfile, normalizeProfile, loadProfile, saveProfile, rankInfo, unlockedCamos,
  addKillXp, finishMatchProfile, aggregateOnStats,
} from '../src/vanguard/definitions.js';

const BASE = {
  id: 'm4', rpm: 800, adsMs: 210, adsFov: 55, minFov: 12, reloadMs: 2000, magSize: 30, reserve: 150,
  damage: 32, range: 120, falloffStart: 40, spread: 1.2, adsSpread: 0.2, recoilPitch: 0.012, recoilYaw: 0.006,
  muzzleVelocity: 900, penetrationBonus: 0, moveSpeedMult: 1, sprintToFireMult: 1,
};

test('crossover hub links point at both source games', () => {
  assert.equal(PLAYER_NAME, 'Nyan_Cat');
  assert.equal(PROFILE_KEY, 'operation_vanguard_profile_v1');
  assert.match(LINKS.nightfall, /^https:\/\/operation-nightfall-/);
  assert.match(LINKS.projectVanguard, /^https:\/\/browser-game-/);
});

test('three Vanguard modes are registered with 200 or 30 point goals', () => {
  assert.deepEqual(VANGUARD_MODE_IDS, ['ffa', 'domination', 'hardpoint']);
  assert.equal(VANGUARD_MODES.ffa.goal, 30);
  assert.equal(VANGUARD_MODES.domination.goal, 200);
  assert.equal(VANGUARD_MODES.hardpoint.goal, 200);
});

test('crossplay mixes Nightfall guns, Vanguard guns and both mode sets in one gunsmith', () => {
  for (const id of ['m4', 'ak', 'mp5', 'spas', 'sniper', 'knife', 'karambit', 'scarh', 'vector45', 'mcpr300', 'gg-pistol-1', 'gg-pistol-6']) {
    assert.ok(WEAPON_META[id], id);
  }
  for (const mode of ['classic', 'endless', 'waves', 'nightmare', 'gungame', 'battlefield', 'multiplayer']) {
    assert.ok(CROSSPLAY_MODE_LABELS[mode], mode);
  }
  assert.equal(VANGUARD_MODE_IDS.length, 3);
});

test('melee weapons can also resolve Vanguard attachment stats', () => {
  const knife = { id: 'knife', rpm: 0, adsMs: 0, adsFov: 55, minFov: 12, reloadMs: 460, magSize: 0, reserve: 0, damage: 55, range: 1.9, falloffStart: 1.9, spread: 0, adsSpread: 0, recoilPitch: 0, recoilYaw: 0 };
  const stock = resolveWeaponStats(knife, 'knife', []);
  const ap = resolveWeaponStats(knife, 'knife', ['mag_ap', 'barrel_marksman']);
  assert.ok(ap.damage > stock.damage);
  assert.ok(ap.range > stock.range);
});

test('24 attachments fit the five gunsmith slots and Breacher Choke is shotgun-only', () => {
  assert.equal(ATTACHMENTS.length, 24);
  assert.deepEqual(Object.keys(SLOT_LABELS), SLOTS);
  for (const att of ATTACHMENTS) assert.ok(SLOTS.includes(att.slot), att.id);
  assert.equal(attachmentOptions('spas', 'muzzle').some((a) => a.id === 'muzzle_breacher'), true);
  assert.equal(attachmentOptions('m4', 'muzzle').some((a) => a.id === 'muzzle_breacher'), false);
  const cleaned = sanitizeAttachments('m4', ['muzzle_breacher', 'optic_reflex', 'optic_holo', 'muzzle_suppressor', 'muzzle_brake', 'nope']);
  assert.deepEqual(cleaned, ['optic_reflex', 'muzzle_suppressor']);
});

test('stat resolver applies attachments and keeps stats sane', () => {
  const stock = resolveWeaponStats(BASE, 'm4', []);
  assert.equal(stock.magSize, 30);
  assert.equal(stock.damage, 32);
  assert.equal(stock.suppressed, false);
  assert.equal(stock.penetrationBonus, 0);

  const full = resolveWeaponStats(BASE, 'm4', ['optic_acog', 'muzzle_suppressor', 'barrel_marksman', 'under_merc', 'mag_extended']);
  assert.deepEqual(full.ids, ['optic_acog', 'muzzle_suppressor', 'barrel_marksman', 'under_merc', 'mag_extended']);
  assert.equal(full.suppressed, true);
  assert.ok(full.loudnessMult < 0.5);
  assert.ok(full.range > stock.range);
  assert.ok(full.magSize > stock.magSize);
  assert.ok(full.moveSpeedMult < 1);
  assert.ok(full.recoilPitch < stock.recoilPitch);
  assert.ok(full.adsTime > 0 && full.reloadTime > 0);
  assert.ok(full.adsFov >= BASE.minFov);

  const ap = resolveWeaponStats(BASE, 'm4', ['mag_ap']);
  assert.ok(ap.damage > stock.damage);
  assert.ok(ap.penetrationBonus > 0.1);

  const bars = statBars(BASE, full);
  assert.equal(bars.length, 6);
  for (const b of bars) assert.ok(b.value >= 0 && b.value <= 1, b.label);
});

test('wallbang and recoil helpers scale with penetration', () => {
  assert.equal(wallbangRange(0), 7);
  assert.ok(wallbangRange(0.2) > wallbangRange(0));
  assert.ok(wallbangRetention(0) >= 0.35 && wallbangRetention(5) <= 0.85);
  assert.ok(wallbangRetention(0.12) > wallbangRetention(0));
});

test('perks, field upgrades and killstreaks resolve correctly', () => {
  assert.equal(PERKS.length, 9);
  assert.equal(FIELD_UPGRADES.length, 4);
  assert.deepEqual(STREAKS.map((s) => s.cost), [3, 5, 7, 10]);
  assert.deepEqual(STREAKS.map((s) => s.key), ['F1', 'F2', 'F3', 'F4']);

  const perks = resolvePerkEffects(['double_time', 'eod', 'fast_hands']);
  assert.ok(perks.moveSpeedMult > 1);
  assert.equal(perks.explosiveResist, 0.45);
  assert.ok(perks.reloadMult < 1);
  assert.equal(perks.drawTimeMult, 0.7);
  assert.ok(resolvePerkEffects(['amped']).drawTimeMult < 0.7);

  const normalized = normalizePerks({ 1: 'nope', 2: 'quick_fix', 3: 'tracker' });
  assert.equal(normalized[2], 'quick_fix');
  assert.ok(PERKS.some((p) => p.id === normalized[1]));
  assert.equal(nextStreak(0).id, 'uav');
  assert.equal(nextStreak(10), null);
  assert.equal(streakProgress(10, STREAKS[3]), 1);
});

test('profile defaults, normalization, save/load and progression', () => {
  const p0 = defaultProfile();
  assert.equal(p0.name, 'Nyan_Cat');
  assert.deepEqual(p0.gunsmith.m4, ['optic_reflex', 'muzzle_compensator', 'under_merc']);
  assert.equal(p0.fieldUpgrade, 'dead_silence');

  const dirty = normalizeProfile({ name: 'Someone Else', xp: '2500', kills: 12, gunsmith: { m4: ['muzzle_suppressor', 'muzzle_suppressor', 'bogus'], ak: ['mag_ap'] }, perks: { 1: 'scavenger', 2: 'bad', 3: 'amped' }, fieldUpgrade: 'nope', camos: { m4: 'gold' }, weaponKills: { m4: 12 } });
  assert.equal(dirty.name, 'Nyan_Cat');
  assert.equal(dirty.xp, 2500);
  assert.deepEqual(dirty.gunsmith.m4, ['muzzle_suppressor']);
  assert.deepEqual(dirty.gunsmith.ak, ['mag_ap']);
  assert.equal(dirty.fieldUpgrade, 'dead_silence');
  assert.equal(dirty.camos.m4, 'gold');
  assert.equal(normalizeProfile(null).name, 'Nyan_Cat');

  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const saved = saveProfile(dirty, storage);
  assert.equal(saved, true);
  const loaded = loadProfile(storage);
  assert.equal(loaded.xp, 2500);
  assert.deepEqual(loaded.gunsmith.m4, ['muzzle_suppressor']);
  assert.equal(loaded.name, 'Nyan_Cat');
  assert.equal(loadProfile({ getItem: () => '{bad json' }).name, 'Nyan_Cat');

  assert.equal(rankInfo(0).level, 1);
  assert.equal(rankInfo(5400).level, 6);
  assert.ok(rankInfo(5400).progress > 0 && rankInfo(5400).progress < 1);

  const kill = addKillXp(p0, { headshot: true, weaponId: 'm4', streak: 4 });
  assert.equal(kill.gained, 150);
  assert.equal(kill.profile.kills, 1);
  assert.equal(kill.profile.headshots, 1);
  assert.equal(kill.profile.weaponKills.m4, 1);
  assert.equal(kill.profile.bestStreak, 4);

  assert.deepEqual(CAMOS.map((c) => unlockedCamos(30).find((x) => x.id === c.id).unlocked), [true, true, true, false]);

  const win = finishMatchProfile(kill.profile, { won: true, playerScore: 30, enemyScore: 12, mode: 'ffa', seconds: 120 });
  assert.equal(win.gained, 500);
  assert.equal(win.profile.matches, 1);
  assert.equal(win.profile.wins, 1);
  assert.equal(win.profile.playSeconds, 120);
  const loss = finishMatchProfile(p0, { won: false, mode: 'hardpoint', seconds: 80 });
  assert.equal(loss.gained, 100);
  assert.equal(loss.profile.wins, 0);
});

test('Nightfall highscore aggregation for the hub', () => {
  const summary = aggregateOnStats({
    compound: { classic: { round: 3, score: 3500 }, endless: { round: 1, score: 120 } },
    sandbox: { waves: { round: 2, score: 900 } },
  }, true);
  assert.equal(summary.records, 3);
  assert.equal(summary.bestScore, 3500);
  assert.equal(summary.bestRound, 3);
  assert.equal(summary.mapsPlayed, 2);
  assert.equal(summary.mikuUnlocked, true);
  assert.equal(aggregateOnStats(null).records, 0);
});
