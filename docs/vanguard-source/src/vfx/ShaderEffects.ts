import * as THREE from 'three';
import type { OpticSpec, OpticType } from '../weapons/WeaponDefinitions';

const TYPE_INDEX: Record<OpticType, number> = { iron: 0, reflex: 1, holo: 2, acog: 3, sniper: 4 };

export interface ReticleHandle {
  material: THREE.ShaderMaterial;
  uniforms: {
    uParallax: { value: THREE.Vector2 };
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
  };
}

/**
 * Holographic reticle shader. The reticle is drawn on a small lens plane inside
 * the optic housing. A view-space UV offset shifts the pattern with weapon sway
 * so it appears projected at infinity and never slides out of the glass.
 */
export function createReticleMaterial(optic: OpticSpec): ReticleHandle {
  const uniforms = {
    uParallax: { value: new THREE.Vector2(0, 0) },
    uColor: { value: new THREE.Color(optic.color) },
    uType: { value: TYPE_INDEX[optic.type] },
    uOpacity: { value: 1.0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uParallax;
      uniform vec3 uColor;
      uniform float uType;
      uniform float uOpacity;
      varying vec2 vUv;

      float ring(float r, float radius, float width) {
        return 1.0 - smoothstep(width * 0.5, width, abs(r - radius));
      }
      float bar(vec2 p, vec2 halfSize) {
        vec2 d = abs(p) - halfSize;
        return 1.0 - smoothstep(0.0, 0.012, max(d.x, d.y));
      }

      void main() {
        // Clamp the parallax offset inside the glass aperture.
        vec2 offset = clamp(uParallax, vec2(-0.09), vec2(0.09));
        vec2 p = vUv - 0.5 - offset;
        float r = length(p) * 2.0;
        float a = 0.0;
        vec3 col = uColor;

        if (uType < 0.5) {
          // Iron sights: tiny center bead.
          a += 1.0 - smoothstep(0.045, 0.075, r);
        } else if (uType < 1.5) {
          // Reflex: crisp 2 MOA dot with faint outer ring.
          a += 1.0 - smoothstep(0.075, 0.108, r);
          a += ring(r, 0.56, 0.055) * 0.42;
          a += bar(p, vec2(0.012, 0.075)) * step(0.22, r) * 0.5;
          a += bar(p, vec2(0.075, 0.012)) * step(0.22, r) * 0.5;
        } else if (uType < 2.5) {
          // Holographic: 68 MOA ring, four ticks, center dot.
          a += 1.0 - smoothstep(0.06, 0.1, r);
          a += ring(r, 0.62, 0.06) * 0.95;
          a += ring(r, 0.16, 0.035) * 0.45;
          a += bar(p + vec2(0.0, 0.18), vec2(0.014, 0.04)) * 0.8;
          a += bar(p - vec2(0.0, 0.18), vec2(0.014, 0.04)) * 0.8;
          a += bar(p + vec2(0.18, 0.0), vec2(0.04, 0.014)) * 0.8;
          a += bar(p - vec2(0.18, 0.0), vec2(0.04, 0.014)) * 0.8;
        } else if (uType < 3.5) {
          // ACOG prism: illuminated chevron + drop ladder.
          vec2 q = p;
          float chev = 1.0 - smoothstep(0.035, 0.06, abs(q.y + 0.065 - abs(q.x) * 1.15));
          a += chev * step(abs(q.x), 0.055) * step(-0.08, q.y);
          a += 1.0 - smoothstep(0.04, 0.07, r);
          a += bar(p + vec2(0.0, 0.115), vec2(0.008, 0.035)) * 0.55;
          a += bar(p + vec2(0.0, 0.19), vec2(0.014, 0.038)) * 0.55;
          a += bar(p + vec2(0.0, 0.265), vec2(0.02, 0.04)) * 0.55;
          // Etched crosshair lines.
          a += bar(p, vec2(0.36, 0.005)) * 0.35 * step(0.08, abs(p.x));
          a += bar(p, vec2(0.005, 0.36)) * 0.35 * step(0.08, abs(p.y));
          col = mix(uColor, vec3(1.0, 0.45, 0.15), 0.25);
        } else {
          // Sniper: mil-dot crosshair (used on the scope lens plate).
          vec2 q = p / 0.34;
          float hLine = bar(q, vec2(0.92, 0.007)) * step(0.09, abs(q.y));
          float vLine = bar(q, vec2(0.007, 0.92)) * step(0.09, abs(q.x));
          a += hLine * 0.85 + vLine * 0.85;
          a += 1.0 - smoothstep(0.03, 0.055, r);
          for (int i = 1; i <= 4; i++) {
            float f = float(i) * 0.17;
            a += bar(p - vec2(f, 0.0), vec2(0.011, 0.045)) * 0.6;
            a += bar(p + vec2(f, 0.0), vec2(0.011, 0.045)) * 0.6;
            a += bar(p - vec2(0.0, f), vec2(0.045, 0.011)) * 0.6;
            a += bar(p + vec2(0.0, f), vec2(0.045, 0.011)) * 0.6;
          }
        }
        float edgeFade = 1.0 - smoothstep(0.47, 0.5, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
        a = clamp(a, 0.0, 1.0) * edgeFade * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * 2.6, a);
      }
    `,
  });
  return { material, uniforms: uniforms as ReticleHandle['uniforms'] };
}

/** Creates a procedural radial muzzle-flash texture (no external files). */
export function createMuzzleFlashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,245,1)');
  g.addColorStop(0.18, 'rgba(255,225,150,0.98)');
  g.addColorStop(0.45, 'rgba(255,140,45,0.62)');
  g.addColorStop(1, 'rgba(255,70,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const len = i % 2 === 0 ? 62 : 42;
    const grad = ctx.createLinearGradient(64, 64, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
    grad.addColorStop(0, 'rgba(255,240,190,0.95)');
    grad.addColorStop(1, 'rgba(255,120,20,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = i % 2 === 0 ? 8 : 4;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
