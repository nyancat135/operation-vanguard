import * as THREE from 'three';
import type { RaycastHit } from '../physics/CollisionWorld';

export type ShatterKind = 'glass' | 'wood' | 'metal';

export interface PropCallbacks {
  onExplosion: (position: THREE.Vector3, radius: number, damage: number, sourceId: string, weaponName: string) => void;
  onShatter: (position: THREE.Vector3, kind: ShatterKind) => void;
  onNavDirty: () => void;
}

interface ArenaProp {
  id: string;
  type: 'barrel' | 'glass' | 'door';
  center: THREE.Vector3;
  radius: number;
  health: number;
  maxHealth: number;
  alive: boolean;
  pendingExplosion: boolean;
  fuse: number;
  group: THREE.Object3D;
  colliderIds: number[];
  explodeRadius: number;
  explodeDamage: number;
}

/**
 * Destructible arena props: explosive fuel barrels, shatterable tempered glass,
 * breachable plywood doors, and their chain-reaction damage registry.
 */
export class InteractiveProps {
  private readonly props = new Map<string, ArenaProp>();
  private readonly byCollider = new Map<number, ArenaProp>();
  private readonly pendingRemoval: ArenaProp[] = [];
  private world: import('../physics/CollisionWorld').CollisionWorld | null = null;
  private callbacks: PropCallbacks | null = null;

  bind(world: import('../physics/CollisionWorld').CollisionWorld, callbacks: PropCallbacks): void {
    this.world = world;
    this.callbacks = callbacks;
  }

  registerBarrel(id: string, colliderId: number, mesh: THREE.Object3D, center: THREE.Vector3, radius = 0.45): void {
    const prop: ArenaProp = {
      id, type: 'barrel', center: center.clone(), radius, health: 30, maxHealth: 30,
      alive: true, pendingExplosion: false, fuse: 0, group: mesh, colliderIds: [colliderId],
      explodeRadius: 6.4, explodeDamage: 165,
    };
    this.add(prop);
  }

  registerGlass(id: string, colliderIds: number[], group: THREE.Object3D, center: THREE.Vector3, radius = 1.6): void {
    const prop: ArenaProp = {
      id, type: 'glass', center: center.clone(), radius, health: 1, maxHealth: 1,
      alive: true, pendingExplosion: false, fuse: 0, group, colliderIds: [...colliderIds],
      explodeRadius: 0, explodeDamage: 0,
    };
    this.add(prop);
  }

  registerDoor(id: string, colliderId: number, group: THREE.Object3D, center: THREE.Vector3, health = 95): void {
    const prop: ArenaProp = {
      id, type: 'door', center: center.clone(), radius: 1.2, health, maxHealth: health,
      alive: true, pendingExplosion: false, fuse: 0, group, colliderIds: [colliderId],
      explodeRadius: 0, explodeDamage: 0,
    };
    this.add(prop);
  }

  private add(prop: ArenaProp): void {
    this.props.set(prop.id, prop);
    for (const cid of prop.colliderIds) this.byCollider.set(cid, prop);
  }

  get(id: string): { alive: boolean; health: number; type: string } | undefined {
    const p = this.props.get(id);
    return p ? { alive: p.alive, health: p.health, type: p.type } : undefined;
  }

  /** Direct bullet/ray impact hook. Returns true when the hit belonged to a prop. */
  handleWorldHit(hit: RaycastHit, damage: number, sourceId: string): boolean {
    const prop = this.byCollider.get(hit.colliderId);
    if (!prop || !prop.alive) return false;
    if (prop.type === 'glass') {
      this.shatter(prop);
    } else if (prop.type === 'door') {
      this.applyDamage(prop, Math.max(18, damage * 0.9), sourceId);
    } else {
      // Fuel barrels are volatile: any bullet impact can cook them off.
      this.applyDamage(prop, Math.max(26, damage), sourceId);
    }
    return true;
  }

  private applyDamage(prop: ArenaProp, damage: number, sourceId: string): void {
    if (!prop.alive) return;
    prop.health -= damage;
    if (prop.type === 'barrel') {
      if (prop.health <= 0 && !prop.pendingExplosion) {
        prop.pendingExplosion = true;
        prop.fuse = 0.07;
      }
    } else if (prop.type === 'door') {
      if (prop.health <= 0) this.breakDoor(prop);
    }
  }

