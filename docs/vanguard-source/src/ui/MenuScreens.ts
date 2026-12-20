import type { GameModeId, Settings } from '../core/GameTypes';
import { DEFAULT_SETTINGS } from '../core/GameTypes';
import {
  DEFAULT_BINDINGS, REBINDABLE_ACTIONS, keyLabel, type Action,
} from '../core/InputManager';
import type { LoadoutManager } from '../player/LoadoutManager';
import type { ProgressionSystem } from '../systems/ProgressionSystem';
import { CAMO_IDS, CAMO_INFO, WEAPONS, WEAPON_ORDER } from '../weapons/WeaponDefinitions';
import type { GunsmithUI } from './GunsmithUI';

export interface ResultsSummary {
  modeTitle: string;
  title: string;
  subtitle: string;
  won: boolean;
  kills: number;
  deaths: number;
  score: string;
  xpGained: number;
  levelBefore: number;
  levelAfter: number;
  newCamos: Array<{ weapon: string; camo: string }>;
  bestStreak: number;
}

export interface MenuCallbacks {
  onQuickPlay: () => void;
  onStartMode: (mode: GameModeId) => void;
  onResume: () => void;
  onRestart: () => void;
  onQuit: () => void;
  onSettingsChanged: (settings: Settings) => void;
  onLoadoutChanged: () => void;
}

type PanelId = 'none' | 'main' | 'modes' | 'gunsmith' | 'barracks' | 'settings' | 'pause' | 'results';

const MODE_CARDS: Array<{ id: GameModeId; name: string; tag: string; blurb: string; meta: string; accent: string }> = [
  { id: 'tdm', name: 'TEAM DEATHMATCH', tag: 'CORE', blurb: '6v6 tactical skirmish across the Cargo Yard, Courtyard and Shoot-House. Dynamic spawn flipping.', meta: 'FIRST TO 75 KILLS · 6v6', accent: '#f2b24c' },
  { id: 'ffa', name: 'FREE-FOR-ALL', tag: 'SOLO', blurb: 'Eight operators, no allies. Fast respawns and pure gunskill in the Killhouse.', meta: 'FIRST TO 30 KILLS · 8 SOLO', accent: '#ff7a52' },
  { id: 'domination', name: 'DOMINATION', tag: 'OBJECTIVE', blurb: 'Capture and hold flags A, B and C. Each held flag banks score every second.', meta: 'FIRST TO 200 POINTS · 6v6', accent: '#5fd8c8' },
  { id: 'hardpoint', name: 'HARDPOINT', tag: 'ROTATION', blurb: 'A contested hill rotates every 55 seconds. Own the zone to bank points for your team.', meta: 'FIRST TO 250 POINTS · 5v6', accent: '#b89bff' },
  { id: 'zombies', name: 'ZOMBIES SURVIVAL', tag: 'PVE', blurb: 'Endless night horde in Sector 7. Earn points for wall-buys, Perk-a-Cola machines, Mystery Box and Pack-a-Punch.', meta: 'ENDLESS ROUNDS · SOLO', accent: '#ff4a52' },
];

/**
 * DOM menu system: live-background main menu, mode select, pause, results,
 * barracks (stats + camo progress), settings (sensitivity, ADS, FOV, volume,
 * graphics, keybinds) and the Gunsmith host panel.
 */
export class MenuScreens {
  readonly root: HTMLElement;
  readonly gunsmithMount: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly gunsmithPanelEl: HTMLElement;
  private readonly gunsmithTitleEl: HTMLElement;
  private gunsmith: GunsmithUI | null = null;
  private panel: PanelId = 'none';
  private settingsReturn: 'main' | 'pause' = 'main';
  private results: ResultsSummary | null = null;
  private listeningAction: Action | null = null;
  private keyCaptureHandler: ((e: KeyboardEvent) => void) | null = null;
  private pauseMeta = '';

