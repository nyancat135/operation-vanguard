import type { WeaponHudState } from '../weapons/WeaponController';
import type { ModeSnapshot } from '../core/GameTypes';

export type RadarBlipKind = 'ally' | 'enemy' | 'zombie' | 'uav';

export interface RadarBlip {
  x: number;
  z: number;
  kind: RadarBlipKind;
  yaw?: number;
}

export interface HudStreakSlot {
  name: string;
  key: string;
  count: number;
  active: boolean;
}

export interface HudFrame {
  mode: ModeSnapshot;
  weapon: WeaponHudState;
  yaw: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  lethalName: string;
  lethalCount: number;
  tacticalName: string;
  tacticalCount: number;
  fieldUpgrade: { name: string; progress: number; ready: boolean; active: boolean; activeSeconds: number };
  streaks: HudStreakSlot[];
  radar: RadarBlip[];
  uavActive: boolean;
  uavSweep: number;
  prompt: string;
  respawnText: string;
  showFps: boolean;
  fps: number;
  zombiePoints?: number;
  roundMessage?: string;
}

export interface ScoreRow {
  name: string;
  teamLabel: string;
  team: number;
  value: string;
  sub: string;
  highlight: boolean;
}

interface Notice {
  text: string;
  tone: 'info' | 'good' | 'warn' | 'bad';
  ttl: number;
  max: number;
}

interface FeedRow {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
  playerInvolved: boolean;
  playerKiller: boolean;
  ttl: number;
}

interface Ping {
  x: number;
  z: number;
  ttl: number;
  kind: 'gunfire' | 'uav';
}

const TEAM_COLORS: Record<number, string> = { 0: '#5fd8c8', 1: '#ff5c4a', 2: '#ffd76a' };

/**
 * Minimalist diegetic HUD: circular radar minimap, rotating compass ribbon with
 * gunfire pings, score widget, ammo/equipment/killstreak cluster, health bar,
 * notifications, killfeed, interaction prompt, respawn overlay and Tab scoreboard.
 */
export class HUDManager {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private visible = false;
  private time = 0;
  private yaw = 0;
  private lastFrame: HudFrame | null = null;
  private readonly notices: Notice[] = [];
  private readonly feed: FeedRow[] = [];
  private readonly pings: Ping[] = [];
  private feedSeq = 1;
  private bannerText = '';
  private bannerTone: 'info' | 'good' | 'warn' | 'bad' = 'info';
  private bannerTtl = 0;
  private bannerMax = 1;
  private killcam = false;
  private scoreboardOpen = false;
  private scoreRows: ScoreRow[] = [];
  private lastScoreKey = '';
  private lastScoreHtml = '';
  private lastFeedKey = '';
  private lastNoticeKey = '';

  // DOM references.
  private readonly scoreEl: HTMLElement;
  private readonly killfeedEl: HTMLElement;
  private readonly noticesEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly respawnEl: HTMLElement;
  private readonly killcamEl: HTMLElement;
  private readonly hpFillEl: HTMLElement;
  private readonly hpNumEl: HTMLElement;
  private readonly armorWrapEl: HTMLElement;
  private readonly armorFillEl: HTMLElement;
  private readonly weaponNameEl: HTMLElement;
  private readonly ammoEl: HTMLElement;
  private readonly fireModeEl: HTMLElement;
  private readonly reloadBarEl: HTMLElement;
  private readonly reloadFillEl: HTMLElement;
  private readonly lethalEl: HTMLElement;
  private readonly tacticalEl: HTMLElement;
  private readonly fieldNameEl: HTMLElement;
  private readonly fieldFillEl: HTMLElement;
  private readonly fieldStateEl: HTMLElement;
  private readonly streakEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly scoreboardEl: HTMLElement;
  private readonly scoreboardBodyEl: HTMLElement;
  private readonly deathEl: HTMLElement;
  private readonly frostEl: HTMLElement;

