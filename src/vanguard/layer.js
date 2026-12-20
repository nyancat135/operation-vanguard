/* Operation Vanguard layer: hub profile, gunsmith, perks, killstreaks and the
   FFA / Domination / Hardpoint rules that sit on top of Operation Nightfall. */
import {
  ATTACHMENTS, ATTACHMENT_BY_ID, SLOTS, SLOT_LABELS, VANGUARD_MODES, WEAPON_META, PERKS, FIELD_UPGRADES,
  STREAKS, STREAK_BY_ID, CAMOS, LINKS, PLAYER_NAME,
  attachmentOptions, sanitizeAttachments, resolveWeaponStats, statBars, describeMods,
  resolvePerkEffects, normalizePerks, streakProgress, nextStreak, loadProfile, saveProfile,
  rankInfo, unlockedCamos, addKillXp, finishMatchProfile, aggregateOnStats, CROSSPLAY_MODE_LABELS,
  wallbangRange, wallbangRetention,
} from './definitions.js';
import { VanguardAudio } from './audio.js';

const MODE_LABELS = { ffa: 'FREE-FOR-ALL', domination: 'DOMINATION', hardpoint: 'HARDPOINT' };
const ZONE_IDS = ['A', 'B', 'C'];
const BASE_FIELDS = ['magSize', 'reserve', 'damage', 'range', 'falloffStart', 'spread', 'adsSpread', 'reloadTime', 'recoilPitch', 'recoilYaw', 'adsFov', 'rpm', 'name', 'short'];

