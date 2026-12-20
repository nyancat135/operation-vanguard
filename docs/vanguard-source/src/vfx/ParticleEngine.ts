import * as THREE from 'three';
import type { WorldMaterial } from '../physics/CollisionWorld';

const MAX_PARTICLES = 900;

interface Particle {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  size: number;
  r: number; g: number; b: number;
  gravity: number; drag: number;
  alpha: number;
}

export interface BurstOptions {
  count: number;
  speed: number;
  life: number;
  size: number;
  color: number | [number, number, number];
  intensity?: number;
  spread?: number;
  gravity?: number;
  drag?: number;
  alpha?: number;
  dir?: THREE.Vector3;
  posJitter?: number;
  upBias?: number;
}

function colorToRgb(color: number | [number, number, number], intensity: number): [number, number, number] {
  if (Array.isArray(color)) return [color[0] * intensity, color[1] * intensity, color[2] * intensity];
  const r = ((color >> 16) & 255) / 255;
  const g = ((color >> 8) & 255) / 255;
  const b = (color & 255) / 255;
  return [r * intensity, g * intensity, b * intensity];
}

/**
 * Fully pooled GPU point-sprite particle system: muzzle flashes, impact dust,
 * concrete chips, sparks, blood, explosion fireballs, glass shards and smoke.
 * Zero allocations per frame; inactive particles are recycled ring-buffer style.
 */