  constructor(uiRoot: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.className = 'hud hidden';
    this.root.innerHTML = `
      <canvas id="hud-canvas" class="hud-canvas"></canvas>
      <div class="hud-score" id="hud-score"></div>
      <div class="hud-radar-label">SECTOR 7 // TAC-NET</div>
      <div class="hud-killfeed" id="hud-killfeed"></div>
      <div class="hud-notices" id="hud-notices"></div>
      <div class="hud-banner" id="hud-banner"></div>
      <div class="hud-prompt" id="hud-prompt"></div>
      <div class="hud-respawn" id="hud-respawn"></div>
      <div class="hud-killcam" id="hud-killcam">◉ FINAL KILLCAM</div>
      <div class="hud-fps" id="hud-fps"></div>
      <div class="hud-vitals">
        <div class="hud-label">VITALS</div>
        <div class="hud-hp-row"><div class="hud-bar"><div class="hud-bar-fill hp" id="hud-hp-fill"></div></div><span id="hud-hp-num">100</span></div>
        <div class="hud-armor-row" id="hud-armor"><span class="hud-label">ARMOR</span><div class="hud-bar small"><div class="hud-bar-fill armor" id="hud-armor-fill"></div></div></div>
      </div>
      <div class="hud-weapon">
        <div class="hud-weapon-top"><span id="hud-weapon-name">M4A1-S</span><span class="hud-mode" id="hud-firemode">AUTO</span></div>
        <div class="hud-ammo" id="hud-ammo">30<span>| 120</span></div>
        <div class="hud-reload" id="hud-reload"><div class="hud-reload-fill" id="hud-reload-fill"></div></div>
        <div class="hud-equip-row">
          <div class="hud-equip-item"><span class="key">G</span><span id="hud-lethal">FRAG ×2</span></div>
          <div class="hud-equip-item"><span class="key">Q</span><span id="hud-tactical">FLASH ×2</span></div>
        </div>
      </div>
      <div class="hud-field">
        <div class="hud-field-head"><span class="key">X</span><span id="hud-field-name">DEAD SILENCE</span><span id="hud-field-state">READY</span></div>
        <div class="hud-bar small"><div class="hud-bar-fill field" id="hud-field-fill"></div></div>
      </div>
      <div class="hud-streaks" id="hud-streaks"></div>
      <div class="hud-scoreboard hidden" id="hud-scoreboard">
        <div class="scoreboard-head"><span>FIELD OPERATIONS // SCOREBOARD</span><span class="dim">HOLD TAB</span></div>
        <div class="scoreboard-cols"><span>OPERATOR</span><span>ELEMENT</span><span>SCORE</span><span>DETAIL</span></div>
        <div id="hud-scoreboard-body"></div>
      </div>
      <div class="hud-death-vignette" id="hud-death"></div>
      <div class="hud-fx-frost" id="hud-frost"></div>
    `;
    uiRoot.appendChild(this.root);
    this.canvas = this.root.querySelector<HTMLCanvasElement>('#hud-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.scoreEl = this.root.querySelector('#hud-score')!;
    this.killfeedEl = this.root.querySelector('#hud-killfeed')!;
    this.noticesEl = this.root.querySelector('#hud-notices')!;
    this.bannerEl = this.root.querySelector('#hud-banner')!;
    this.promptEl = this.root.querySelector('#hud-prompt')!;
    this.respawnEl = this.root.querySelector('#hud-respawn')!;
    this.killcamEl = this.root.querySelector('#hud-killcam')!;
    this.hpFillEl = this.root.querySelector('#hud-hp-fill')!;
    this.hpNumEl = this.root.querySelector('#hud-hp-num')!;
    this.armorWrapEl = this.root.querySelector('#hud-armor')!;
    this.armorFillEl = this.root.querySelector('#hud-armor-fill')!;
    this.weaponNameEl = this.root.querySelector('#hud-weapon-name')!;
    this.ammoEl = this.root.querySelector('#hud-ammo')!;
    this.fireModeEl = this.root.querySelector('#hud-firemode')!;
    this.reloadBarEl = this.root.querySelector('#hud-reload')!;
    this.reloadFillEl = this.root.querySelector('#hud-reload-fill')!;
    this.lethalEl = this.root.querySelector('#hud-lethal')!;
    this.tacticalEl = this.root.querySelector('#hud-tactical')!;
    this.fieldNameEl = this.root.querySelector('#hud-field-name')!;
    this.fieldFillEl = this.root.querySelector('#hud-field-fill')!;
    this.fieldStateEl = this.root.querySelector('#hud-field-state')!;
    this.streakEl = this.root.querySelector('#hud-streaks')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.scoreboardEl = this.root.querySelector('#hud-scoreboard')!;
    this.scoreboardBodyEl = this.root.querySelector('#hud-scoreboard-body')!;
    this.deathEl = this.root.querySelector('#hud-death')!;
    this.frostEl = this.root.querySelector('#hud-frost')!;
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  resize = (): void => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, window.innerWidth);
    this.h = Math.max(1, window.innerHeight);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
  };

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
  }

  get isVisible(): boolean {
    return this.visible;
  }

  clearTransient(): void {
    this.notices.length = 0;
    this.feed.length = 0;
    this.pings.length = 0;
    this.bannerTtl = 0;
    this.bannerText = '';
    this.setKillcam(false);
  }

  pushNotice(text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info', duration = 3.0): void {
    this.notices.push({ text, tone, ttl: duration, max: duration });
    if (this.notices.length > 5) this.notices.shift();
  }

  pushKillFeed(killer: string, victim: string, weapon: string, headshot: boolean, playerInvolved: boolean, playerKiller: boolean): void {
    this.feed.push({ id: this.feedSeq++, killer, victim, weapon, headshot, playerInvolved, playerKiller, ttl: 5.2 });
    if (this.feed.length > 5) this.feed.shift();
  }

  pushPing(x: number, z: number, kind: 'gunfire' | 'uav' = 'gunfire'): void {
    this.pings.push({ x, z, ttl: 1.6, kind });
    if (this.pings.length > 14) this.pings.shift();
  }

  pushBanner(text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info', duration = 2.6): void {
    this.bannerText = text;
    this.bannerTone = tone;
    this.bannerTtl = duration;
    this.bannerMax = duration;
  }

  setKillcam(active: boolean): void {
    this.killcam = active;
    this.killcamEl.classList.toggle('visible', active);
    this.root.classList.toggle('killcam-mode', active);
  }

  setScoreboard(open: boolean, rows: ScoreRow[]): void {
    this.scoreboardOpen = open;
    this.scoreRows = rows;
    this.scoreboardEl.classList.toggle('hidden', !open);
  }

  get isScoreboardOpen(): boolean {
    return this.scoreboardOpen;
  }

  update(frame: HudFrame, dt: number): void {
    this.lastFrame = frame;
    this.time += dt;
    this.yaw = frame.yaw;
    if (!this.visible) return;

    // Transient timers.
    for (let i = this.notices.length - 1; i >= 0; i--) {
      this.notices[i]!.ttl -= dt;
      if (this.notices[i]!.ttl <= 0) this.notices.splice(i, 1);
    }
    for (let i = this.feed.length - 1; i >= 0; i--) {
      this.feed[i]!.ttl -= dt;
      if (this.feed[i]!.ttl <= 0) this.feed.splice(i, 1);
    }
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i]!.ttl -= dt;
      if (this.pings[i]!.ttl <= 0) this.pings.splice(i, 1);
    }
    if (this.bannerTtl > 0) this.bannerTtl = Math.max(0, this.bannerTtl - dt);

    this.drawCanvas(frame);
    this.updateDom(frame);
  }

  // ------------------------------------------------------------------ canvas

  private drawCanvas(frame: HudFrame): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    this.drawRadar(ctx, frame);
    this.drawCompass(ctx, frame);
    this.drawCrosshair(ctx, frame);
  }

  private drawRadar(ctx: CanvasRenderingContext2D, frame: HudFrame): void {
    const scaleUi = Math.min(1, Math.max(0.72, this.w / 1500));
    const cx = 26 + 86 * scaleUi;
    const cy = 34 + 86 * scaleUi;
    const R = 84 * scaleUi;
    const rangeM = 34;
    const pxPerM = (R - 6) / rangeM;

    ctx.save();
    // Backing disc.
    ctx.beginPath();
    ctx.arc(cx, cy, R + 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 11, 16, 0.78)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(244, 201, 108, 0.55)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // Background radial gradient.
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, R);
    g.addColorStop(0, 'rgba(34, 52, 62, 0.55)');
    g.addColorStop(1, 'rgba(8, 14, 19, 0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Range rings and cross axes.
    ctx.strokeStyle = 'rgba(160, 195, 205, 0.2)';
    ctx.lineWidth = 1;
    for (const rr of [R * 0.33, R * 0.66, R]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // UAV sweep wave.
    if (frame.uavActive) {
      const ang = frame.uavSweep * Math.PI * 2 - Math.PI / 2;
      const wedge = 0.55;
      ctx.fillStyle = 'rgba(107, 216, 255, 0.12)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, ang - wedge, ang);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(140, 230, 255, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
      ctx.stroke();
    }

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);

    // Blips.
    for (const b of frame.radar) {
      const dx = b.x - this.playerX;
      const dz = b.z - this.playerZ;
      const localX = dx * cosY - dz * sinY;
      const localF = -dx * sinY - dz * cosY;
      let px = localX * pxPerM;
      let py = -localF * pxPerM;
      const dist = Math.hypot(px, py);
      const clamped = dist > R - 8;
      if (clamped) {
        const k = (R - 8) / dist;
        px *= k;
        py *= k;
      }
      const x = cx + px;
      const y = cy + py;
      if (b.kind === 'ally') {
        ctx.save();
        ctx.translate(x, y);
        const rot = this.yaw - (b.yaw ?? 0);
        ctx.rotate(-rot);
        ctx.fillStyle = '#6fe6d6';
        ctx.beginPath();
        ctx.moveTo(0, -5.5);
        ctx.lineTo(4.2, 4.2);
        ctx.lineTo(0, 2.2);
        ctx.lineTo(-4.2, 4.2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (b.kind === 'enemy') {
        const pulse = 0.65 + 0.35 * Math.sin(this.time * 9);
        ctx.fillStyle = `rgba(255, 82, 66, ${clamped ? 0.5 : pulse})`;
        ctx.beginPath();
        ctx.arc(x, y, clamped ? 3 : 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 82, 66, 0.35)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(x, y, 7.5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'zombie') {
        ctx.fillStyle = 'rgba(255, 128, 48, 0.9)';
        ctx.beginPath();
        ctx.arc(x, y, 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // UAV-revealed enemy arrow shows facing direction.
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(this.yaw - (b.yaw ?? 0));
        ctx.fillStyle = '#ff4a3a';
        ctx.shadowColor = 'rgba(255,70,50,0.9)';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 5);
        ctx.lineTo(0, 2.4);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Gunfire ping pulses in world-fixed radar coordinates.
    const pings = this.pings;
    for (const p of pings) {
      this.drawPingOnRadar(ctx, p, cx, cy, pxPerM, R, cosY, sinY);
    }

    // Player centric arrow (always up on the rotated radar).
    ctx.fillStyle = '#ffe9c2';
    ctx.strokeStyle = 'rgba(10,14,18,0.9)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 5.8, cy + 6);
    ctx.lineTo(cx, cy + 2.8);
    ctx.lineTo(cx - 5.8, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Cardinal tick 'N' at the top of the radar frame.
    ctx.save();
    ctx.fillStyle = 'rgba(244, 201, 108, 0.85)';
    ctx.font = '700 10px "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, cy - R - 10);
    ctx.restore();
  }

  private playerX = 0;
  private playerZ = 0;

  private drawPingOnRadar(
    ctx: CanvasRenderingContext2D,
    p: Ping,
    cx: number, cy: number, pxPerM: number, R: number, cosY: number, sinY: number,
  ): void {
    const dx = p.x - this.playerX;
    const dz = p.z - this.playerZ;
    const localX = dx * cosY - dz * sinY;
    const localF = -dx * sinY - dz * cosY;
    let px = localX * pxPerM;
    let py = -localF * pxPerM;
    const dist = Math.hypot(px, py);
    if (dist > R - 4) {
      const k = (R - 4) / dist;
      px *= k; py *= k;
    }
    const a = Math.min(1, p.ttl / 1.6);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 84, 64, ${a})`;
    ctx.lineWidth = 1.8;
    const rr = 6 + (1 - a) * 18;
    ctx.beginPath();
    ctx.arc(cx + px, cy + py, rr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawCompass(ctx: CanvasRenderingContext2D, frame: HudFrame): void {
    const heading = ((-this.yaw * 180) / Math.PI % 360 + 360) % 360;
    const halfWidth = Math.min(250, Math.max(150, this.w * 0.21));
    const cx = this.w / 2;
    const baseY = 102;
    const pxPerDeg = 5.2;
    const wrap = (d: number): number => ((d + 540) % 360) - 180;

    ctx.save();
    // Ribbon backing.
    const grad = ctx.createLinearGradient(cx - halfWidth, 0, cx + halfWidth, 0);
    grad.addColorStop(0, 'rgba(8, 12, 16, 0)');
    grad.addColorStop(0.16, 'rgba(8, 12, 16, 0.62)');
    grad.addColorStop(0.84, 'rgba(8, 12, 16, 0.62)');
    grad.addColorStop(1, 'rgba(8, 12, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - halfWidth, baseY - 19, halfWidth * 2, 32);

    // Clip for ticks/labels.
    ctx.beginPath();
    ctx.rect(cx - halfWidth, baseY - 26, halfWidth * 2, 40);
    ctx.clip();

    const cardinals: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    const start = Math.floor((heading - halfWidth / pxPerDeg) / 5) * 5;
    const end = heading + halfWidth / pxPerDeg + 5;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = start; deg <= end; deg += 5) {
      const norm = ((deg % 360) + 360) % 360;
      const x = cx + wrap(deg - heading) * pxPerDeg;
      const fade = 1 - Math.min(1, Math.abs(x - cx) / halfWidth) * 0.75;
      const isCard = norm % 45 === 0;
      const isMajor = norm % 15 === 0;
      ctx.strokeStyle = `rgba(236, 228, 210, ${(isMajor ? 0.9 : 0.45) * fade})`;
      ctx.lineWidth = isMajor ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(x, baseY + (isMajor ? 3 : 6));
      ctx.lineTo(x, baseY + 12);
      ctx.stroke();
      if (isCard) {
        ctx.fillStyle = norm === 0 ? `rgba(255, 198, 96, ${fade})` : `rgba(244, 240, 230, ${fade})`;
        ctx.font = '800 13px "Arial Narrow", Arial, sans-serif';
        ctx.fillText(cardinals[norm]!, x, baseY - 7);
      } else if (norm % 30 === 0) {
        ctx.fillStyle = `rgba(190, 200, 205, ${0.7 * fade})`;
        ctx.font = '600 9px "Consolas", monospace';
        ctx.fillText(String(norm), x, baseY - 6);
      }
    }

    // Red gunfire pings on the compass ribbon.
    for (const p of this.pings) {
      const dx = p.x - this.playerX;
      const dz = p.z - this.playerZ;
      let rel = wrap(Math.atan2(dx, -dz) * 180 / Math.PI - heading);
      const limit = halfWidth / pxPerDeg - 6;
      rel = Math.max(-limit, Math.min(limit, rel));
      const x = cx + rel * pxPerDeg;
      const a = Math.min(1, p.ttl / 1.6);
      ctx.fillStyle = `rgba(255, 76, 58, ${a})`;
      ctx.beginPath();
      ctx.arc(x, baseY + 16, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Center heading caret.
    ctx.save();
    ctx.fillStyle = '#f4c96c';
    ctx.beginPath();
    ctx.moveTo(cx, baseY - 22);
    ctx.lineTo(cx - 5, baseY - 30);
    ctx.lineTo(cx + 5, baseY - 30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 11, 15, 0.85)';
    ctx.fillRect(cx - 22, baseY + 15, 44, 17);
    ctx.strokeStyle = 'rgba(244, 201, 108, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 22, baseY + 15, 44, 17);
    ctx.fillStyle = '#f7f2e6';
    ctx.font = '700 11px "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${String(Math.round(heading)).padStart(3, '0')}°`, cx, baseY + 24);
    ctx.restore();
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, frame: HudFrame): void {
    const w = frame.weapon;
    let alpha = w.adsProgress > 0.55 ? 0 : 1 - w.adsProgress * 0.7;
    if (w.opticType === 'iron' && w.adsProgress > 0.7) alpha = 0.3;
    if (w.opticType === 'sniper' && w.adsProgress > 0.45) alpha = 0;
    if (alpha <= 0.02) return;
    const cx = this.w / 2;
    const cy = this.h / 2;
    const gap = 5 + w.spreadDeg * 6.2 + (1 - w.adsProgress) * 3;
    const len = 7 + (1 - w.adsProgress) * 3;
    ctx.save();
    ctx.lineCap = 'round';
    // Dark outline for readability on bright surfaces.
    ctx.strokeStyle = `rgba(6, 9, 12, ${0.75 * alpha})`;
    ctx.lineWidth = 4;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * gap, cy + dy * gap);
      ctx.lineTo(cx + dx * (gap + len), cy + dy * (gap + len));
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(246, 243, 234, ${0.95 * alpha})`;
    ctx.lineWidth = 1.9;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * gap, cy + dy * gap);
      ctx.lineTo(cx + dx * (gap + len), cy + dy * (gap + len));
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(246, 243, 234, ${0.9 * alpha})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------------ DOM

  private updateDom(frame: HudFrame): void {
    const m = frame.mode;
    const badges = m.badges.length > 0
      ? `<div class="hud-badges">${m.badges.map((b) => {
          const cls = b.owner === 0 ? 'p' : b.owner === 1 ? 'e' : 'n';
          return `<span class="hud-badge ${cls}${b.contested ? ' contested' : ''}">${b.label}${b.contested ? '!' : ''}</span>`;
        }).join('')}</div>`
      : '';
    const timer = m.timer !== null ? this.formatTime(m.timer) : '';
    const leftLabel = typeof m.scoreLeft.value === 'string' ? m.scoreLeft.value : m.scoreLeft.value;
    const rightLabel = typeof m.scoreRight.value === 'string' ? m.scoreRight.value : m.scoreRight.value;
    const scoreHtml = `
      <div class="hud-mode-title">${m.title} <span class="dim">// ${m.timerLabel}</span></div>
      <div class="hud-score-row">
        <div class="hud-team left"><span class="lbl">${m.scoreLeft.label}</span><span class="val">${leftLabel}</span></div>
        <div class="hud-mid"><div class="hud-timer">${timer || m.subtitle}</div>${badges}</div>
        <div class="hud-team right"><span class="val">${rightLabel}</span><span class="lbl">${m.scoreRight.label}</span></div>
      </div>
      ${m.roundMessage ? `<div class="hud-roundmsg">${m.roundMessage}</div>` : ''}
      <div class="hud-score-bars"><div class="hud-sb left"><div style="width:${Math.round(m.progressLeft * 100)}%"></div></div><div class="hud-sb right"><div style="width:${Math.round(m.progressRight * 100)}%"></div></div></div>
    `;
    if (scoreHtml !== this.lastScoreHtml) {
      this.scoreEl.innerHTML = scoreHtml;
      this.lastScoreHtml = scoreHtml;
    }

    // Killfeed.
    const feedKey = this.feed.map((f) => `${f.id}:${Math.ceil(f.ttl * 4)}`).join('|');
    if (feedKey !== this.lastFeedKey) {
      this.lastFeedKey = feedKey;
      this.killfeedEl.innerHTML = this.feed.map((f) => {
        const kc = f.playerKiller ? ' you' : '';
        const vc = f.victim === 'You' ? ' you' : '';
        return `<div class="kf-row${f.playerInvolved ? ' involved' : ''}${f.playerKiller ? ' mine' : ''}" style="opacity:${Math.min(1, f.ttl * 2)}">
          <span class="kf-killer${kc}">${f.killer}</span>
          <span class="kf-weapon">${f.weapon}${f.headshot ? ' <b class="hs">◎ HS</b>' : ''}</span>
          <span class="kf-victim${vc}">${f.victim}</span>
        </div>`;
      }).join('');
    }

    // Notices.
    const noticeKey = this.notices.map((n) => `${n.text}:${Math.ceil(n.ttl * 4)}`).join('|');
    if (noticeKey !== this.lastNoticeKey) {
      this.lastNoticeKey = noticeKey;
      this.noticesEl.innerHTML = this.notices.map((n) => `<div class="notice ${n.tone}" style="opacity:${Math.min(1, n.ttl * 2.5)}">${n.text}</div>`).join('');
    }

    // Banner.
    if (this.bannerTtl > 0) {
      this.bannerEl.textContent = this.bannerText;
      this.bannerEl.className = `hud-banner visible ${this.bannerTone}`;
      this.bannerEl.style.opacity = String(Math.min(1, (this.bannerTtl / this.bannerMax) * 3));
    } else {
      this.bannerEl.className = 'hud-banner';
    }

    // Prompt & respawn.
    this.promptEl.textContent = frame.prompt;
    this.promptEl.classList.toggle('visible', frame.prompt.length > 0);
    this.respawnEl.textContent = frame.respawnText;
    this.respawnEl.classList.toggle('visible', frame.respawnText.length > 0);

    // Vitals.
    const hpFrac = Math.max(0, Math.min(1, frame.hp / Math.max(1, frame.maxHp)));
    this.hpFillEl.style.width = `${hpFrac * 100}%`;
    this.hpFillEl.classList.toggle('low', hpFrac < 0.35);
    this.hpNumEl.textContent = String(Math.max(0, Math.ceil(frame.hp)));
    this.armorWrapEl.style.display = frame.maxArmor > 0 && frame.armor > 0.01 ? 'flex' : 'none';
    this.armorFillEl.style.width = `${Math.max(0, Math.min(1, frame.armor / Math.max(1, frame.maxArmor))) * 100}%`;
    this.deathEl.classList.toggle('visible', frame.hp <= 0);

    // Weapon cluster.
    const w = frame.weapon;
    this.weaponNameEl.textContent = w.weaponName + (w.upgraded ? ' ✦' : '');
    this.weaponNameEl.classList.toggle('upgraded', w.upgraded);
    this.ammoEl.innerHTML = `${w.mag}<span>| ${w.reserve}</span>`;
    this.ammoEl.classList.toggle('low', w.mag <= Math.max(1, Math.ceil(w.mag <= 8 ? 2 : 6)) && w.mag > 0);
    this.fireModeEl.textContent = w.fireMode;
    this.reloadBarEl.classList.toggle('visible', w.reloading);
    this.reloadFillEl.style.width = `${Math.round(w.reloadProgress * 100)}%`;
    this.lethalEl.textContent = `${frame.lethalName} ×${frame.lethalCount}`;
    this.tacticalEl.textContent = `${frame.tacticalName} ×${frame.tacticalCount}`;
    const fu = frame.fieldUpgrade;
    this.fieldNameEl.textContent = fu.name.toUpperCase();
    this.fieldFillEl.style.width = `${Math.round(Math.max(0, Math.min(1, fu.progress)) * 100)}%`;
    this.fieldStateEl.textContent = fu.active ? `ACTIVE ${Math.ceil(fu.activeSeconds)}s` : fu.ready ? 'READY' : 'CHARGING';
    this.fieldStateEl.className = fu.active ? 'ready active' : fu.ready ? 'ready' : '';

    const streakKey = frame.streaks.map((s) => `${s.count}:${s.active}`).join(',');
    if (streakKey !== this.streakEl.dataset.key) {
      this.streakEl.dataset.key = streakKey;
      this.streakEl.innerHTML = frame.streaks.map((s) => `
        <div class="streak-slot${s.count > 0 ? ' owned' : ''}${s.active ? ' active' : ''}">
          <span class="streak-key">${s.key}</span>
          <span class="streak-name">${s.name.toUpperCase()}</span>
          <span class="streak-count">${s.active ? 'ACTIVE' : s.count > 0 ? `×${s.count}` : '—'}</span>
        </div>`).join('');
    }

    this.fpsEl.textContent = frame.showFps ? `${Math.round(frame.fps)} FPS` : '';
    this.fpsEl.style.display = frame.showFps ? 'block' : 'none';

    // Scoreboard.
    if (this.scoreboardOpen && this.scoreRows.length > 0) {
      const key = this.scoreRows.map((r) => `${r.name}:${r.value}:${r.sub}:${r.highlight}`).join('|');
      if (key !== this.lastScoreKey) {
        this.lastScoreKey = key;
        this.scoreboardBodyEl.innerHTML = this.scoreRows.map((r) => {
          const col = TEAM_COLORS[r.team] ?? '#d8dde2';
          return `<div class="sb-row${r.highlight ? ' highlight' : ''}">
            <span class="sb-name">${r.name}</span>
            <span class="sb-team" style="color:${col}">${r.teamLabel}</span>
            <span class="sb-value">${r.value}</span>
            <span class="sb-sub">${r.sub}</span>
          </div>`;
        }).join('');
      }
    }
  }

  private formatTime(seconds: number): string {
    const s = Math.max(0, Math.ceil(seconds));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${mm}:${String(ss).padStart(2, '0')}`;
  }

  /** Game sets the player's feet position so radar and compass can map world blips. */
  setPlayerPosition(x: number, z: number): void {
    this.playerX = x;
    this.playerZ = z;
  }
}
