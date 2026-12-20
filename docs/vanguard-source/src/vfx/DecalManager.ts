import * as THREE from 'three';
import type { WorldMaterial } from '../physics/CollisionWorld';

type DecalKind = 'hole' | 'silver' | 'scorch' | 'blood';

function makeDecalTexture(kind: DecalKind): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  const cx = 64;
  const cy = 64;
  if (kind === 'hole' || kind === 'silver') {
    ctx.fillStyle = kind === 'hole' ? 'rgba(38,35,32,0.55)' : 'rgba(60,65,72,0.5)';
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const len = 18 + Math.random() * 34;
      ctx.strokeStyle = kind === 'hole' ? 'rgba(22,20,18,0.5)' : 'rgba(190,200,210,0.55)';
      ctx.lineWidth = 1 + Math.random() * 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30);
    g.addColorStop(0, 'rgba(8,8,8,0.98)');
    g.addColorStop(0.35, 'rgba(18,16,15,0.9)');
    g.addColorStop(0.8, 'rgba(30,27,25,0.4)');
    g.addColorStop(1, 'rgba(30,27,25,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fill();
    if (kind === 'silver') {
      ctx.strokeStyle = 'rgba(205,212,220,0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 15, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (kind === 'scorch') {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
    g.addColorStop(0, 'rgba(8,7,6,0.9)');
    g.addColorStop(0.45, 'rgba(18,15,13,0.68)');
    g.addColorStop(0.8, 'rgba(24,20,17,0.28)');
    g.addColorStop(1, 'rgba(24,20,17,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 12 + Math.random() * 42;
      ctx.fillStyle = `rgba(10,9,8,${0.15 + Math.random() * 0.35})`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2 + Math.random() * 5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 54);
    g.addColorStop(0, 'rgba(110,12,10,0.88)');
    g.addColorStop(0.55, 'rgba(86,10,9,0.6)');
    g.addColorStop(1, 'rgba(70,8,8,0)');
    ctx.fillStyle = g;
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 24;
      const rr = 14 + Math.random() * 22;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, rr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(70,8,8,0.7)';
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 30 + Math.random() * 28;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + Math.random() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface DecalSlot {
  mesh: THREE.Mesh;
  active: boolean;
  bornAt: number;
}

/**
 * Ring-buffer decal pool: projected bullet holes per surface material, scorch
 * marks, blood splats and glass cracks. Oldest decals are evicted automatically.
 */
export class DecalManager {
  private readonly slots: DecalSlot[] = [];
  private readonly materials: Record<DecalKind, THREE.MeshBasicMaterial>;
  private readonly textures: THREE.CanvasTexture[] = [];
  private readonly geometry: THREE.PlaneGeometry;
  private cursor = 0;
  private clock = 0;
  private readonly max = 110;
  private readonly fadeAfter = 26;
  private readonly scratchNormal = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(private readonly scene: THREE.Scene) {
    this.geometry = new THREE.PlaneGeometry(1, 1);
    const makeMat = (kind: DecalKind): THREE.MeshBasicMaterial => {
      const tex = makeDecalTexture(kind);
      this.textures.push(tex);
      return new THREE.MeshBasicMaterial({
        map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
        polygonOffsetUnits: -4, toneMapped: false, opacity: 0.95,
      });
    };
    this.materials = { hole: makeMat('hole'), silver: makeMat('silver'), scorch: makeMat('scorch'), blood: makeMat('blood') };
    for (let i = 0; i < this.max; i++) {
      const mesh = new THREE.Mesh(this.geometry, this.materials.hole);
      mesh.visible = false;
      mesh.frustumCulled = true;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.slots.push({ mesh, active: false, bornAt: 0 });
    }
  }

  private place(kind: DecalKind, point: THREE.Vector3, normal: THREE.Vector3, size: number, spin: number): void {
    const slot = this.slots[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.max;
    slot.active = true;
    slot.bornAt = this.clock;
    slot.mesh.material = this.materials[kind];
    slot.mesh.material.opacity = 0.95;
    slot.mesh.visible = true;
    this.scratchNormal.copy(normal).normalize();
    slot.mesh.position.copy(point).addScaledVector(this.scratchNormal, 0.018);
    this.scratchQuat.setFromUnitVectors(this.zAxis, this.scratchNormal);
    slot.mesh.quaternion.copy(this.scratchQuat);
    slot.mesh.rotateZ(spin);
    slot.mesh.scale.setScalar(size);
  }

  addBulletHole(point: THREE.Vector3, normal: THREE.Vector3, material: WorldMaterial): void {
    if (material === 'glass') return; // glass shatters into particles instead
    const kind: DecalKind = material === 'metal' ? 'silver' : 'hole';
    const size = material === 'metal' ? 0.22 + Math.random() * 0.1 : 0.2 + Math.random() * 0.13;
    this.place(kind, point, normal, size, Math.random() * Math.PI * 2);
    if (material === 'wood' && Math.random() < 0.5) {
      this.place('hole', point, normal, size * 0.8, Math.random() * Math.PI * 2);
    }
  }

  addScorch(point: THREE.Vector3, normal: THREE.Vector3, radius: number): void {
    this.place('scorch', point, normal, radius * 2.1, Math.random() * Math.PI * 2);
  }

  addBlood(point: THREE.Vector3, normal: THREE.Vector3): void {
    this.place('blood', point, normal, 0.38 + Math.random() * 0.3, Math.random() * Math.PI * 2);
  }

  update(dt: number): void {
    this.clock += dt;
    for (const slot of this.slots) {
      if (!slot.active) continue;
      const age = this.clock - slot.bornAt;
      if (age > this.fadeAfter + 4) {
        slot.active = false;
        slot.mesh.visible = false;
      } else if (age > this.fadeAfter) {
        const mat = slot.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 0.95 * (1 - (age - this.fadeAfter) / 4));
      }
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  clear(): void {
    for (const s of this.slots) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const key of Object.keys(this.materials) as DecalKind[]) this.materials[key].opacity = 0.95;
    this.cursor = 0;
  }

  dispose(): void {
    for (const s of this.slots) this.scene.remove(s.mesh);
    this.geometry.dispose();
    for (const key of Object.keys(this.materials) as DecalKind[]) this.materials[key].dispose();
    for (const t of this.textures) t.dispose();
  }
}