  constructor(
    uiRoot: HTMLElement,
    private readonly settings: Settings,
    private readonly callbacks: MenuCallbacks,
    private readonly loadout: LoadoutManager,
    private readonly progression: ProgressionSystem,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'menu-root';
    this.root.className = 'menu-root hidden';
    this.root.innerHTML = `
      <div class="menu-shade"></div>
      <div class="menu-panel" id="menu-panel"></div>
      <div class="gunsmith-panel" id="gunsmith-panel">
        <div class="gs-header">
          <div class="gs-header-brand"><span class="brand-mark">V</span><div><div class="gs-header-title">GUNSMITH</div><div class="gs-header-sub">ARMORY // LIVE PROCEDURAL WORKBENCH</div></div></div>
          <div class="gs-header-mid" id="gs-header-title"></div>
          <button class="btn ghost" id="gs-back">◀ BACK TO MENU</button>
        </div>
        <div class="gunsmith-mount" id="gunsmith-mount"></div>
      </div>
    `;
    uiRoot.appendChild(this.root);
    this.panelEl = this.root.querySelector('#menu-panel')!;
    this.gunsmithPanelEl = this.root.querySelector('#gunsmith-panel')!;
    this.gunsmithMount = this.root.querySelector('#gunsmith-mount')!;
    this.gunsmithTitleEl = this.root.querySelector('#gs-header-title')!;
    this.root.querySelector('#gs-back')!.addEventListener('click', () => {
      this.toggleGunsmith(false);
      this.showMain();
    });
  }

  attachGunsmith(ui: GunsmithUI): void {
    this.gunsmith = ui;
  }

  get currentPanel(): PanelId {
    return this.panel;
  }

  get isOpen(): boolean {
    return this.panel !== 'none';
  }

  private clearKeyCapture(): void {
    if (this.keyCaptureHandler) {
      window.removeEventListener('keydown', this.keyCaptureHandler, true);
      this.keyCaptureHandler = null;
    }
    this.listeningAction = null;
  }

  private toggleGunsmith(open: boolean): void {
    this.gunsmithPanelEl.classList.toggle('open', open);
    if (open) {
      this.gunsmithTitleEl.textContent = `${this.loadout.primary.shortName} // ${this.loadout.secondary.shortName}`;
      this.gunsmith?.setVisible(true);
    } else {
      this.gunsmith?.setVisible(false);
    }
  }