  /** Radial damage from explosions and killstreaks. */
  damageInRadius(center: THREE.Vector3, radius: number, damage: number, sourceId: string, skipId?: string): void {
    const snapshot: ArenaProp[] = [];
    for (const p of this.props.values()) {
      if (p.alive && p.id !== skipId) snapshot.push(p);
    }
    for (const prop of snapshot) {
      if (!prop.alive) continue;
      const dist = prop.center.distanceTo(center);
      if (dist > radius + prop.radius) continue;
      if (prop.type === 'glass') {
        this.shatter(prop);
      } else if (prop.type === 'door') {
        this.applyDamage(prop, Math.max(40, damage * 0.7), sourceId);
      } else {
        this.applyDamage(prop, Math.max(35, damage * 0.5), sourceId);
      }
    }
  }

  private shatter(prop: ArenaProp): void {
    if (!prop.alive) return;
    prop.alive = false;
    this.disableColliders(prop);
    prop.group.visible = false;
    this.callbacks?.onShatter(prop.center.clone(), 'glass');
    this.callbacks?.onNavDirty();
  }

  private breakDoor(prop: ArenaProp): void {
    if (!prop.alive) return;
    prop.alive = false;
    this.disableColliders(prop);
    prop.group.visible = false;
    this.callbacks?.onShatter(prop.center.clone(), 'wood');
    this.callbacks?.onNavDirty();
  }

  private explodeBarrel(prop: ArenaProp): void {
    if (!prop.alive) return;
    prop.alive = false;
    prop.pendingExplosion = false;
    this.disableColliders(prop);
    prop.group.visible = false;
    this.callbacks?.onNavDirty();
    this.callbacks?.onExplosion(prop.center.clone(), prop.explodeRadius, prop.explodeDamage, `barrel:${prop.id}`, 'Fuel Barrel');
  }

  private disableColliders(prop: ArenaProp): void {
    if (!this.world) return;
    for (const cid of prop.colliderIds) {
      this.world.setEnabled(cid, false);
      this.byCollider.delete(cid);
    }
  }

  update(dt: number): void {
    for (const prop of this.props.values()) {
      if (!prop.alive || !prop.pendingExplosion) continue;
      prop.fuse -= dt;
      if (prop.fuse <= 0) this.pendingRemoval.push(prop);
    }
    if (this.pendingRemoval.length > 0) {
      for (const prop of this.pendingRemoval) this.explodeBarrel(prop);
      this.pendingRemoval.length = 0;
    }
  }

  getAliveCount(type?: ArenaProp['type']): number {
    let n = 0;
    for (const p of this.props.values()) if (p.alive && (!type || p.type === type)) n++;
    return n;
  }
}

type ZoneStyle = 'flag' | 'hill';