function el(id) { return document.getElementById(id); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function dist2(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }
function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function createVanguardLayer(bridge) {
  const layer = {
    profile: loadProfile(),
    audio: new VanguardAudio(() => bridge.audioSettings()),
    baseDefs: new Map(),
    resolved: new Map(),
    perks: null,
    match: null,
    modalOpen: false,
    modalTab: 'gunsmith',
    activeWeapon: 'm4',
    recoil: { shotIndex: 0, pendingPitch: 0, pendingYaw: 0, idle: 0, wasFiring: false },
    streaks: { kills: 0, earned: { uav: 0, missile: 0, sentry: 0, chopper: 0 }, claimed: new Set() },
    timers: { uav: 0, uavSweep: 0, sentry: 0, sentryTick: 0, chopper: 0, chopperTick: 0, deadSilence: 0, trophy: 0, trophyCd: 0, fieldCd: 0, missiles: [] },
    insertion: null,
    lastSnap: null,
    lastMoving: false,
    dom: null,
  };
  layer.perks = resolvePerkEffects(Object.values(layer.profile.perks));

  /* ------------------------------------------------------------------ */
  /* DOM                                                                 */
  /* ------------------------------------------------------------------ */
  function buildHud() {
    if (el('vgHud')) return;
    const hud = el('hud');
    if (!hud) return;
    const wrap = document.createElement('div');
    wrap.id = 'vgHud';
    wrap.className = 'vg-hud hidden';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML = `
      <div class="vg-alert" aria-hidden="true"></div>
      <div class="vg-top">
        <canvas id="vgRadar" class="vg-radar" width="224" height="224" aria-label="Vanguard radar"></canvas>
        <div id="vgScoreBar" class="vg-score-bar">
          <div class="vg-score-head"><span id="vgModeName">FREE-FOR-ALL</span><span id="vgGoal">FIRST TO 30</span></div>
          <div class="vg-score-line"><b id="vgBlue">YOU 0</b><span id="vgTimer">0:00</span><b id="vgRed">BOTS 0</b></div>
          <div class="vg-zones" id="vgZones"></div>
          <div class="vg-hill" id="vgHill"></div>
        </div>
      </div>
      <div class="vg-objective" id="vgObjective"></div>
      <div class="vg-respawn hidden" id="vgRespawn"><b>YOU ARE DOWN</b><span id="vgRespawnText">Respawning in 2.5s</span></div>
      <div class="vg-dock" id="vgDock" role="group" aria-label="Vanguard killstreaks and field upgrade">
        <div id="vgStreaks" class="vg-streaks"></div>
        <button id="vgFieldBtn" class="vg-field" type="button" title="Field upgrade (Q)"><kbd>Q</kbd><span id="vgFieldName">DEAD SILENCE</span><small id="vgFieldState">READY</small></button>
      </div>`;
    hud.appendChild(wrap);
    const dock = el('vgDock');
    dock.addEventListener('click', (event) => {
      const b = event.target.closest('[data-streak]');
      if (b) { event.preventDefault(); layer.useStreak(b.dataset.streak); b.blur(); return; }
      if (event.target.closest('#vgFieldBtn')) { event.preventDefault(); layer.useFieldUpgrade(); el('vgFieldBtn')?.blur(); }
    });
  }

  function bindHub() {
    el('hubPlay')?.addEventListener('click', () => bridge.showMenu('main'));
    el('hubGunsmith')?.addEventListener('click', () => layer.openGunsmith('gunsmith'));
    el('btnVanguardLoadout')?.addEventListener('click', () => layer.openGunsmith('gunsmith'));
    el('btnHubBack')?.addEventListener('click', () => bridge.showMenu('hub'));
    el('btnInstall')?.addEventListener('click', () => {}, true);
    const lk = {
      hubLinkNightfall: LINKS.nightfall, hubLinkVanguard: LINKS.projectVanguard,
      hubLinkGithub: 'https://github.com/nyancat135/operation-vanguard',
    };
    for (const [id, href] of Object.entries(lk)) {
      const a = el(id);
      if (a && a.tagName === 'A') a.href = href;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Profile and hub                                                     */
  /* ------------------------------------------------------------------ */
  function refreshHub() {
    const p = layer.profile;
    const rank = rankInfo(p.xp);
    const on = aggregateOnStats(bridge.getOnSummary().highscores, bridge.getOnSummary().mikuUnlocked);
    const set = (id, text) => { const n = el(id); if (n) n.textContent = text; };
    set('hubCallsign', p.name);
    set('hubRank', `LEVEL ${rank.level} · ${rank.name}`);
    set('hubXp', `${p.xp.toLocaleString()} XP`);
    set('hubProgressText', `${rank.into} / ${rank.needed} XP TO LEVEL ${Math.min(100, rank.level + 1)}`);
    const fill = el('hubProgressFill');
    if (fill) fill.style.width = `${Math.round(rank.progress * 100)}%`;
    set('hubStatKills', String(p.kills));
    set('hubStatKd', String(p.matches ? (p.kills / p.matches).toFixed(1) : '0.0'));
    set('hubStatWins', String(p.wins));
    set('hubStatMatches', String(p.matches));
    set('hubStatStreak', String(p.bestStreak));
    set('hubStatHs', String(p.headshots));
    set('hubOnStats', on.records ? `${on.records} records · best score ${on.bestScore} · ${on.mapsPlayed} maps` : 'No Nightfall records yet on this device');
    set('hubMiku', on.mikuUnlocked ? 'Miku unlocked' : 'Miku locked (code: miku4)');
    const unlocked = STREAKS.filter((s) => p.bestStreak >= s.cost).map((s) => s.short);
    set('hubUnlocks', `${p.gunsmith.m4?.length || 0} M4 attachments equipped · camos: ${unlockedCamos(p.weaponKills.m4 || 0).filter((c) => c.unlocked).map((c) => c.name).join(', ')} · streaks unlocked: ${unlocked.join(', ') || 'none yet'}`);
    const field = FIELD_UPGRADES.find((f) => f.id === p.fieldUpgrade);
    set('hubField', field ? field.name : 'Dead Silence');
    const perks = Object.values(p.perks).map((id) => PERKS.find((x) => x.id === id)?.name).filter(Boolean);
    set('hubPerks', perks.join(' · '));
    const w = el('hubWelcome');
    if (w) w.textContent = `Welcome back, ${p.name}. Your progress and unlocks are saved in this browser and carry into the crossover.`;
  }

  function saveProfileNow() { saveProfile(layer.profile); refreshHub(); }

  /* ------------------------------------------------------------------ */
  /* Gunsmith                                                            */
  /* ------------------------------------------------------------------ */
  function ensureBase(def) {
    if (!def || !WEAPON_META[def.id] || layer.baseDefs.has(def.id)) return;
    const base = { id: def.id, rpm: def.rpm, adsMs: (def.vanguardBase?.adsMs ?? 180), adsFov: def.adsFov, minFov: 12, pellets: def.pellets || 1 };
    for (const f of BASE_FIELDS) base[f] = def[f];
    // Vanguard uses milliseconds for ADS time; Nightfall exposes the zoom FOV rather than a timer.
    base.adsMs = def.vanguardBase?.adsMs ?? ({ m4: 210, ak: 240, mp5: 145, spas: 190, sniper: 360, scarh: 270, vector45: 135, mcpr300: 360 }[def.id] || 200);
    base.muzzleVelocity = def.vanguardBase?.muzzleVelocity ?? ({ m4: 900, ak: 880, mp5: 760, spas: 410, sniper: 950, scarh: 920, vector45: 780, mcpr300: 950 }[def.id] || 800);
    base.penetrationBonus = def.vanguardBase?.penetrationBonus ?? ({ ak: 0.05, sniper: 0.15, scarh: 0.08, mcpr300: 0.15 }[def.id] || 0);
    if (def.type !== 'gun') {
      // Melee weapons can take attachments too: turns sit on reloadTime, reach on range.
      base.rpm = 120;
      base.adsMs = 120;
      base.adsFov = 55;
      base.pellets = 1;
      base.reloadMs = (def.swingTime || 0.45) * 1000;
      base.reloadTime = def.swingTime || 0.45;
      base.magSize = 1;
      base.reserve = 1;
      base.damage = def.damage || 40;
      base.range = def.range || 1.8;
      base.falloffStart = base.range;
      base.spread = 1.2;
      base.adsSpread = 0.6;
      base.recoilPitch = 0.006;
      base.recoilYaw = 0.003;
      base.muzzleVelocity = 40;
      base.penetrationBonus = 0;
      base.swingTime = def.swingTime || 0.45;
    }
    layer.baseDefs.set(def.id, base);
  }

  function applyWeapons(defs) {
    layer.perks = resolvePerkEffects(Object.values(layer.profile.perks));
    const all = [...defs, ...(bridge.getPistols ? bridge.getPistols() : [])];
    for (const def of all) {
      if (!WEAPON_META[def.id]) continue;
      ensureBase(def);
      const base = layer.baseDefs.get(def.id);
      const ids = sanitizeAttachments(def.id, layer.profile.gunsmith[def.id] || []);
      layer.profile.gunsmith[def.id] = ids;
      const stats = resolveWeaponStats(base, def.id, ids);
      layer.resolved.set(def.id, stats);
      def.name = WEAPON_META[def.id].label.toUpperCase();
      def.short = WEAPON_META[def.id].short;
      if (def.type === 'gun') {
        def.magSize = stats.magSize;
        def.reserve = stats.reserve;
        def.damage = stats.damage;
        def.spread = stats.hipSpread;
        def.adsSpread = stats.adsSpread;
        def.range = stats.range;
        def.falloffStart = stats.falloffStart;
        def.reloadTime = stats.reloadTime * layer.perks.reloadMult;
        def.recoilPitch = stats.recoilPitch;
        def.recoilYaw = stats.recoilYaw;
        def.adsFov = stats.adsFov;
      } else {
        def.damage = stats.damage;
        def.range = +Math.min(4, stats.range).toFixed(2);
        def.swingTime = Math.max(0.16, stats.reloadTime * layer.perks.reloadMult);
      }
      def.vanguard = stats;
    }
    refreshHub();
    return layer.resolved;
  }

  function requiredTierName(n) { return `TIER ${n}`; }

  function renderGunsmith() {
    let modal = el('vgGunsmith');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'vgGunsmith';
      modal.className = 'vg-gunsmith hidden';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Vanguard gunsmith and perks');
      document.body.appendChild(modal);
      modal.addEventListener('click', onGunsmithClick);
    }
    const p = layer.profile;
    const defs = [...bridge.getWeapons(), ...(bridge.getPistols ? bridge.getPistols() : [])];
    const weaponDef = defs.find((d) => d.id === layer.activeWeapon) || defs[0];
    if (weaponDef.id !== layer.activeWeapon) layer.activeWeapon = weaponDef.id;
    ensureBase(weaponDef);
    const base = layer.baseDefs.get(layer.activeWeapon);
    const ids = p.gunsmith[layer.activeWeapon] || [];
    const stats = resolveWeaponStats(base, layer.activeWeapon, ids);
    const bars = statBars(base, stats);
    const camos = unlockedCamos(p.weaponKills[layer.activeWeapon] || 0);
    const selectedCamo = p.camos[layer.activeWeapon] || 'factory';
    const rank = rankInfo(p.xp);

    const weaponTabs = Object.keys(WEAPON_META).map((id) => `<button type="button" class="vg-wtab ${id === layer.activeWeapon ? 'active' : ''}" data-vg-weapon="${id}"><b>${WEAPON_META[id].short}</b><small>${WEAPON_META[id].cls} · ${(p.gunsmith[id] || []).length}/5</small></button>`).join('');

    const slotsHtml = layer.modalTab === 'gunsmith' ? SLOTS.map((slot) => {
      const opts = attachmentOptions(layer.activeWeapon, slot);
      const cur = ids.find((id) => ATTACHMENT_BY_ID[id]?.slot === slot) || '';
      const chips = [`<button type="button" class="vg-chip ${cur === '' ? 'active' : ''}" data-vg-att data-slot="${slot}" data-id=""><b>NONE</b><small>Factory part</small></button>`]
        .concat(opts.map((a) => `<button type="button" class="vg-chip ${cur === a.id ? 'active' : ''}" data-vg-att data-slot="${slot}" data-id="${a.id}" title="${a.desc}"><b>${a.short}</b><small>${describeMods(a)}</small></button>`)).join('');
      const activeAtt = cur ? ATTACHMENT_BY_ID[cur] : null;
      return `<div class="vg-slot"><div class="vg-slot-head"><span>${SLOT_LABELS[slot]}</span><em>${cur ? activeAtt.name : 'None'}</em></div><div class="vg-chips">${chips}</div></div>`;
    }).join('') : '';

    const barsHtml = bars.map((b) => `<div class="vg-bar-row"><span>${b.label}</span><div class="vg-bar"><i style="width:${Math.round(b.value * 100)}%"></i><u class="${b.delta >= 0 ? 'up' : 'down'}" style="left:${Math.round(clamp(b.value - b.delta, 0, 1) * 100)}%"></u></div><b class="${b.delta > 0.01 ? 'up' : b.delta < -0.01 ? 'down' : ''}">${b.delta > 0.01 ? '+' : ''}${Math.round(b.delta * 100)}%</b></div>`).join('');

    const camoHtml = camos.map((c) => `<button type="button" class="vg-camo camo-${c.id} ${selectedCamo === c.id ? 'active' : ''} ${c.unlocked ? '' : 'locked'}" data-vg-camo="${c.id}" ${c.unlocked ? '' : 'disabled'}><b>${c.name}</b><small>${c.unlocked ? 'Unlocked' : `${c.kills} kills`}</small></button>`).join('');

    const perksHtml = [1, 2, 3].map((tier) => `<div class="vg-perk-tier"><div class="vg-slot-head"><span>${requiredTierName(tier)}</span><em>Choose one</em></div><div class="vg-perks">${PERKS.filter((x) => x.tier === tier).map((x) => `<button type="button" class="vg-perk ${p.perks[tier] === x.id ? 'active' : ''}" data-vg-perk="${x.id}" data-tier="${tier}"><b>${x.name} <small>${x.tag}</small></b><span>${x.desc}</span></button>`).join('')}</div></div>`).join('');
    const fieldsHtml = `<div class="vg-perk-tier"><div class="vg-slot-head"><span>FIELD UPGRADE</span><em>Press Q in a Vanguard match</em></div><div class="vg-fields">${FIELD_UPGRADES.map((f) => `<button type="button" class="vg-field-card ${p.fieldUpgrade === f.id ? 'active' : ''}" data-vg-field="${f.id}"><b>${f.name} <small>${f.tag} · ${f.recharge}s</small></b><span>${f.desc}</span></button>`).join('')}</div></div>`;

    const body = layer.modalTab === 'gunsmith'
      ? `<div class="vg-slots">${slotsHtml}</div><aside class="vg-stats"><div class="vg-stats-title">${WEAPON_META[layer.activeWeapon].label}<small>${ids.length}/5 attachments</small></div>${barsHtml}<div class="vg-camo-wrap"><div class="vg-slot-head"><span>CAMO</span><em>${(p.weaponKills[layer.activeWeapon] || 0)} kills with this gun</em></div><div class="vg-camos">${camoHtml}</div></div><button type="button" class="vg-reset" data-vg-reset>RESET THIS GUN</button></aside>`
      : `<div class="vg-perks-wrap">${perksHtml}${fieldsHtml}</div>`;

    modal.innerHTML = `
      <div class="vg-gs-card">
        <div class="vg-gs-head">
          <div><span class="vg-kicker">OPERATION VANGUARD // ARMORY</span><h2>GUNSMITH <i>&amp;</i> LOADOUT</h2></div>
          <div class="vg-gs-profile"><span>${p.name}</span><b>LVL ${rank.level} · ${rank.name}</b><small>${p.xp.toLocaleString()} XP · ${p.kills} kills</small></div>
          <button type="button" class="vg-close" data-vg-close aria-label="Close gunsmith">✕</button>
        </div>
        <div class="vg-gs-tabs" role="tablist">
          <button type="button" class="vg-tab ${layer.modalTab === 'gunsmith' ? 'active' : ''}" data-vg-tab="gunsmith">GUNSMITH · 24 ATTACHMENTS</button>
          <button type="button" class="vg-tab ${layer.modalTab === 'perks' ? 'active' : ''}" data-vg-tab="perks">PERKS · FIELD UPGRADE</button>
        </div>
        ${layer.modalTab === 'gunsmith' ? `<div class="vg-weapon-tabs">${weaponTabs}</div>` : ''}
        <div class="vg-gs-body">${body}</div>
        <div class="vg-gs-foot"><span>Changes save at once. Open this from the hub or the Nightfall-style menu. Stats and recoil change in the next match.</span><button type="button" class="vg-primary" data-vg-close>APPLY &amp; CLOSE</button></div>
      </div>`;
    modal.classList.remove('hidden');
  }

  function onGunsmithClick(event) {
    const t = event.target.closest('button');
    if (!t) { if (event.target.id === 'vgGunsmith') layer.closeGunsmith(); return; }
    if (t.hasAttribute('data-vg-close')) { layer.closeGunsmith(); return; }
    if (t.dataset.vgTab) { layer.modalTab = t.dataset.vgTab; renderGunsmith(); return; }
    if (t.dataset.vgWeapon) { layer.activeWeapon = t.dataset.vgWeapon; renderGunsmith(); return; }
    if (t.dataset.vgAtt !== undefined) {
      const slot = t.dataset.slot, id = t.dataset.id;
      const cur = sanitizeAttachments(layer.activeWeapon, layer.profile.gunsmith[layer.activeWeapon] || []).filter((x) => ATTACHMENT_BY_ID[x]?.slot !== slot);
      if (id) cur.push(id);
      layer.profile.gunsmith[layer.activeWeapon] = sanitizeAttachments(layer.activeWeapon, cur);
      saveProfileNow(); bridge.applyLoadout(); renderGunsmith(); return;
    }
    if (t.dataset.vgPerk) {
      layer.profile.perks = normalizePerks({ ...layer.profile.perks, [t.dataset.tier]: t.dataset.vgPerk });
      saveProfileNow(); bridge.applyLoadout(); renderGunsmith(); return;
    }
    if (t.dataset.vgField) {
      layer.profile.fieldUpgrade = t.dataset.vgField;
      saveProfileNow(); renderGunsmith(); return;
    }
    if (t.dataset.vgCamo) {
      layer.profile.camos[layer.activeWeapon] = t.dataset.vgCamo;
      saveProfileNow(); renderGunsmith(); return;
    }
    if (t.hasAttribute('data-vg-reset')) {
      layer.profile.gunsmith[layer.activeWeapon] = [];
      layer.profile.camos[layer.activeWeapon] = 'factory';
      saveProfileNow(); bridge.applyLoadout(); renderGunsmith();
    }
  }

  layer.openGunsmith = (tab = 'gunsmith') => {
    layer.modalTab = tab === 'perks' ? 'perks' : 'gunsmith';
    layer.modalOpen = true;
    renderGunsmith();
  };
  layer.closeGunsmith = () => {
    layer.modalOpen = false;
    el('vgGunsmith')?.classList.add('hidden');
    refreshHub();
  };

  /* ------------------------------------------------------------------ */
  /* Match state                                                         */
  /* ------------------------------------------------------------------ */
  function resetStreaks() {
    layer.streaks.kills = 0;
    layer.streaks.earned = { uav: 0, missile: 0, sentry: 0, chopper: 0 };
    layer.streaks.claimed = new Set();
    layer.timers.uav = 0; layer.timers.uavSweep = 0; layer.timers.sentry = 0; layer.timers.sentryTick = 0;
    layer.timers.chopper = 0; layer.timers.chopperTick = 0; layer.timers.deadSilence = 0; layer.timers.trophy = 0;
    layer.timers.trophyCd = 0; layer.timers.fieldCd = 0; layer.timers.missiles = [];
    layer.insertion = null;
    layer.recoil = { shotIndex: 0, pendingPitch: 0, pendingYaw: 0, idle: 0, wasFiring: false };
  }

  layer.beginMatch = ({ mode, mapId, zones, metaMode = null }) => {
    const cross = mode === 'crossplay';
    if (!VANGUARD_MODES[mode] && !cross) { layer.match = null; return null; }
    resetStreaks();
    layer.match = {
      active: true, ended: false, mode, metaMode: metaMode || mode, mapId, time: 0, playerScore: 0, enemyScore: 0,
      goal: cross ? 0 : VANGUARD_MODES[mode].goal,
      zones: cross ? [] : (zones || []).slice(0, 3).map((z, i) => ({ ...z, id: ZONE_IDS[i], owner: 'neutral', progress: 0, contested: false, blue: 0, red: 0 })),
      tickT: 0, hpIndex: 0, hpTime: 45, toastT: 0, kills: 0, deaths: 0, finishedAt: 0,
    };
    layer.lastSnap = null;
    return layer.match;
  };

  layer.isActive = () => !!layer.match?.active && !layer.match.ended;
  layer.getMatch = () => layer.match;
  layer.getZones = () => (layer.match?.zones || []).map((z) => ({ id: z.id, x: z.x, z: z.z, y: z.y, r: z.r, owner: z.owner, progress: z.progress, contested: z.contested, active: layer.match.mode !== 'hardpoint' || layer.match.zones[layer.match.hpIndex] === z }));
  layer.isSuppressed = (weaponIndex) => {
    const def = bridge.getWeapons()[weaponIndex];
    return !!(def && layer.resolved.get(def.id)?.suppressed);
  };
  layer.currentStats = (weaponIndex) => {
    const def = bridge.getWeapons()[weaponIndex];
    return def ? layer.resolved.get(def.id) || null : null;
  };
  layer.wallbangRange = (weaponIndex) => wallbangRange(layer.currentStats(weaponIndex)?.penetrationBonus || 0);
  layer.wallbangRetention = (weaponIndex) => wallbangRetention(layer.currentStats(weaponIndex)?.penetrationBonus || 0);
  layer.canWallbang = (weaponIndex) => {
    const def = bridge.getWeapons()[weaponIndex];
    if (!def || def.type !== 'gun') return false;
    return (layer.currentStats(weaponIndex)?.penetrationBonus || 0) > 0.01;
  };
  layer.drawTimeMult = () => layer.perks.drawTimeMult;
  layer.moveSpeedMult = () => layer.perks.moveSpeedMult * (layer.timers.deadSilence > 0 ? 1.1 : 1);

  layer.finishMode = () => {
    if (layer.match) layer.match.active = false;
    layer.match = null;
  };

  /* Record a finished Nightfall-style Crossplay run (Classic, Zombies, Gun Game, Battlefield) in the shared profile. */
  layer.finishCrossplayMatch = ({ won = false, mode = 'classic', seconds = 0, score = 0 } = {}) => {
    const res = finishMatchProfile(layer.profile, { won, mode, seconds, playerScore: score, enemyScore: 0 });
    layer.profile = res.profile;
    saveProfileNow();
    return res.gained;
  };

  layer.applyRecoilRecovery = (dp, dy) => bridge.applyRecoilRecovery(dp, dy);

  layer.nextRecoil = (weaponIndex, ads, crouched) => {
    const def = bridge.getWeapons()[weaponIndex];
    if (!def || def.type !== 'gun') return null;
    const r = layer.recoil;
    const n = r.shotIndex++;
    r.idle = 0; r.wasFiring = true;
    const adsScale = ads ? 0.8 : 1.0;
    const stanceScale = crouched ? 0.82 : 1.0;
    const ramp = Math.min(1.12, 0.72 + n * 0.055);
    const pitch = def.recoilPitch * ramp * adsScale * stanceScale * (0.93 + Math.random() * 0.12);
    const pattern = Math.sin(n * 0.78 + 0.35) * 0.72 + Math.sin(n * 0.31 + 1.7) * 0.35 + (n % 7 === 6 ? (n % 14 === 6 ? 1 : -1) * 0.85 : 0);
    const yaw = def.recoilYaw * pattern * adsScale * (0.8 + Math.random() * 0.4);
    r.pendingPitch += pitch * 0.6;
    r.pendingYaw += yaw * 0.6;
    return { pitch, yaw };
  };

  layer.updateRecoil = (dt, firing) => {
    const r = layer.recoil;
    if (firing) { r.idle = 0; r.wasFiring = true; return; }
    r.idle += dt;
    if (r.wasFiring && r.idle > 0.1 && (r.pendingPitch || r.pendingYaw)) {
      const k = Math.min(1, dt * 7.5);
      const dp = r.pendingPitch * k, dy = r.pendingYaw * k;
      r.pendingPitch -= dp; r.pendingYaw -= dy;
      if (Math.abs(dp) > 1e-7 || Math.abs(dy) > 1e-7) bridge.applyRecoilRecovery(-dp, -dy);
    }
    if (r.idle > 0.42) { r.shotIndex = 0; r.pendingPitch = 0; r.pendingYaw = 0; }
  };

  layer.onFire = (weaponIndex, { suppressed = false, indoor = false } = {}) => {
    const def = bridge.getWeapons()[weaponIndex];
    if (!def) return;
    layer.audio.shot(def.id === 'spas' ? 'spas' : def.sound, { suppressed, indoor });
  };

  layer.incomingDamageMult = (kind = 'bullet') => {
    let mult = 1;
    if (kind === 'explosive') {
      if (layer.timers.trophy > 0 && layer.timers.trophyCd <= 0) {
        layer.timers.trophyCd = 2.5;
        bridge.toast('TROPHY SYSTEM · explosion blocked', 1200);
        layer.audio.cue('field');
        return 0;
      }
      if (layer.perks.explosiveResist) mult *= 1 - layer.perks.explosiveResist;
    }
    return mult;
  };
  layer.enemyAccuracyMult = () => (layer.perks.ghost && layer.lastMoving ? 0.7 : 1);

  layer.onEnemyKilled = (enemy, { headshot = false, source = 'gun', weaponId = null } = {}) => {
    if (!layer.isActive() || !layer.match) return;
    const m = layer.match;
    m.kills += 1;
    m.playerScore += m.mode === 'ffa' || m.mode === 'crossplay' ? 1 : 2;
    if (source === 'gun') {
      const xp = addKillXp(layer.profile, { headshot, weaponId, streak: layer.streaks.kills + 1 });
      layer.profile = xp.profile;
      layer.streaks.kills += 1;
      const unlocked = [];
      for (const def of STREAKS) {
        if (layer.streaks.kills >= def.cost && !layer.streaks.claimed.has(def.cost)) {
          layer.streaks.claimed.add(def.cost);
          layer.streaks.earned[def.id] += 1;
          unlocked.push(def.short);
        }
      }
      if (layer.streaks.kills > 10 && (layer.streaks.kills - 10) % 3 === 0) layer.streaks.earned.uav += 1;
      if (unlocked.length) {
        bridge.toast(`${unlocked.join(' + ')} READY · ${STREAKS.find((s) => s.id === unlocked[0].toLowerCase())?.key || 'F1'} to use`, 2300);
        layer.audio.cue('ready');
      }
      if (layer.perks.scavenger) bridge.scavengerRefill();
      if (layer.perks.quickFix) bridge.quickFix();
      if (layer.timers.deadSilence > 0) layer.timers.deadSilence = Math.max(layer.timers.deadSilence, 8);
      saveProfileNow();
    } else {
      layer.profile.xp += 40;
      saveProfileNow();
    }
    checkScoreEnd();
  };

  layer.onPlayerDeath = () => {
    if (!layer.match) return;
    layer.match.deaths += 1;
    layer.streaks.kills = 0;
    layer.streaks.claimed.clear();
    if (layer.match.mode !== 'ffa' && layer.match.mode !== 'crossplay') layer.match.enemyScore += 2;
    layer.insertion = null;
    layer.recoil.pendingPitch = 0; layer.recoil.pendingYaw = 0;
    layer.timers.deadSilence = 0;
  };
  layer.onPlayerRespawn = () => {
    if (layer.match) layer.insertion = null;
    layer.recoil.shotIndex = 0;
  };

  layer.getRespawnPoint = () => layer.insertion;

  layer.useFieldUpgrade = () => {
    if (!layer.isActive() || !layer.lastSnap?.player) return false;
    if (layer.lastSnap.player.downT > 0) return false;
    if (layer.timers.fieldCd > 0) { bridge.toast(`FIELD UPGRADE · ready in ${Math.ceil(layer.timers.fieldCd)}s`, 1100); return false; }
    const f = FIELD_UPGRADES.find((x) => x.id === layer.profile.fieldUpgrade) || FIELD_UPGRADES[0];
    layer.timers.fieldCd = f.recharge;
    layer.audio.cue('field');
    if (f.id === 'dead_silence') { layer.timers.deadSilence = f.duration; bridge.toast('DEAD SILENCE · active for 15s', 1500); }
    else if (f.id === 'trophy_system') { layer.timers.trophy = f.duration; bridge.toast('TROPHY SYSTEM · 45s defense online', 1500); }
    else if (f.id === 'munitions_box') { bridge.refillAll(); bridge.toast('MUNITIONS BOX · ammo and medkit refilled', 1700); }
    else { layer.insertion = bridge.getInsertionPoint(); bridge.toast('TACTICAL INSERTION · respawn point marked', 1700); }
    return true;
  };

  layer.useStreak = (idOrIndex) => {
    if (!layer.isActive() || !layer.match) { bridge.toast('Killstreaks work in every Crossplay match.', 1500); return false; }
    const def = typeof idOrIndex === 'number' ? STREAKS[idOrIndex] : STREAK_BY_ID[idOrIndex];
    if (!def) return false;
    if (layer.streaks.earned[def.id] <= 0) { bridge.toast(`${def.name.toUpperCase()} · needs ${def.cost} kills in one life`, 1300); return false; }
    if (layer.lastSnap?.player?.downT > 0) return false;
    layer.streaks.earned[def.id] -= 1;
    layer.audio.streak(def.id);
    if (def.id === 'uav') { layer.timers.uav = def.duration; layer.timers.uavSweep = 0; bridge.toast('UAV RECON · enemy radar online for 20s', 1800); }
    else if (def.id === 'missile') {
      const snap = layer.lastSnap;
      const px = snap.player.x, pz = snap.player.z, yaw = snap.player.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const alive = snap.enemies.filter((e) => !e.dead);
      let best = null, bestScore = -Infinity;
      for (const e of alive) {
        const dx = e.x - px, dz = e.z - pz, d = Math.hypot(dx, dz) || 1;
        const align = (dx * fx + dz * fz) / d;
        const score = align * 40 - d * 0.35;
        if (score > bestScore) { bestScore = score; best = e; }
      }
      if (!best) { layer.streaks.earned[def.id] += 1; bridge.toast('CRUISE MISSILE · no target found', 1200); return false; }
      layer.timers.missiles.push({ t: 0.85, x: best.x, z: best.z, radius: 10 });
      bridge.toast('CRUISE MISSILE · inbound on marked target', 2000);
    } else if (def.id === 'sentry') { layer.timers.sentry = def.duration; layer.timers.sentryTick = 0.2; bridge.toast('SENTRY TURRET · online for 45s', 1800); }
    else { layer.timers.chopper = def.duration; layer.timers.chopperTick = 0.2; bridge.toast('ATTACK CHOPPER · overwatch for 40s', 1800); }
    return true;
  };

  function pickTarget(snap, { maxDist = Infinity, random = false } = {}) {
    const px = snap.player.x, pz = snap.player.z;
    const list = snap.enemies.filter((e) => !e.dead && e.hp > 0 && dist2(e.x, e.z, px, pz) <= maxDist);
    if (!list.length) return null;
    if (random) return list[Math.floor(Math.random() * list.length)];
    list.sort((a, b) => dist2(a.x, a.z, px, pz) - dist2(b.x, b.z, px, pz));
    return list[0];
  }

  function checkScoreEnd() {
    const m = layer.match;
    if (!m || m.ended || !m.goal) return;
    if (m.playerScore >= m.goal) endMatch(true);
    else if (m.enemyScore >= m.goal) endMatch(false);
  }

  function endMatch(won) {
    const m = layer.match;
    if (!m || m.ended) return;
    m.ended = true;
    m.active = false;
    const res = finishMatchProfile(layer.profile, { won, playerScore: m.playerScore, enemyScore: m.enemyScore, mode: m.mode, seconds: m.time });
    layer.profile = res.profile;
    saveProfileNow();
    layer.audio.cue(won ? 'ready' : 'fail');
    bridge.endMatch({ won, mode: m.mode, mapId: m.mapId, playerScore: m.playerScore, enemyScore: m.enemyScore, seconds: m.time, kills: m.kills, deaths: m.deaths, xp: res.gained, bestStreak: layer.profile.bestStreak });
  }

  function modeTick(dt, snap) {
    const m = layer.match;
    const alive = snap.player.downT <= 0;
    const px = snap.player.x, pz = snap.player.z;
    const enemies = snap.enemies;
    if (m.mode === 'ffa') {
      m.tickT += dt;
      return;
    }
    if (m.mode === 'domination') {
      for (const z of m.zones) {
        z.blue = alive && dist2(px, pz, z.x, z.z) < z.r ? 1 : 0;
        z.red = 0;
        for (const e of enemies) if (!e.dead && dist2(e.x, e.z, z.x, z.z) < z.r) z.red += 1;
        z.contested = z.blue > 0 && z.red > 0;
        if (!z.contested && (z.blue > 0 || z.red > 0)) {
          const dir = z.blue > 0 ? 1 : -1;
          const rate = 0.25 + 0.05 * Math.min(3, (z.blue > 0 ? z.blue : z.red) - 1);
          z.progress = clamp(z.progress + dir * rate * dt, -1, 1);
          const owner = z.progress >= 1 ? 'blue' : z.progress <= -1 ? 'red' : 'neutral';
          if (owner !== z.owner) {
            const was = z.owner;
            z.owner = owner;
            if (owner !== 'neutral') {
              const pts = 10;
              if (owner === 'blue') m.playerScore += pts; else m.enemyScore += pts;
              bridge.toast(`ZONE ${z.id} ${owner === 'blue' ? 'CAPTURED' : 'LOST'} · +${pts}`, 1500);
              bridge.zonePulse(z.x, z.y, z.z, owner);
              layer.audio.cue(owner === 'blue' ? 'ready' : 'fail');
            } else if (was !== 'neutral') bridge.toast(`ZONE ${z.id} NEUTRALISED`, 1100);
          }
        }
      }
      m.tickT += dt;
      if (m.tickT >= 3) {
        m.tickT -= 3;
        for (const z of m.zones) {
          if (z.owner === 'blue') m.playerScore += 1;
          else if (z.owner === 'red') m.enemyScore += 1;
        }
      }
      checkScoreEnd();
      return;
    }
    // Hardpoint: one active hill. It moves every 45 seconds and becomes neutral.
    m.hpTime -= dt;
    if (m.hpTime <= 0) {
      m.hpIndex = (m.hpIndex + 1) % m.zones.length;
      m.hpTime = 45;
      m.tickT = 0;
      for (const z of m.zones) { z.owner = 'neutral'; z.progress = 0; z.contested = false; z.blue = 0; z.red = 0; }
      bridge.toast(`HARDPOINT MOVED · NEW HILL AT ZONE ${m.zones[m.hpIndex].id}`, 2200);
      layer.audio.cue('ready');
      bridge.hardpointMoved(m.hpIndex);
    }
    const z = m.zones[m.hpIndex];
    z.blue = alive && dist2(px, pz, z.x, z.z) < z.r ? 1 : 0;
    z.red = 0;
    for (const e of enemies) if (!e.dead && dist2(e.x, e.z, z.x, z.z) < z.r) z.red += 1;
    z.contested = z.blue > 0 && z.red > 0;
    if (!z.contested && (z.blue > 0 || z.red > 0)) {
      const dir = z.blue > 0 ? 1 : -1;
      z.progress = clamp(z.progress + dir * (0.3 + 0.05 * Math.min(3, (z.blue > 0 ? z.blue : z.red) - 1)) * dt, -1, 1);
      const owner = z.progress >= 1 ? 'blue' : z.progress <= -1 ? 'red' : 'neutral';
      if (owner !== z.owner) {
        z.owner = owner;
        if (owner !== 'neutral') {
          m.playerScore += owner === 'blue' ? 10 : 0;
          m.enemyScore += owner === 'red' ? 10 : 0;
          bridge.toast(`HARDPOINT ${owner === 'blue' ? 'SECURED' : 'LOST'} · ZONE ${z.id}`, 1500);
          bridge.zonePulse(z.x, z.y, z.z, owner);
          layer.audio.cue(owner === 'blue' ? 'ready' : 'fail');
        }
      }
    }
    m.tickT += dt;
    if (m.tickT >= 1) {
      m.tickT -= 1;
      if (z.owner === 'blue') m.playerScore += 1;
      else if (z.owner === 'red') m.enemyScore += 1;
    }
    checkScoreEnd();
  }

  layer.update = (dt, snap) => {
    layer.lastSnap = snap;
    const speed = Math.hypot(snap.player.vx || 0, snap.player.vz || 0);
    layer.lastMoving = speed > 2;
    layer.updateRecoil(dt, !!snap.firing);
    // Perks work in every mode once equipped. Field upgrade timers run in Vanguard modes.
    const t = layer.timers;
    if (layer.isActive() && layer.match) {
      const m = layer.match;
      m.time += dt;
      if (snap.player.downT > 0) bridge.tickRespawn(dt);
      t.fieldCd = Math.max(0, t.fieldCd - dt);
      t.deadSilence = Math.max(0, t.deadSilence - dt);
      t.trophy = Math.max(0, t.trophy - dt);
      t.trophyCd = Math.max(0, t.trophyCd - dt);
      if (t.uav > 0) { t.uav = Math.max(0, t.uav - dt); t.uavSweep = (t.uavSweep + dt) % 2; }
      if (snap.player.downT <= 0) {
        if (VANGUARD_MODES[m.mode]) modeTick(dt, snap);
        // Cruise missiles
        for (let i = t.missiles.length - 1; i >= 0; i -= 1) {
          const mi = t.missiles[i];
          mi.t -= dt;
          if (mi.t > 0) continue;
          t.missiles.splice(i, 1);
          layer.audio.explosion(1, 1.3);
          bridge.spawnFx(mi.x, snap.player.y + 0.4, mi.z, 'explosion');
          if (Math.hypot(snap.player.x - mi.x, snap.player.z - mi.z) < 9) bridge.damagePlayer(38, 'explosive');
          const hits = snap.enemies.filter((e) => !e.dead && dist2(e.x, e.z, mi.x, mi.z) <= mi.radius);
          hits.sort((a, b) => dist2(a.x, a.z, mi.x, mi.z) - dist2(b.x, b.z, mi.x, mi.z));
          hits.slice(0, 4).forEach((e, idx) => {
            const d = dist2(e.x, e.z, mi.x, mi.z);
            bridge.hitEnemy(e, Math.max(55, 190 - d * 11 - idx * 12), false, 'missile');
          });
        }
        // Sentry turret
        if (t.sentry > 0) {
          t.sentry = Math.max(0, t.sentry - dt);
          t.sentryTick -= dt;
          if (t.sentryTick <= 0) {
            const e = pickTarget(snap, { maxDist: 32 });
            if (e) {
              bridge.fxTracer(e.x, e.z, 'sentry', snap.player);
              bridge.hitEnemy(e, 22 + Math.random() * 8, false, 'sentry');
              layer.audio.shot('mp5', { suppressed: false, gain: 0.22, indoor: true });
              t.sentryTick = 0.58;
            } else t.sentryTick = 0.3;
          }
        }
        // Attack chopper
        if (t.chopper > 0) {
          t.chopper = Math.max(0, t.chopper - dt);
          t.chopperTick -= dt;
          if (t.chopperTick <= 0) {
            const e = pickTarget(snap, { random: true });
            if (e) {
              bridge.fxTracer(e.x, e.z, 'chopper', snap.player);
              bridge.hitEnemy(e, 26 + Math.random() * 10, false, 'chopper');
              layer.audio.shot('m4', { gain: 0.2 });
              t.chopperTick = 0.5;
            } else t.chopperTick = 0.5;
          }
        }
      }
      updateHud(snap);
      drawRadar(snap);
    } else if (el('vgHud') && !el('vgHud').classList.contains('hidden')) {
      el('vgHud').classList.add('hidden');
      el('vgHud').setAttribute('aria-hidden', 'true');
      el('vgHighAlert')?.classList.remove('on');
    }
  };

  /* ------------------------------------------------------------------ */
  /* HUD and radar                                                       */
  /* ------------------------------------------------------------------ */
  function updateHud(snap) {
    const hud = el('vgHud');
    if (!hud || !layer.match) return;
    const m = layer.match;
    hud.classList.remove('hidden');
    hud.setAttribute('aria-hidden', 'false');
    const set = (id, text) => { const n = el(id); if (n && n.textContent !== text) n.textContent = text; };
    const cross = m.mode === 'crossplay';
    const modeName = cross ? `CROSSPLAY · ${CROSSPLAY_MODE_LABELS[m.metaMode] || m.metaMode || 'MIXED'}` : (MODE_LABELS[m.mode] || m.mode);
    set('vgModeName', modeName);
    set('vgGoal', cross ? 'VANGUARD PERKS · STREAKS · FIELD UPGRADE' : m.mode === 'ffa' ? 'FIRST TO 30 KILLS' : 'FIRST TO 200 POINTS');
    set('vgBlue', cross ? `YOU ${m.kills} KILLS` : `${m.mode === 'ffa' ? 'YOU' : 'ALLIED'} ${m.playerScore}`);
    set('vgRed', cross ? `STREAK ${layer.streaks.kills}` : `${m.mode === 'ffa' ? 'BOTS' : 'ENEMY'} ${m.mode === 'ffa' ? '—' : m.enemyScore}`);
    set('vgTimer', fmtTime(m.time));
    const zones = el('vgZones');
    if (zones) {
      zones.style.display = m.mode === 'ffa' || cross ? 'none' : '';
      zones.innerHTML = m.mode === 'ffa' || cross ? '' : m.zones.map((z) => {
        const isActive = m.mode !== 'hardpoint' || m.zones[m.hpIndex] === z;
        const cls = m.mode === 'hardpoint' && !isActive ? 'off' : z.contested ? 'contested' : z.owner;
        const label = m.mode === 'hardpoint' ? `HP ${m.zones.indexOf(z) + 1}` : z.id;
        return `<span class="vg-zone ${cls}" data-zone="${z.id}"><b>${label}</b><i style="width:${Math.round(Math.abs(z.progress) * 100)}%"></i></span>`;
      }).join('');
    }
    let objective = '';
    if (m.mode === 'domination') {
      const held = m.zones.filter((z) => z.owner === 'blue').length;
      objective = `HOLD ZONES · ALLIED ${held}/3 · STAND IN A ZONE TO CAPTURE IT`;
    } else if (m.mode === 'hardpoint') {
      const z = m.zones[m.hpIndex];
      const where = z.owner === 'blue' ? 'SECURED' : z.owner === 'red' ? 'ENEMY HELD' : z.contested ? 'CONTESTED' : 'OPEN';
      objective = `HARDPOINT ${z.id} · ${where} · MOVES IN ${Math.ceil(m.hpTime)}s`;
    } else {
      const next = nextStreak(layer.streaks.kills);
      objective = next ? `NEXT STREAK: ${next.name.toUpperCase()} AT ${next.cost} KILLS · ${layer.streaks.kills}/${next.cost}` : 'ALL STREAKS EARNED · KEEP GOING';
    }
    set('vgObjective', objective);
    set('vgHill', '');
    // Respawn banner
    const respawn = el('vgRespawn');
    if (respawn) {
      const down = snap.player.downT > 0;
      respawn.classList.toggle('hidden', !down);
      if (down) set('vgRespawnText', `Respawning in ${Math.max(0, snap.player.downT).toFixed(1)}s`);
    }
    // Streak dock
    const dock = el('vgStreaks');
    if (dock) {
      const active = { uav: layer.timers.uav, missile: 0, sentry: layer.timers.sentry, chopper: layer.timers.chopper };
      dock.innerHTML = STREAKS.map((s) => {
        const owned = layer.streaks.earned[s.id] | 0;
        const timer = active[s.id] || 0;
        const cls = owned > 0 ? 'ready' : timer > 0 ? 'active' : layer.streaks.kills >= s.cost ? 'earned-used' : '';
        return `<button type="button" class="vg-streak ${cls}" data-streak="${s.id}" title="${s.desc}"><kbd>${s.key}</kbd><span>${s.short}${owned > 1 ? ` ×${owned}` : ''}</span><small>${timer > 0 ? `${Math.ceil(timer)}s` : owned > 0 ? 'READY' : `${Math.min(layer.streaks.kills, s.cost)}/${s.cost}`}</small><i style="width:${Math.round(streakProgress(layer.streaks.kills, s) * 100)}%"></i></button>`;
      }).join('');
    }
    const f = FIELD_UPGRADES.find((x) => x.id === layer.profile.fieldUpgrade) || FIELD_UPGRADES[0];
    set('vgFieldName', f.name.toUpperCase());
    let fstate = 'READY';
    if (layer.timers.fieldCd > 0) fstate = `${Math.ceil(layer.timers.fieldCd)}s`;
    else if (layer.timers.deadSilence > 0) fstate = `ACTIVE ${Math.ceil(layer.timers.deadSilence)}s`;
    else if (layer.timers.trophy > 0) fstate = `ACTIVE ${Math.ceil(layer.timers.trophy)}s`;
    set('vgFieldState', fstate);
    el('vgFieldBtn')?.classList.toggle('ready', layer.timers.fieldCd <= 0);
    // High Alert: a living enemy within 26m is alerted.
    const alertOn = layer.perks.highAlert && snap.player.downT <= 0 && snap.enemies.some((e) => !e.dead && e.alerted && dist2(e.x, e.z, snap.player.x, snap.player.z) < 26);
    hud.classList.toggle('high-alert', !!alertOn);
  }

  function drawRadar(snap) {
    const canvas = el('vgRadar');
    if (!canvas || !layer.match) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, C = W / 2, R = C - 8, rangeM = 36;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(4,8,12,0.86)'; ctx.fillRect(0, 0, W, W);
    // Range rings
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2;
    for (const k of [0.33, 0.66, 1]) { ctx.beginPath(); ctx.arc(C, C, R * k, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(C, C - R); ctx.lineTo(C, C + R); ctx.moveTo(C - R, C); ctx.lineTo(C + R, C); ctx.stroke();
    const yaw = snap.player.yaw || 0;
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const toRadar = (x, z) => {
      const dx = x - snap.player.x, dz = z - snap.player.z;
      const sx = dx * rightX + dz * rightZ;
      const sy = dx * fwdX + dz * fwdZ;
      return [C + (sx / rangeM) * R, C - (sy / rangeM) * R];
    };
    // Zones
    if (layer.match.mode !== 'ffa') {
      for (const z of layer.match.zones) {
        if (layer.match.mode === 'hardpoint' && layer.match.zones[layer.match.hpIndex] !== z) continue;
        const [zx, zy] = toRadar(z.x, z.z);
        ctx.fillStyle = z.owner === 'blue' ? 'rgba(80,170,255,0.32)' : z.owner === 'red' ? 'rgba(255,70,60,0.32)' : z.contested ? 'rgba(255,190,60,0.3)' : 'rgba(255,255,255,0.12)';
        ctx.strokeStyle = z.owner === 'blue' ? '#5ab4ff' : z.owner === 'red' ? '#ff5048' : '#d9dde2';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(zx, zy, Math.max(8, (z.r / rangeM) * R), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = 'bold 19px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(z.id, zx, zy);
      }
    }
    // UAV sweep
    if (layer.timers.uav > 0) {
      const a = (layer.timers.uavSweep / 2) * Math.PI * 2 - Math.PI / 2;
      const grad = ctx.createRadialGradient(C, C, 0, C, C, R);
      grad.addColorStop(0, 'rgba(90,200,255,0.0)'); grad.addColorStop(1, 'rgba(90,200,255,0.3)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.moveTo(C, C); ctx.arc(C, C, R, a, a + 0.55); ctx.closePath(); ctx.fill();
    }
    // Enemies
    const reveal = layer.timers.uav > 0 || layer.perks.tracker;
    for (const e of snap.enemies) {
      if (e.dead) continue;
      const d = dist2(e.x, e.z, snap.player.x, snap.player.z);
      if (!reveal) continue;
      if (!layer.timers.uav && d > 20) continue;
      const [ex, ey] = toRadar(e.x, e.z);
      ctx.fillStyle = e.alerted ? '#ff3b30' : '#ff9a3c';
      ctx.beginPath(); ctx.arc(ex, ey, 6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // Player arrow
    ctx.fillStyle = '#f2f5f7';
    ctx.beginPath(); ctx.moveTo(C, C - 11); ctx.lineTo(C - 7, C + 8); ctx.lineTo(C, C + 4); ctx.lineTo(C + 7, C + 8); ctx.closePath(); ctx.fill();
    // Border and UAV tag
    ctx.strokeStyle = layer.timers.uav > 0 ? 'rgba(90,200,255,0.95)' : 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = layer.timers.uav > 0 ? '#7fd4ff' : 'rgba(255,255,255,0.65)';
    ctx.font = 'bold 19px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(layer.timers.uav > 0 ? `UAV ${Math.ceil(layer.timers.uav)}s` : 'RADAR', C, W - 12);
  }

  /* ------------------------------------------------------------------ */
  /* Debug / tests                                                       */
  /* ------------------------------------------------------------------ */
  layer.getDebugState = () => ({
    profile: JSON.parse(JSON.stringify(layer.profile)),
    rank: rankInfo(layer.profile.xp),
    modalOpen: layer.modalOpen,
    active: layer.isActive(),
    match: layer.match ? {
      mode: layer.match.mode, metaMode: layer.match.metaMode, mapId: layer.match.mapId, playerScore: layer.match.playerScore, enemyScore: layer.match.enemyScore, goal: layer.match.goal,
      ended: layer.match.ended, time: +layer.match.time.toFixed(2), hpIndex: layer.match.hpIndex, hpTime: +layer.match.hpTime.toFixed(1),
      zones: layer.match.zones.map((z) => ({ id: z.id, owner: z.owner, progress: +z.progress.toFixed(2), contested: z.contested, x: +z.x.toFixed(1), z: +z.z.toFixed(1) })),
    } : null,
    streaks: { kills: layer.streaks.kills, earned: { ...layer.streaks.earned } },
    timers: { uav: +layer.timers.uav.toFixed(1), sentry: +layer.timers.sentry.toFixed(1), chopper: +layer.timers.chopper.toFixed(1), fieldCd: +layer.timers.fieldCd.toFixed(1), deadSilence: +layer.timers.deadSilence.toFixed(1), trophy: +layer.timers.trophy.toFixed(1) },
    fieldUpgrade: layer.profile.fieldUpgrade,
    insertion: !!layer.insertion,
    audio: layer.audio.getState(),
    resolved: Object.fromEntries([...layer.resolved.entries()].map(([k, v]) => [k, { ids: v.ids, magSize: v.magSize, damage: v.damage, recoilPitch: v.recoilPitch, suppressed: v.suppressed, penetrationBonus: v.penetrationBonus }])),
  });

  layer.init = () => {
    buildHud();
    bindHub();
    refreshHub();
  };

  layer.refreshHub = refreshHub;
  layer.applyWeapons = applyWeapons;
  layer.links = LINKS;
  layer.playerName = PLAYER_NAME;

  return layer;
}
