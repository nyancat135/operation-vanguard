import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GraphicsQuality } from './GameTypes';

const DamageShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uIntensity: { value: 0 },
    uSuppression: { value: 0 },
    uBlind: { value: 0 },
    uTime: { value: 0 },
    uBloodDir: { value: new THREE.Vector2(0, 1) },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uIntensity;
    uniform float uSuppression;
    uniform float uBlind;
    uniform float uTime;
    uniform vec2 uBloodDir;
    uniform float uAspect;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float radial = smoothstep(0.02, 0.42, r2);
      float ca = (uIntensity * 0.012 + uSuppression * 0.006) * radial;
      vec2 dir = centered * ca;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + dir).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - dir).b;

      // Radial blur under suppression / heavy damage.
      float blur = (uSuppression * 0.55 + uIntensity * 0.25) * radial;
      if (blur > 0.002) {
        vec3 acc = col;
        for (int i = 1; i <= 5; i++) {
          float s = 1.0 - float(i) * 0.018 * blur * 6.0;
          acc += texture2D(tDiffuse, 0.5 + centered * s).rgb;
        }
        col = acc / 6.0;
      }

      // Directional crimson blood vignette.
      vec2 nd = normalize(centered + vec2(0.0001));
      float dirMask = smoothstep(0.15, 0.95, dot(nd, normalize(uBloodDir)));
      float edge = smoothstep(0.08, 0.42, r2);
      float blood = uIntensity * edge * (0.35 + 0.65 * dirMask);
      col = mix(col, vec3(0.42, 0.015, 0.01), clamp(blood * 0.72, 0.0, 0.8));
      // Dark desaturated edges when badly hurt.
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(lum) * vec3(1.05, 0.86, 0.84), uIntensity * edge * 0.45);

      // Flashbang whiteout.
      col = mix(col, vec3(1.0, 0.98, 0.94), clamp(uBlind, 0.0, 1.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/** WebGL2 renderer, scene, camera, procedural environment and post-processing chain. */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly composer: EffectComposer;
  readonly bloomPass: UnrealBloomPass;
  readonly damagePass: ShaderPass;
  private readonly resizeObserver: ResizeObserver;
  private quality: GraphicsQuality = 'high';
  private envTexture: THREE.Texture | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0d12);
    this.scene.fog = new THREE.FogExp2(0x1a1d22, 0.0065);

    this.camera = new THREE.PerspectiveCamera(92, 1, 0.025, 320);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height, false);

    // Procedural studio environment for PBR reflections.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTexture = pmrem.fromScene(room, 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.42;
    room.dispose?.();
    pmrem.dispose();

    const target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.45, 0.42, 0.88);
    this.composer.addPass(this.bloomPass);
    this.damagePass = new ShaderPass(DamageShader);
    this.damagePass.uniforms.uAspect!.value = width / height;
    this.composer.addPass(this.damagePass);
    this.composer.addPass(new OutputPass());

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(document.body);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  resize = (): void => {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const pr = this.quality === 'high' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(width, height);
    this.damagePass.uniforms.uAspect!.value = width / height;
  };

  setQuality(quality: GraphicsQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.bloomPass.enabled = quality === 'high';
    this.renderer.shadowMap.enabled = quality === 'high';
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m.needsUpdate = true;
      }
    });
    this.resize();
  }

  setScreenEffects(intensity: number, suppression: number, blind: number, bloodDirX: number, bloodDirY: number, time: number): void {
    const u = this.damagePass.uniforms;
    u.uIntensity!.value = intensity;
    u.uSuppression!.value = suppression;
    u.uBlind!.value = blind;
    u.uBloodDir!.value.set(bloodDirX, bloodDirY);
    u.uTime!.value = time;
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.resize);
    this.envTexture?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