  hide(): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.panel = 'none';
    this.root.classList.add('hidden');
    this.panelEl.innerHTML = '';
  }

  showMain(): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.panel = 'main';
    this.root.classList.remove('hidden');
    this.root.dataset.panel = 'main';
    this.renderMain();
  }

  private showModes(): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.panel = 'modes';
    this.root.classList.remove('hidden');
    this.renderModes();
  }

  showGunsmith(): void {
    this.clearKeyCapture();
    this.panel = 'gunsmith';
    this.root.classList.remove('hidden');
    this.panelEl.innerHTML = '';
    this.root.dataset.panel = 'gunsmith';
    this.toggleGunsmith(true);
  }

  private showBarracks(): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.panel = 'barracks';
    this.root.classList.remove('hidden');
    this.renderBarracks();
  }

  private showSettings(from: 'main' | 'pause'): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.settingsReturn = from;
    this.panel = 'settings';
    this.root.classList.remove('hidden');
    this.renderSettings();
  }

  showPause(meta = ''): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.pauseMeta = meta;
    this.panel = 'pause';
    this.root.classList.remove('hidden');
    this.renderPause();
  }

  showResults(summary: ResultsSummary): void {
    this.clearKeyCapture();
    this.toggleGunsmith(false);
    this.results = summary;
    this.panel = 'results';
    this.root.classList.remove('hidden');
    this.renderResults();
  }

  private xpBar(level: number, xpIntoLevel: number, xpForLevel: number): string {
    const pct = Math.max(0, Math.min(100, Math.round((xpIntoLevel / Math.max(1, xpForLevel)) * 100)));
    return `<div class="xp-wrap"><div class="xp-head"><span>LEVEL ${level}</span><span class="dim">${xpIntoLevel} / ${xpForLevel} XP</span></div><div class="xp-bar"><div style="width:${pct}%"></div></div></div>`;
  }

  private renderMain(): void {
    const p = this.progression;
    this.panelEl.innerHTML = `
      <div class="main-layout">
        <div class="main-left">
          <div class="live-tag"><span class="live-dot"></span> LIVE ARENA FEED · SECTOR 7</div>
          <div class="brand-title">PROJECT<br><span>VANGUARD</span></div>
          <div class="brand-sub">COMPLETE EDITION <span class="dim">// TACTICAL OPERATIONS</span></div>
          <div class="main-buttons">
            <button class="btn primary big" data-act="quick">▶ QUICK PLAY <span class="btn-tag">TEAM DEATHMATCH</span></button>
            <button class="btn" data-act="modes">SELECT MODE</button>
            <button class="btn" data-act="gunsmith">GUNSMITH <span class="btn-tag">8 WEAPONS · ATTACHMENTS</span></button>
            <button class="btn" data-act="barracks">BARRACKS</button>
            <button class="btn" data-act="settings">SETTINGS</button>
          </div>
          <div class="player-card">
            <div class="pc-rank">LV ${p.level}</div>
            ${this.xpBar(p.level, p.xpIntoLevel, p.xpForLevel)}
            <div class="pc-stats"><span>KILLS <b>${p.data.totalKills}</b></span><span>WINS <b>${p.data.wins}</b></span><span>MATCHES <b>${p.data.matches}</b></span></div>
          </div>
        </div>
        <div class="main-right">
          <div class="loadout-brief">
            <div class="lb-head">ACTIVE LOADOUT</div>
            <div class="lb-row"><span class="lb-k">PRIMARY</span><span class="lb-v">${this.loadout.primary.name}</span></div>
            <div class="lb-row"><span class="lb-k">SECONDARY</span><span class="lb-v">${this.loadout.secondary.name}</span></div>
            <div class="lb-row"><span class="lb-k">PERKS</span><span class="lb-v">${this.loadout.data.perks.join(' · ').toUpperCase()}</span></div>
            <div class="lb-row"><span class="lb-k">FIELD UPGRADE</span><span class="lb-v">${this.loadout.data.fieldUpgrade.replace('_', ' ').toUpperCase()}</span></div>
          </div>
          <div class="controls-hint">
            <div><b>WASD</b> MOVE · <b>SHIFT</b> SPRINT / TAC-SPRINT · <b>SPACE</b> JUMP / MANTLE</div>
            <div><b>C</b> CROUCH / SLIDE / DIVE · <b>RMB</b> ADS · <b>R</b> RELOAD · <b>B</b> FIRE MODE</div>
            <div><b>G</b> LETHAL · <b>Q</b> TACTICAL · <b>X</b> FIELD UPGRADE · <b>1-4</b> KILLSTREAKS · <b>TAB</b> SCOREBOARD</div>
          </div>
        </div>
      </div>
    `;
    this.panelEl.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'quick') this.callbacks.onQuickPlay();
        else if (act === 'modes') this.showModes();
        else if (act === 'gunsmith') this.showGunsmith();
        else if (act === 'barracks') this.showBarracks();
        else if (act === 'settings') this.showSettings('main');
      });
    });
  }

  private renderModes(): void {
    this.panelEl.innerHTML = `
      <div class="sub-layout">
        <div class="sub-head">
          <button class="btn ghost" data-act="back">◀ BACK</button>
          <div><div class="sub-title">SELECT OPERATION</div><div class="sub-sub">KILLHOUSE // SECTOR 7 · 90m × 64m THREE-LANE ARENA</div></div>
        </div>
        <div class="mode-grid">
          ${MODE_CARDS.map((m) => `
            <div class="mode-card" style="--accent:${m.accent}">
              <div class="mc-top"><span class="mc-tag">${m.tag}</span><span class="mc-meta">${m.meta}</span></div>
              <div class="mc-name">${m.name}</div>
              <div class="mc-blurb">${m.blurb}</div>
              <button class="btn primary" data-mode="${m.id}">DEPLOY ▶</button>
            </div>`).join('')}
        </div>
      </div>
    `;
    this.panelEl.querySelector('[data-act="back"]')!.addEventListener('click', () => this.showMain());
    this.panelEl.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as GameModeId;
        this.hide();
        this.callbacks.onStartMode(mode);
      });
    });
  }

  private renderPause(): void {
    this.panelEl.innerHTML = `
      <div class="pause-layout">
        <div class="pause-card">
          <div class="live-tag">OPERATION PAUSED</div>
          <div class="sub-title">TACTICAL HOLD</div>
          <div class="sub-sub">${this.pauseMeta || 'SECTOR 7'}</div>
          <div class="main-buttons">
            <button class="btn primary big" data-act="resume">▶ RESUME OPERATION</button>
            <button class="btn" data-act="restart">RESTART MATCH</button>
            <button class="btn" data-act="settings">SETTINGS</button>
            <button class="btn danger" data-act="quit">QUIT TO MAIN MENU</button>
          </div>
        </div>
      </div>
    `;
    this.panelEl.querySelector('[data-act="resume"]')!.addEventListener('click', () => this.callbacks.onResume());
    this.panelEl.querySelector('[data-act="restart"]')!.addEventListener('click', () => this.callbacks.onRestart());
    this.panelEl.querySelector('[data-act="settings"]')!.addEventListener('click', () => this.showSettings('pause'));
    this.panelEl.querySelector('[data-act="quit"]')!.addEventListener('click', () => this.callbacks.onQuit());
  }

  private renderResults(): void {
    const r = this.results;
    if (!r) return;
    const camos = r.newCamos.length > 0
      ? r.newCamos.map((c) => `<span class="camo-unlock">${c.camo.toUpperCase()} · ${c.weapon}</span>`).join('')
      : '<span class="dim">NO NEW CAMO UNLOCKS — KEEP FIGHTING</span>';
    this.panelEl.innerHTML = `
      <div class="results-layout">
        <div class="results-card ${r.won ? 'win' : 'lose'}">
          <div class="res-mode">${r.modeTitle}</div>
          <div class="res-title">${r.title}</div>
          <div class="res-sub">${r.subtitle}</div>
          <div class="res-stats">
            <div><span class="k">KILLS</span><span class="v">${r.kills}</span></div>
            <div><span class="k">DEATHS</span><span class="v">${r.deaths}</span></div>
            <div><span class="k">SCORE</span><span class="v">${r.score}</span></div>
            <div><span class="k">BEST STREAK</span><span class="v">${r.bestStreak}</span></div>
          </div>
          <div class="res-xp">
            <div class="res-xp-gain">+${r.xpGained} XP</div>
            ${this.xpBar(r.levelAfter, this.progression.xpIntoLevel, this.progression.xpForLevel)}
            ${r.levelAfter > r.levelBefore ? `<div class="level-up">LEVEL UP! LV ${r.levelBefore} → LV ${r.levelAfter}</div>` : ''}
          </div>
          <div class="res-camos"><div class="lb-head">CAMO PROGRESS</div><div class="camo-list">${camos}</div></div>
          <div class="res-buttons">
            <button class="btn primary big" data-act="again">▶ PLAY AGAIN</button>
            <button class="btn" data-act="menu">MAIN MENU</button>
          </div>
        </div>
      </div>
    `;
    this.panelEl.querySelector('[data-act="again"]')!.addEventListener('click', () => this.callbacks.onRestart());
    this.panelEl.querySelector('[data-act="menu"]')!.addEventListener('click', () => this.callbacks.onQuit());
  }

  private renderBarracks(): void {
    const p = this.progression.data;
    const kd = p.totalDeaths > 0 ? (p.totalKills / p.totalDeaths).toFixed(2) : p.totalKills > 0 ? p.totalKills.toFixed(2) : '0.00';
    const weaponRows = WEAPON_ORDER.map((id) => {
      const def = WEAPONS[id]!;
      const wp = this.progression.getWeapon(id);
      const nextCamo = CAMO_IDS.find((c) => !this.progression.isCamoUnlocked(id, c));
      const chip = nextCamo
        ? `${CAMO_INFO[nextCamo].name.toUpperCase()} ${Math.min(wp.kills, CAMO_INFO[nextCamo].kills)}/${CAMO_INFO[nextCamo].kills}`
        : 'ALL CAMOS UNLOCKED';
      return `<div class="br-weapon">
        <div class="br-name"><b>${def.shortName}</b><span class="dim">${def.className}</span></div>
        <div class="br-num"><span>LV ${wp.level}</span><span>${wp.kills} KILLS</span><span>${wp.headshots} HS</span></div>
        <div class="br-camo">${chip}</div>
      </div>`;
    }).join('');
    this.panelEl.innerHTML = `
      <div class="sub-layout">
        <div class="sub-head">
          <button class="btn ghost" data-act="back">◀ BACK</button>
          <div><div class="sub-title">BARRACKS</div><div class="sub-sub">OPERATOR RECORD // CAREER TELEMETRY</div></div>
        </div>
        <div class="barracks-grid">
          <div class="br-card">
            <div class="br-level">LV ${p.level}</div>
            ${this.xpBar(p.level, this.progression.xpIntoLevel, this.progression.xpForLevel)}
            <div class="br-stats">
              <div><span>KILLS</span><b>${p.totalKills}</b></div>
              <div><span>DEATHS</span><b>${p.totalDeaths}</b></div>
              <div><span>K/D</span><b>${kd}</b></div>
              <div><span>HEADSHOTS</span><b>${p.headshots}</b></div>
              <div><span>WINS</span><b>${p.wins}</b></div>
              <div><span>MATCHES</span><b>${p.matches}</b></div>
              <div><span>BEST STREAK</span><b>${p.bestStreak}</b></div>
              <div><span>MODES PLAYED</span><b>${Object.keys(p.modesPlayed).length}</b></div>
            </div>
            <div class="br-reset"><button class="btn ghost small" data-act="reset">RESET PROGRESS</button></div>
          </div>
          <div class="br-card weapons">
            <div class="lb-head">WEAPON MASTERY // CAMO TRACKS</div>
            ${weaponRows}
          </div>
        </div>
      </div>
    `;
    this.panelEl.querySelector('[data-act="back"]')!.addEventListener('click', () => this.showMain());
    this.panelEl.querySelector('[data-act="reset"]')!.addEventListener('click', () => {
      if (window.confirm('Reset all local progress and camo unlocks?')) {
        this.progression.reset();
        this.renderBarracks();
      }
    });
  }

  private renderSettings(): void {
    const s = this.settings;
    const bindingFor = (a: Action): string => s.bindings[a] ?? DEFAULT_BINDINGS[a];
    const keyRows = REBINDABLE_ACTIONS.map((a) => `
      <button class="keybind${this.listeningAction === a ? ' listening' : ''}" data-action="${a}">
        <span class="kb-action">${a.replace(/([A-Z])/g, ' $1').toUpperCase()}</span>
        <span class="kb-key">${this.listeningAction === a ? 'PRESS KEY…' : keyLabel(bindingFor(a))}</span>
      </button>`).join('');
    this.panelEl.innerHTML = `
      <div class="sub-layout settings-layout">
        <div class="sub-head">
          <button class="btn ghost" data-act="back">◀ BACK</button>
          <div><div class="sub-title">SETTINGS</div><div class="sub-sub">CONTROLS · AUDIO · GRAPHICS · KEYBINDS</div></div>
        </div>
        <div class="settings-grid">
          <div class="set-card">
            <div class="lb-head">CONTROLS</div>
            <label class="set-row"><span>MOUSE SENSITIVITY <b id="val-sens">${s.sensitivity.toFixed(2)}</b></span><input type="range" min="0.2" max="3" step="0.05" value="${s.sensitivity}" data-setting="sensitivity"></label>
            <label class="set-row"><span>ADS SENSITIVITY MULTIPLIER <b id="val-ads">${s.adsMultiplier.toFixed(2)}</b></span><input type="range" min="0.3" max="1.2" step="0.05" value="${s.adsMultiplier}" data-setting="adsMultiplier"></label>
            <label class="set-row"><span>FIELD OF VIEW <b id="val-fov">${Math.round(s.fov)}°</b></span><input type="range" min="75" max="115" step="1" value="${s.fov}" data-setting="fov"></label>
          </div>
          <div class="set-card">
            <div class="lb-head">AUDIO &amp; GRAPHICS</div>
            <label class="set-row"><span>MASTER VOLUME <b id="val-vol">${Math.round(s.volume * 100)}%</b></span><input type="range" min="0" max="1" step="0.02" value="${s.volume}" data-setting="volume"></label>
            <label class="set-row inline"><span>MUTE ALL AUDIO</span><input type="checkbox" data-setting="muted" ${s.muted ? 'checked' : ''}></label>
            <label class="set-row inline"><span>GRAPHICS QUALITY</span>
              <select data-setting="quality"><option value="high"${s.quality === 'high' ? ' selected' : ''}>HIGH · BLOOM + SHADOWS</option><option value="low"${s.quality === 'low' ? ' selected' : ''}>LOW · PERFORMANCE</option></select>
            </label>
            <label class="set-row inline"><span>SHOW FPS COUNTER</span><input type="checkbox" data-setting="showFps" ${s.showFps ? 'checked' : ''}></label>
          </div>
          <div class="set-card keybinds-card">
            <div class="lb-head">KEYBINDS <span class="dim">CLICK A BINDING, THEN PRESS A KEY</span></div>
            <div class="keybind-grid">${keyRows}</div>
            <button class="btn ghost small" data-act="resetkeys">RESET KEYBINDS</button>
          </div>
        </div>
      </div>
    `;

    this.panelEl.querySelector('[data-act="back"]')!.addEventListener('click', () => {
      this.clearKeyCapture();
      if (this.settingsReturn === 'pause') this.showPause(this.pauseMeta);
      else this.showMain();
    });

    this.panelEl.querySelectorAll<HTMLInputElement>('input[type="range"][data-setting]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.setting as 'sensitivity' | 'adsMultiplier' | 'fov' | 'volume';
        const value = Number(input.value);
        if (key === 'sensitivity') { s.sensitivity = value; const el = this.panelEl.querySelector('#val-sens'); if (el) el.textContent = value.toFixed(2); }
        else if (key === 'adsMultiplier') { s.adsMultiplier = value; const el = this.panelEl.querySelector('#val-ads'); if (el) el.textContent = value.toFixed(2); }
        else if (key === 'fov') { s.fov = value; const el = this.panelEl.querySelector('#val-fov'); if (el) el.textContent = `${Math.round(value)}°`; }
        else { s.volume = value; const el = this.panelEl.querySelector('#val-vol'); if (el) el.textContent = `${Math.round(value * 100)}%`; }
        this.callbacks.onSettingsChanged({ ...s, bindings: { ...s.bindings } });
      });
    });
    this.panelEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-setting]').forEach((input) => {
      input.addEventListener('change', () => {
        if (input.dataset.setting === 'muted') s.muted = input.checked;
        else if (input.dataset.setting === 'showFps') s.showFps = input.checked;
        this.callbacks.onSettingsChanged({ ...s, bindings: { ...s.bindings } });
      });
    });
    this.panelEl.querySelectorAll<HTMLSelectElement>('select[data-setting]').forEach((sel) => {
      sel.addEventListener('change', () => {
        if (sel.dataset.setting === 'quality') s.quality = sel.value === 'low' ? 'low' : 'high';
        this.callbacks.onSettingsChanged({ ...s, bindings: { ...s.bindings } });
      });
    });
    this.panelEl.querySelectorAll<HTMLButtonElement>('.keybind').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.clearKeyCapture();
        const action = btn.dataset.action as Action;
        this.listeningAction = action;
        this.renderSettings();
        this.keyCaptureHandler = (e: KeyboardEvent) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.code === 'Escape') {
            this.clearKeyCapture();
            this.renderSettings();
            return;
          }
          s.bindings = { ...s.bindings, [action]: e.code };
          this.clearKeyCapture();
          this.callbacks.onSettingsChanged({ ...s, bindings: { ...s.bindings } });
          this.renderSettings();
        };
        window.addEventListener('keydown', this.keyCaptureHandler, true);
      });
    });
    this.panelEl.querySelector('[data-act="resetkeys"]')!.addEventListener('click', () => {
      s.bindings = {};
      this.clearKeyCapture();
      this.callbacks.onSettingsChanged({ ...s, bindings: {} });
      this.renderSettings();
    });
    void DEFAULT_SETTINGS;
  }
}