export class ParticleEngine {
  readonly points: THREE.Points;
  private readonly particles: Particle[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private cursor = 0;
  private activeCount = 0;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1,
        size: 1, r: 1, g: 1, b: 1, gravity: 0, drag: 0, alpha: 1,
      });
    }
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    this.alphas = new Float32Array(MAX_PARTICLES);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, 0), 120);

    this.material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.5) } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (320.0 / max(0.5, -mv.z)) * uPixelRatio;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.08, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      toneMapped: false,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.name = 'particles';
    scene.add(this.points);
  }

  private acquire(): Particle {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = (this.cursor + i) % MAX_PARTICLES;
      if (!this.particles[idx]!.active) {
        this.cursor = (idx + 1) % MAX_PARTICLES;
        return this.particles[idx]!;
      }
    }
    const p = this.particles[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    return p;
  }

  spawnBurst(origin: THREE.Vector3, opts: BurstOptions): void {
    const [cr, cg, cb] = colorToRgb(opts.color, opts.intensity ?? 1);
    const spread = opts.spread ?? 1;
    const upBias = opts.upBias ?? 0;
    const dir = opts.dir;
    for (let i = 0; i < opts.count; i++) {
      const p = this.acquire();
      p.active = true;
      const jitter = opts.posJitter ?? 0.04;
      p.x = origin.x + (Math.random() - 0.5) * jitter;
      p.y = origin.y + (Math.random() - 0.5) * jitter;
      p.z = origin.z + (Math.random() - 0.5) * jitter;
      // Directional bias plus cone spread.
      let dx = (Math.random() - 0.5) * 2 * spread;
      let dy = (Math.random() - 0.5) * 2 * spread + upBias;
      let dz = (Math.random() - 0.5) * 2 * spread;
      if (dir) {
        dx += dir.x; dy += dir.y; dz += dir.z;
      }
      const len = Math.hypot(dx, dy, dz) || 1;
      const sp = opts.speed * (0.35 + Math.random() * 0.85);
      p.vx = (dx / len) * sp;
      p.vy = (dy / len) * sp;
      p.vz = (dz / len) * sp;
      p.maxLife = opts.life * (0.6 + Math.random() * 0.65);
      p.life = p.maxLife;
      p.size = opts.size * (0.7 + Math.random() * 0.7);
      const tint = 0.85 + Math.random() * 0.3;
      p.r = cr * tint;
      p.g = cg * tint;
      p.b = cb * tint;
      p.gravity = opts.gravity ?? 0;
      p.drag = opts.drag ?? 1.2;
      p.alpha = opts.alpha ?? 1;
    }
  }

  spawnMuzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3, suppressed: boolean): void {
    if (suppressed) {
      this.spawnBurst(pos, { count: 2, speed: 1.2, life: 0.05, size: 0.16, color: 0xffb066, intensity: 2.2, dir, spread: 0.5 });
      return;
    }
    this.spawnBurst(pos, { count: 4, speed: 2.4, life: 0.075, size: 0.32, color: 0xffc56a, intensity: 3.2, dir, spread: 0.55, drag: 3 });
    this.spawnBurst(pos, { count: 2, speed: 0.9, life: 0.45, size: 0.3, color: 0x9a9a9a, intensity: 0.7, dir, spread: 0.6, gravity: -0.4, drag: 1.6, alpha: 0.28 });
  }

  spawnImpact(pos: THREE.Vector3, normal: THREE.Vector3, material: WorldMaterial | 'flesh'): void {
    if (material === 'metal') {
      this.spawnBurst(pos, { count: 8, speed: 5.5, life: 0.32, size: 0.075, color: 0xffd27a, intensity: 3.0, dir: normal, spread: 0.9, gravity: 9.8, drag: 0.6 });
      this.spawnBurst(pos, { count: 2, speed: 0.8, life: 0.4, size: 0.22, color: 0x969696, intensity: 0.7, dir: normal, spread: 0.6, alpha: 0.25 });
    } else if (material === 'wood') {
      this.spawnBurst(pos, { count: 7, speed: 3.0, life: 0.45, size: 0.11, color: 0xb08a5a, intensity: 0.9, dir: normal, spread: 0.9, gravity: 8, drag: 0.8 });
      this.spawnBurst(pos, { count: 3, speed: 0.7, life: 0.5, size: 0.26, color: 0xb59c7d, intensity: 0.65, dir: normal, spread: 0.5, alpha: 0.22 });
    } else if (material === 'glass') {
      this.spawnGlass(pos);
    } else if (material === 'flesh') {
      this.spawnBlood(pos, normal);
    } else {
      this.spawnBurst(pos, { count: 6, speed: 2.8, life: 0.4, size: 0.1, color: 0xbcb6ab, intensity: 0.9, dir: normal, spread: 0.85, gravity: 7, drag: 1.0 });
      this.spawnBurst(pos, { count: 4, speed: 0.8, life: 0.65, size: 0.3, color: 0xb7b0a3, intensity: 0.7, dir: normal, spread: 0.55, gravity: -0.3, drag: 2.0, alpha: 0.3 });
    }
  }

  spawnBlood(pos: THREE.Vector3, dir: THREE.Vector3): void {
    this.spawnBurst(pos, { count: 9, speed: 2.9, life: 0.42, size: 0.1, color: 0xa81414, intensity: 0.95, dir, spread: 0.9, gravity: 9.5, drag: 1.0, posJitter: 0.1 });
    this.spawnBurst(pos, { count: 3, speed: 0.6, life: 0.5, size: 0.24, color: 0x7a1010, intensity: 0.6, dir, spread: 0.7, gravity: -0.2, drag: 2.0, alpha: 0.32 });
  }

  spawnGlass(pos: THREE.Vector3): void {
    this.spawnBurst(pos, { count: 14, speed: 4.2, life: 0.7, size: 0.085, color: 0xcdefff, intensity: 1.7, spread: 1, gravity: 8.5, drag: 0.7, posJitter: 0.5 });
  }

  spawnExplosion(pos: THREE.Vector3, radius = 3): void {
    const scale = Math.max(0.7, Math.min(2.4, radius / 3.2));
    this.spawnBurst(pos, { count: 18, speed: 7.5 * scale, life: 0.45, size: 0.8 * scale, color: 0xffb347, intensity: 3.4, spread: 1, gravity: 1.8, drag: 2.2, posJitter: 0.5 });
    this.spawnBurst(pos, { count: 12, speed: 11 * scale, life: 0.65, size: 0.12, color: 0xffe9a8, intensity: 3.2, spread: 1, gravity: 8.5, drag: 0.8 });
    this.spawnBurst(pos, { count: 14, speed: 3.2 * scale, life: 1.8, size: 1.15 * scale, color: 0x4a4744, intensity: 0.8, spread: 0.9, gravity: -1.3, drag: 1.5, alpha: 0.5, upBias: 0.9, posJitter: 1.0 });
  }

  spawnSmokePuff(pos: THREE.Vector3, dir: THREE.Vector3): void {
    this.spawnBurst(pos, { count: 8, speed: 1.4, life: 1.2, size: 0.5, color: 0xc4c8cc, intensity: 0.75, dir, spread: 0.75, gravity: -0.5, drag: 1.6, alpha: 0.42, posJitter: 0.25 });
  }

  spawnDust(pos: THREE.Vector3, material: string): void {
    const col = material === 'metal' ? 0xb9c0c6 : material === 'wood' ? 0xbfa98a : 0xb8afa0;
    this.spawnBurst(pos, { count: 3, speed: 0.65, life: 0.45, size: 0.2, color: col, intensity: 0.75, spread: 0.8, gravity: -0.25, drag: 2.0, alpha: 0.24, posJitter: 0.12, upBias: 0.35 });
  }

  spawnSparks(pos: THREE.Vector3, normal: THREE.Vector3, count = 12): void {
    this.spawnBurst(pos, { count, speed: 7, life: 0.4, size: 0.08, color: 0xffd27a, intensity: 3.0, dir: normal, spread: 1, gravity: 9.8, drag: 0.7 });
  }

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i]!;
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      const dragK = Math.exp(-p.drag * dt);
      p.vx *= dragK;
      p.vz *= dragK;
      p.vy = p.vy * dragK - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.02 && p.gravity > 0) {
        p.y = 0.02;
        p.vy *= -0.28;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      const t = p.life / p.maxLife;
      const o = n * 3;
      this.positions[o] = p.x;
      this.positions[o + 1] = p.y;
      this.positions[o + 2] = p.z;
      this.colors[o] = p.r;
      this.colors[o + 1] = p.g;
      this.colors[o + 2] = p.b;
      this.sizes[n] = p.size * (0.55 + 0.45 * t);
      this.alphas[n] = p.alpha * Math.min(1, t * 2.4);
      n++;
    }
    this.activeCount = n;
    this.geometry.setDrawRange(0, n);
    if (n > 0 || this.activeCount > 0) {
      (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }
    this.material.uniforms.uPixelRatio!.value = Math.min(window.devicePixelRatio || 1, 1.5);
  }

  get liveCount(): number {
    return this.activeCount;
  }

  clear(): void {
    for (const p of this.particles) p.active = false;
    this.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.points.parent?.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}
