import * as THREE from 'three';
import type { LoadoutData, LoadoutManager } from '../player/LoadoutManager';
import type { ProgressionSystem } from '../systems/ProgressionSystem';
import { resolveWeapon } from '../weapons/GunsmithSystem';
import {
  ATTACHMENTS, ATTACHMENT_SLOTS, CAMO_IDS, CAMO_INFO, WEAPONS, WEAPON_ORDER,
  type AttachmentSlot, type CamoId, type ResolvedWeaponStats,
} from '../weapons/WeaponDefinitions';
import { buildWeaponModel, type WeaponModel } from '../weapons/WeaponMeshBuilder';

const SLOT_LABELS: Record<AttachmentSlot, string> = {
  optic: 'OPTIC', muzzle: 'MUZZLE', barrel: 'BARREL', underbarrel: 'UNDERBARREL', magazine: 'MAGAZINE',
};

interface StatBar {
  label: string;
  base: number;
  current: number;
  text: string;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function statBars(base: ResolvedWeaponStats, cur: ResolvedWeaponStats): StatBar[] {
  const dmg = (s: ResolvedWeaponStats): number => clamp01((s.damage.chest * s.pellets) / 55);
  const range = (s: ResolvedWeaponStats): number => clamp01(s.range / 75 + (s.muzzleVelocity - 700) / 1800);
  const fireRate = (s: ResolvedWeaponStats): number => clamp01(s.rpm / 1100);
  const mobility = (s: ResolvedWeaponStats): number => clamp01(0.95 - (s.adsMs / 600) * 0.55 - (1 - s.moveSpeedMult) * 2.4);
  const control = (s: ResolvedWeaponStats): number => clamp01(1 - (s.recoilV / 2.4) * 0.62 - (s.recoilH / 2.2) * 0.38);
  const handling = (s: ResolvedWeaponStats): number => clamp01(1 - (s.reloadMs / 3600) * 0.55 - (s.adsMs / 620) * 0.45);
  return [
    { label: 'DAMAGE', base: dmg(base), current: dmg(cur), text: `${cur.damage.chest}×${cur.pellets}` },
    { label: 'RANGE', base: range(base), current: range(cur), text: `${Math.round(cur.range)}m` },
    { label: 'FIRE RATE', base: fireRate(base), current: fireRate(cur), text: `${cur.rpm} RPM` },
    { label: 'MOBILITY', base: mobility(base), current: mobility(cur), text: `${Math.round(cur.adsMs)}ms ADS` },
    { label: 'CONTROL', base: control(base), current: control(cur), text: `V ${cur.recoilV.toFixed(1)} / H ${cur.recoilH.toFixed(1)}` },
    { label: 'HANDLING', base: handling(base), current: handling(cur), text: `${Math.round(cur.reloadMs)}ms RELOAD` },
  ];
}

/**
 * Interactive 3D orbital Gunsmith: live procedural weapon model rebuilt on every
 * attachment / camo swap, real-time stat comparison bars against the bare weapon.
 */
export class GunsmithUI {
  private readonly canvas: HTMLCanvasElement;
  private readonly viewEl: HTMLElement;
  private readonly sideEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private readonly holder = new THREE.Group();
  private model: WeaponModel | null = null;
  private modelStats: ResolvedWeaponStats | null = null;
  private raf = 0;
  private visible = false;
  private weaponId = 'm4a1';
  private orbitYaw = 0.55;
  private orbitPitch = 0.14;
  private zoom = 1.85;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private lastMode: 'primary' | 'secondary' = 'primary';
  private lastTime = 0;

