export type HitmarkerKind = 'hit' | 'armor' | 'headshot' | 'kill' | 'headshotKill';

interface DamageArc {
  angle: number; // radians relative to view, 0 = front, positive = right
  ttl: number;
  max: number;
  explosive: boolean;
}

export interface OverlayState {
  lowHealth: number; // 0..1
  suppression: number; // 0..1
  highAlert: boolean;
}

/**
 * Canvas overlay for X hitmarkers (normal / armor / headshot / kill), curved
 * directional damage arcs, low-health pulse and the High Alert amber edge.
 */
export class HitmarkerOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private hitTime = 0;
  private hitDuration = 0.22;
  private hitKind: HitmarkerKind = 'hit';
  private readonly arcs: DamageArc[] = [];
  private highAlert = false;
  private time = 0;
  private alertPulse = 0;

  constructor(uiRoot: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'fx-canvas';
    this.canvas.className = 'fx-canvas';
    uiRoot.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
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
    this.canvas.style.display = visible ? 'block' : 'none';
  }

  clear(): void {
    this.hitTime = 0;
    this.arcs.length = 0;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  trigger(kind: HitmarkerKind): void {
    this.hitKind = kind;
    this.hitDuration = kind === 'kill' || kind === 'headshotKill' ? 0.4 : 0.22;
    this.hitTime = this.hitDuration;
  }

  /** angle relative to view: 0 = front (top of screen), positive = right. */
  damageFrom(angle: number, explosive = false): void {
    this.arcs.push({ angle, ttl: 1.15, max: 1.15, explosive });
    if (this.arcs.length > 9) this.arcs.shift();
  }

  update(dt: number, state: OverlayState): void {
    this.time += dt;
    if (this.hitTime > 0) this.hitTime = Math.max(0, this.hitTime - dt);
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i]!.ttl -= dt;
      if (this.arcs[i]!.ttl <= 0) this.arcs.splice(i, 1);
    }
    this.alertPulse += dt;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const cx = this.w / 2;
    const cy = this.h / 2;
    const minDim = Math.min(this.w, this.h);

    // Low-health crimson edge pulse.
    if (state.lowHealth > 0.02) {
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 5.2);
      const a = Math.min(0.62, state.lowHealth * 0.52 * pulse);
      const grad = ctx.createRadialGradient(cx, cy, minDim * 0.28, cx, cy, Math.max(this.w, this.h) * 0.68);
      grad.addColorStop(0, 'rgba(140,10,8,0)');
      grad.addColorStop(0.65, `rgba(140,12,8,${a * 0.45})`);
      grad.addColorStop(1, `rgba(180,14,10,${a})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // Directional damage arcs.
    for (const arc of this.arcs) {
      const t = Math.max(0, arc.ttl / arc.max);
      const a = Math.min(1, t * 1.6);
      const radius = minDim * 0.205 + (1 - t) * 14;
      const center = -Math.PI / 2 + arc.angle;
      const span = arc.explosive ? 0.86 : 0.56;
      ctx.save();
      ctx.strokeStyle = arc.explosive ? `rgba(255,150,54,${a * 0.9})` : `rgba(255,62,52,${a * 0.92})`;
      ctx.lineWidth = 9 + (1 - t) * 7;
      ctx.lineCap = 'round';
      ctx.shadowColor = arc.explosive ? 'rgba(255,130,40,0.8)' : 'rgba(255,40,30,0.8)';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, center - span / 2, center + span / 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,235,225,${a * 0.5})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, center - span * 0.32, center + span * 0.32);
      ctx.stroke();
      ctx.restore();
    }

    // High Alert: amber edge pulse when an enemy outside the view aims at you.
    this.highAlert = state.highAlert;
    if (this.highAlert) {
      const pulse = 0.5 + 0.5 * Math.sin(this.alertPulse * 6.4);
      const radius = minDim * 0.3;
      ctx.save();
      ctx.strokeStyle = `rgba(255,186,66,${0.3 + pulse * 0.5})`;
      ctx.lineWidth = 10;
      ctx.shadowColor = 'rgba(255,170,40,0.85)';
      ctx.shadowBlur = 16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI * 0.78, Math.PI * 1.22);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI * 0.22, Math.PI * 0.22);
      ctx.stroke();
      ctx.restore();
    }

    // Hitmarker X.
    if (this.hitTime > 0) {
      const t = this.hitTime / this.hitDuration;
      const progress = 1 - t;
      const alpha = Math.min(1, t * 2.4);
      const base = 8 + progress * 7;
      let color = '255,255,255';
      let thick = 2.6;
      let extra = 0;
      let glow = 'rgba(255,255,255,0.8)';
      if (this.hitKind === 'armor') {
        color = '111,208,255';
        glow = 'rgba(90,190,255,0.85)';
      } else if (this.hitKind === 'headshot') {
        color = '255,214,92';
        glow = 'rgba(255,200,70,0.9)';
        thick = 3;
      } else if (this.hitKind === 'kill' || this.hitKind === 'headshotKill') {
        color = this.hitKind === 'headshotKill' ? '255,214,92' : '255,86,72';
        glow = this.hitKind === 'headshotKill' ? 'rgba(255,190,60,0.95)' : 'rgba(255,70,55,0.95)';
        thick = 3.4;
        extra = 7 + progress * 6;
      }
      ctx.save();
      ctx.translate(cx, cy);
      ctx.lineCap = 'round';
      for (let layer = 0; layer < (this.hitKind === 'kill' || this.hitKind === 'headshotKill' ? 2 : 1); layer++) {
        const isOuter = layer === 1;
        const r0 = isOuter ? base + extra : base;
        const r1 = isOuter ? base + extra + 7 : base + 10;
        ctx.strokeStyle = `rgba(${color},${alpha * (isOuter ? 0.7 : 0.95)})`;
        ctx.lineWidth = isOuter ? 2 : thick;
        ctx.shadowColor = glow;
        ctx.shadowBlur = 9;
        for (let i = 0; i < 4; i++) {
          const ang = Math.PI / 4 + i * (Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
          ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }
}