function makeZoneLabelTexture(label: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(6,9,12,0.72)';
  ctx.beginPath();
  ctx.roundRect(8, 24, 240, 80, 10);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = '900 58px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** World-space capture / hill zone marker with owner colors and pulse animation. */
export class ZoneVisual {
  readonly group = new THREE.Group();
  readonly ringMat: THREE.MeshBasicMaterial;
  readonly discMat: THREE.MeshBasicMaterial;
  readonly flagMat: THREE.MeshBasicMaterial;
  private labelTex: THREE.CanvasTexture;
  private readonly labelMat: THREE.SpriteMaterial;
  private readonly label: string;
  private readonly style: ZoneStyle;
  readonly radius: number;
  owner = -1;
  contested = false;
  active = true;
  private readonly baseColor: THREE.Color;

  constructor(scene: THREE.Scene, position: THREE.Vector3, radius: number, label: string, style: ZoneStyle = 'flag') {
    this.style = style;
    this.radius = radius;
    this.baseColor = new THREE.Color(0xf2c14e);
    this.label = label;
    this.group.position.copy(position);
    this.group.name = `zone-${label}`;
    scene.add(this.group);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xf2c14e, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.16, radius, 72), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    this.group.add(ring);

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.52, radius * 0.55, 48),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.045;
    this.group.add(inner);

    this.discMat = new THREE.MeshBasicMaterial({
      color: 0xf2c14e, transparent: true, opacity: 0.055, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), this.discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.035;
    this.group.add(disc);

    // Holographic label.
    this.labelTex = makeZoneLabelTexture(label, '#ffd76a');
    this.labelMat = new THREE.SpriteMaterial({ map: this.labelTex, transparent: true, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(this.labelMat);
    sprite.scale.set(2.4, 1.2, 1);
    sprite.position.y = style === 'hill' ? 5.4 : 4.9;
    this.group.add(sprite);

    if (style === 'flag') {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x9ba5ae, metalness: 0.7, roughness: 0.35 }));
      pole.position.y = 2.1;
      this.group.add(pole);
      const flagGeo = new THREE.PlaneGeometry(1.45, 0.85, 6, 2);
      // Subtle wave along the fly edge.
      const pos = flagGeo.attributes.position!;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setZ(i, Math.sin((x + 0.7) * 4.2) * 0.09);
      }
      pos.needsUpdate = true;
      flagGeo.computeVertexNormals();
      this.flagMat = new THREE.MeshBasicMaterial({ color: 0xf2c14e, side: THREE.DoubleSide, toneMapped: false });
      const flag = new THREE.Mesh(flagGeo, this.flagMat);
      flag.position.set(0.74, 3.72, 0);
      this.group.add(flag);
      const poleLight = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfff2c0, toneMapped: false }));
      poleLight.position.y = 4.24;
      this.group.add(poleLight);
    } else {
      this.flagMat = this.discMat;
      // Vertical beacon ring stacks.
      for (let i = 0; i < 3; i++) {
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(0.9 + i * 0.28, 0.035, 6, 36),
          new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.5 - i * 0.12, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
        );
        r.rotation.x = Math.PI / 2;
        r.position.y = 1.2 + i * 0.8;
        this.group.add(r);
      }
    }
  }

  colorFor(owner: number, contested: boolean): number {
    if (contested) return 0xfff1e0;
    if (owner === 0) return 0x4fd8ff;
    if (owner === 1) return 0xff493d;
    return 0xf2c14e;
  }

  setState(owner: number, contested: boolean, active = true): void {
    this.owner = owner;
    this.contested = contested;
    this.active = active;
    this.group.visible = active;
    if (!active) return;
    const col = this.colorFor(owner, contested);
    this.baseColor.set(col);
    this.ringMat.color.set(col);
    this.discMat.color.set(col);
    if (this.flagMat !== this.discMat) this.flagMat.color.set(col);
    this.labelMat.color.set(contested ? 0xffffff : 0xffffff);
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.material !== this.ringMat && mesh.material !== this.discMat && mesh.material !== this.flagMat) {
        const mat = mesh.material as THREE.MeshBasicMaterial;
        if (mat && mat.isMeshBasicMaterial && mat.transparent && o !== this.group) mat.color.set(col);
      }
    });
    const c = new THREE.Color(col);
    const css = `#${c.getHexString()}`;
    this.updateLabel(css);
  }

  private lastLabelColor = '';
  private updateLabel(css: string): void {
    if (css === this.lastLabelColor) return;
    this.lastLabelColor = css;
    const next = makeZoneLabelTexture(this.label, css);
    this.labelMat.map = next;
    this.labelMat.needsUpdate = true;
    this.labelTex.dispose();
    this.labelTex = next;
  }

  getStyle(): ZoneStyle {
    return this.style;
  }

  update(elapsed: number): void {
    if (!this.group.visible) return;
    const pulse = 1 + Math.sin(elapsed * (this.contested ? 9 : 3.2)) * (this.contested ? 0.016 : 0.008);
    this.group.scale.set(pulse, 1, pulse);
    this.ringMat.opacity = this.contested ? 0.6 + 0.35 * Math.sin(elapsed * 10) ** 2 : 0.82 + 0.12 * Math.sin(elapsed * 3.0);
    this.discMat.opacity = this.contested ? 0.08 : 0.05;
  }
}