  constructor(
    private readonly container: HTMLElement,
    private readonly loadout: LoadoutManager,
    private readonly progression: ProgressionSystem,
    private readonly onChanged: () => void,
  ) {
    container.innerHTML = `
      <div class="gs-layout">
        <div class="gs-view" id="gs-view">
          <canvas id="gs-canvas"></canvas>
          <div class="gs-view-top">
            <div class="gs-slot-tabs" id="gs-slot-tabs"></div>
            <div class="gs-weapon-list" id="gs-weapon-list"></div>
          </div>
          <div class="gs-caption">
            <div class="gs-title" id="gs-title">M4A1-S "Vanguard"</div>
            <div class="gs-sub" id="gs-subtitle">ASSAULT RIFLE // PRIMARY</div>
          </div>
          <div class="gs-hint">DRAG TO ORBIT · SCROLL TO ZOOM</div>
        </div>
        <aside class="gs-side">
          <div class="gs-section-head">ATTACHMENTS <span class="dim">MAX 5 · ONE PER SLOT</span></div>
          <div id="gs-slots"></div>
          <div class="gs-section-head">CAMOUFLAGE</div>
          <div class="gs-camos" id="gs-camos"></div>
          <div class="gs-section-head">WEAPON TELEMETRY <span class="dim">BARE VS MODIFIED</span></div>
          <div class="gs-stats" id="gs-stats"></div>
        </aside>
      </div>
    `;
    this.canvas = container.querySelector<HTMLCanvasElement>('#gs-canvas')!;
    this.viewEl = container.querySelector('#gs-view')!;
    this.sideEl = container.querySelector('.gs-side')!;
    this.titleEl = container.querySelector('#gs-title')!;
    void this.sideEl;
    this.orbitPitch = 0.14;
    this.weaponId = loadout.data.primary;

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.orbitYaw += dx * 0.008;
      this.orbitPitch = Math.max(-0.6, Math.min(0.7, this.orbitPitch + dy * 0.006));
    });
    const endDrag = (e: PointerEvent): void => {
      this.dragging = false;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.max(1.25, Math.min(2.9, this.zoom + Math.sign(e.deltaY) * 0.14));
    }, { passive: false });
    window.addEventListener('resize', () => { if (this.visible) this.resize(); });
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.container.classList.toggle('open', visible);
    if (visible) {
      this.weaponId = this.loadout.data[this.lastMode] ?? this.loadout.data.primary;
      this.ensureScene();
      this.resize();
      this.renderPanel();
      this.rebuildModel();
      this.lastTime = performance.now();
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(this.tick);
    } else {
      cancelAnimationFrame(this.raf);
      this.dragging = false;
    }
  }

  get isVisible(): boolean {
    return this.visible;
  }

  private ensureScene(): void {
    if (!this.renderer) {
      try {
        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
      } catch {
        this.renderer = null;
        return;
      }
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.05, 40);
      this.scene.add(new THREE.HemisphereLight(0xffe3c2, 0x1a2129, 1.15));
      const key = new THREE.DirectionalLight(0xffd7ae, 2.8);
      key.position.set(2.4, 3.2, 2.6);
      this.scene.add(key);
      const rim = new THREE.PointLight(0x5fd8c8, 22, 8, 2);
      rim.position.set(-2.2, 1.3, 1.8);
      this.scene.add(rim);
      const warm = new THREE.PointLight(0xff8b46, 18, 8, 2);
      warm.position.set(1.4, 0.7, -2.2);
      this.scene.add(warm);

      // Procedural display plinth + holographic ring.
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.28, 0.08, 48),
        new THREE.MeshStandardMaterial({ color: 0x161b20, metalness: 0.72, roughness: 0.38 }),
      );
      plinth.position.y = -0.44;
      this.scene.add(plinth);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.15, 0.012, 8, 72),
        new THREE.MeshBasicMaterial({ color: 0xf2b24c, toneMapped: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.39;
      this.scene.add(ring);
      const ring2 = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.14, 64),
        new THREE.MeshBasicMaterial({ color: 0x2d4a53, transparent: true, opacity: 0.35, side: THREE.DoubleSide, toneMapped: false }),
      );
      ring2.rotation.x = -Math.PI / 2;
      ring2.position.y = -0.39;
      this.scene.add(ring2);

      this.holder.position.set(0, 0.26, 0);
      this.scene.add(this.holder);
    }
  }

  private resize(): void {
    if (!this.renderer || !this.camera) return;
    const w = Math.max(2, this.viewEl.clientWidth);
    const h = Math.max(2, this.viewEl.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick = (now: number): void => {
    if (!this.visible) return;
    const dt = Math.min(0.05, (now - this.lastTime) / 1000 || 0.016);
    this.lastTime = now;
    if (!this.dragging) this.orbitYaw += dt * 0.28;
    this.holder.rotation.y = this.orbitYaw;
    this.holder.rotation.x = this.orbitPitch;
    if (this.renderer && this.scene && this.camera) {
      const dist = this.zoom * 1.45;
      this.camera.position.set(0, 0.38 + this.orbitPitch * 0.25, dist);
      this.camera.lookAt(0, 0.12, 0);
      this.renderer.render(this.scene, this.camera);
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private rebuildModel(): void {
    if (!this.scene) return;
    if (this.model) {
      this.holder.remove(this.model.group);
      this.model.dispose();
      this.model = null;
    }
    const stats = resolveWeapon(this.weaponId, this.loadout.getAttachments(this.weaponId));
    const camo = this.loadout.getCamo(this.weaponId);
    const model = buildWeaponModel(stats, { camo, upgraded: false, includeArms: false });
    // Center the weapon on the plinth regardless of attachments/barrel length.
    model.group.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(model.group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(0.4, size.x, size.y, size.z);
    const scale = Math.min(1.5, 1.9 / maxDim);
    const pivot = new THREE.Group();
    pivot.add(model.group);
    model.group.position.sub(center);
    pivot.scale.setScalar(scale);
    this.holder.add(pivot);
    this.model = model;
    this.modelStats = stats;
  }

  private renderPanel(): void {
    const def = WEAPONS[this.weaponId]!;
    const slot = def.slot;
    this.lastMode = slot;
    const tabs = this.container.querySelector('#gs-slot-tabs')!;
    tabs.innerHTML = `
      <button class="gs-tab${slot === 'primary' ? ' active' : ''}" data-mode="primary">PRIMARY · ${this.loadout.primary.shortName}</button>
      <button class="gs-tab${slot === 'secondary' ? ' active' : ''}" data-mode="secondary">SECONDARY · ${this.loadout.secondary.shortName}</button>
    `;
    tabs.querySelectorAll<HTMLButtonElement>('.gs-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as 'primary' | 'secondary';
        this.weaponId = this.loadout.data[mode];
        this.renderPanel();
        this.rebuildModel();
      });
    });

    const list = this.container.querySelector('#gs-weapon-list')!;
    const ids = WEAPON_ORDER.filter((id) => WEAPONS[id]?.slot === slot);
    list.innerHTML = ids.map((id) => `<button class="gs-wbtn${id === this.weaponId ? ' active' : ''}" data-w="${id}">${WEAPONS[id]!.shortName}</button>`).join('');
    list.querySelectorAll<HTMLButtonElement>('.gs-wbtn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.w!;
        this.loadout.setWeapon(slot, id);
        this.weaponId = id;
        this.renderPanel();
        this.rebuildModel();
        this.onChanged();
      });
    });

    const title = this.container.querySelector('#gs-title')!;
    title.textContent = def.name;
    const sub = this.container.querySelector('#gs-subtitle')!;
    sub.textContent = `${def.className.toUpperCase()} // ${slot.toUpperCase()} · ${this.modelStats?.rpm ?? def.rpm} RPM`;

    // Attachment slot selectors.
    const slotsEl = this.container.querySelector('#gs-slots')!;
    const current = this.loadout.getAttachments(this.weaponId);
    slotsEl.innerHTML = ATTACHMENT_SLOTS.map((attSlot) => {
      const selectedId = current.find((id) => ATTACHMENTS.find((a) => a.id === id)?.slot === attSlot);
      const options = ATTACHMENTS.filter((a) => a.slot === attSlot && (!a.allowedClasses || a.allowedClasses.includes(def.cls)) && a.id !== 'optic_iron');
      const noneLabel = attSlot === 'optic' ? 'IRON SIGHTS (DEFAULT)' : 'NONE';
      const selectedName = selectedId ? ATTACHMENTS.find((a) => a.id === selectedId)?.name ?? 'NONE' : noneLabel;
      const optionsHtml = [
        `<option value=""${selectedId ? '' : ' selected'}>${noneLabel}</option>`,
        ...options.map((a) => `<option value="${a.id}"${a.id === selectedId ? ' selected' : ''}>${a.name}</option>`),
      ].join('');
      return `
        <div class="gs-slot">
          <div class="gs-slot-head"><span class="gs-slot-name">${SLOT_LABELS[attSlot]}</span><span class="gs-slot-current">${selectedName}</span></div>
          <select class="gs-select" data-slot="${attSlot}">${optionsHtml}</select>
          <div class="gs-slot-desc">${selectedId ? ATTACHMENTS.find((a) => a.id === selectedId)?.description ?? '' : 'Factory configuration.'}</div>
        </div>`;
    }).join('');
    slotsEl.querySelectorAll<HTMLSelectElement>('.gs-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        const slotId = sel.dataset.slot as AttachmentSlot;
        const val = sel.value;
        const existing = this.loadout.getAttachments(this.weaponId).find((id) => ATTACHMENTS.find((a) => a.id === id)?.slot === slotId);
        if (existing) this.loadout.toggleAttachment(this.weaponId, existing);
        if (val) this.loadout.toggleAttachment(this.weaponId, val);
        this.renderPanel();
        this.rebuildModel();
        this.onChanged();
      });
    });

    // Camos.
    const camosEl = this.container.querySelector('#gs-camos')!;
    const currentCamo = this.loadout.getCamo(this.weaponId);
    camosEl.innerHTML = CAMO_IDS.map((camo) => {
      const info = CAMO_INFO[camo as CamoId];
      const unlocked = this.progression.isCamoUnlocked(this.weaponId, camo);
      const prog = this.progression.camoProgress(this.weaponId, camo);
      const swatch = `#${new THREE.Color(info.body).getHexString()}`;
      return `<button class="gs-camo${camo === currentCamo ? ' active' : ''}${unlocked ? '' : ' locked'}" data-camo="${camo}" ${unlocked ? '' : 'disabled'} title="${camo.toUpperCase()} — ${info.kills} kills (${prog.kills}/${prog.required})">
        <span class="swatch" style="background:${swatch}"></span>
        <span>${info.name.toUpperCase()}</span>
        <span class="dim">${unlocked ? (camo === currentCamo ? 'EQUIPPED' : 'UNLOCKED') : `${prog.kills}/${prog.required}`}</span>
      </button>`;
    }).join('');
    camosEl.querySelectorAll<HTMLButtonElement>('.gs-camo').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        this.loadout.setCamo(this.weaponId, btn.dataset.camo as CamoId);
        this.renderPanel();
        this.rebuildModel();
        this.onChanged();
      });
    });

    // Stat comparison bars.
    const base = resolveWeapon(this.weaponId, []);
    const cur = resolveWeapon(this.weaponId, this.loadout.getAttachments(this.weaponId));
    this.modelStats = cur;
    this.titleEl.textContent = def.name;
    const statsEl = this.container.querySelector('#gs-stats')!;
    statsEl.innerHTML = statBars(base, cur).map((bar) => {
      const diff = bar.current - bar.base;
      const arrow = Math.abs(diff) < 0.004 ? '' : diff > 0 ? `<span class="up">▲</span>` : `<span class="down">▼</span>`;
      const basePct = Math.round(bar.current * 100);
      const baseTick = Math.round(bar.base * 100);
      return `<div class="gs-stat">
        <div class="gs-stat-head"><span>${bar.label}</span><span class="dim">${bar.text}</span></div>
        <div class="gs-stat-bar">
          <div class="gs-stat-fill" style="width:${basePct}%"></div>
          <div class="gs-stat-tick" style="left:${baseTick}%"></div>
        </div>
        <div class="gs-stat-diff">${arrow}${diff === 0 ? '<span class="dim">—</span>' : `<span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : ''}${Math.round(diff * 100)}</span>`}</div>
      </div>`;
    }).join('');

    void this.model;
    void this.lastMode;
  }

  /** Current resolved stats for tests / external tooling. */
  getCurrentStats(): ResolvedWeaponStats | null {
    return this.modelStats;
  }

  getCurrentLoadoutData(): LoadoutData {
    return this.loadout.data;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    if (this.model) {
      this.model.dispose();
      this.model = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}
