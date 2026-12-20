import * as THREE from 'three';

export type AtmosphereMode = 'day' | 'zombies';

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uHaloColor;
  uniform vec3 uSunDir;
  uniform float uNight;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { s += noise(p) * a; p *= 2.03; a *= 0.5; }
    return s;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;
    float up = pow(clamp(h, 0.0, 1.0), 0.48);
    vec3 col = mix(uHorizonColor, uTopColor, up);
    col = mix(col, uGroundColor, smoothstep(0.0, -0.22, h));

    // Warm horizon haze bands.
    float band = exp(-abs(h) * 9.0);
    col += uHaloColor * band * (0.16 + 0.1 * fbm(vec2(atan(dir.z, dir.x) * 3.0, h * 12.0)));

    // Sun / moon disc and scattering halo.
    float sd = max(dot(dir, normalize(uSunDir)), 0.0);
    float disc = smoothstep(0.9982, 0.99945, sd);
    float halo = pow(sd, 22.0) * 0.55 + pow(sd, 140.0) * 0.85;
    col += uHaloColor * halo * (1.0 - uNight * 0.45);
    col += uSunColor * disc * mix(3.2, 1.6, uNight);

    // Sparse wispy clouds lit by the low sun.
    if (h > 0.01) {
      vec2 cuv = dir.xz / (h + 0.35) * 2.2;
      float c = fbm(cuv + vec2(4.0, 1.3));
      float wisp = smoothstep(0.56, 0.82, c) * smoothstep(0.01, 0.16, h) * smoothstep(0.85, 0.25, h);
      vec3 cloudCol = mix(uHaloColor * 0.9, uTopColor * 0.55 + uHaloColor * 0.45, smoothstep(0.15, 0.7, h));
      col = mix(col, cloudCol, wisp * mix(0.42, 0.2, uNight));
    }

    // Subtle dithering prevents banding.
    col += (hash(gl_FragCoord.xy) - 0.5) * 0.012;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.11 + aPhase) * 1.3;
    p.y += sin(uTime * 0.21 + aPhase * 2.1) * 0.55;
    p.z += cos(uTime * 0.09 + aPhase * 1.7) * 1.3;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (120.0 / max(1.0, -mv.z));
    vAlpha = 0.35 + 0.35 * sin(uTime * 0.45 + aPhase * 3.0);
  }
`;

const DUST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.06, d) * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

/**
 * Golden-hour directional sun, hemisphere bounce, procedural sky dome,
 * drifting volumetric dust shafts, and a crimson night variant for Zombies.
 */
export class LightingAndAtmosphere {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly dustMat: THREE.ShaderMaterial;
  private readonly dust: THREE.Points;
  private readonly emergencyGroup = new THREE.Group();
  private readonly spotTargets: THREE.Object3D[] = [];
  private mode: AtmosphereMode = 'day';
  private readonly daySunDir = new THREE.Vector3(-0.62, 0.42, 0.46).normalize();
  private readonly nightSunDir = new THREE.Vector3(-0.28, 0.72, 0.34).normalize();

  constructor(private readonly scene: THREE.Scene) {
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTopColor: { value: new THREE.Color(0x203f68) },
        uHorizonColor: { value: new THREE.Color(0xf0a15c) },
        uGroundColor: { value: new THREE.Color(0x2a2622) },
        uSunColor: { value: new THREE.Color(0xffe2b0) },
        uHaloColor: { value: new THREE.Color(0xff8a45) },
        uSunDir: { value: this.daySunDir.clone() },
        uNight: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: true,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 20), this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    sky.name = 'sky-dome';
    scene.add(sky);

    this.sun = new THREE.DirectionalLight(0xffc78f, 3.4);
    this.sun.position.copy(this.daySunDir).multiplyScalar(78);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 190;
    const cam = this.sun.shadow.camera;
    cam.left = -52; cam.right = 52; cam.top = 46; cam.bottom = -46;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.045;
    this.sun.target.position.set(0, 0, 0);
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xffd8b6, 0x2c323b, 0.72);
    scene.add(this.hemi);

    // Volumetric dust motes.
    const count = 520;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 88;
      positions[i * 3 + 1] = 0.4 + Math.random() * 8.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 62;
      phases[i] = Math.random() * Math.PI * 2;
      sizes[i] = 0.7 + Math.random() * 1.8;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.5) },
        uColor: { value: new THREE.Color(0xffd09a) },
        uOpacity: { value: 0.5 },
      },
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    this.dust = new THREE.Points(dustGeo, this.dustMat);
    this.dust.frustumCulled = false;
    this.dust.name = 'dust-motes';
    scene.add(this.dust);

    // Crimson emergency spotlights for Zombies.
    const spots: Array<{ pos: [number, number, number]; target: [number, number, number]; color: number }> = [
      { pos: [-34, 11, 2], target: [-34, 0, 1], color: 0xff2a24 },
      { pos: [2, 12, 3], target: [2, 0, 8], color: 0xff3326 },
      { pos: [31, 11, 2], target: [31, 0, 8], color: 0xff2a24 },
      { pos: [0, 12, 24], target: [0, 0, 4], color: 0xff452a },
    ];
    for (const s of spots) {
      const light = new THREE.SpotLight(s.color, 720, 34, 0.52, 0.65, 1.6);
      light.position.set(...s.pos);
      const target = new THREE.Object3D();
      target.position.set(...s.target);
      light.target = target;
      this.scene.add(target);
      this.emergencyGroup.add(light);
      this.spotTargets.push(target);
      // Visible light shaft cone.
      const height = 12;
      const radius = Math.tan(0.42) * height * 0.7;
      const coneMat = new THREE.MeshBasicMaterial({
        color: s.color, transparent: true, opacity: 0.045, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 20, 1, true), coneMat);
      const dx = s.target[0] - s.pos[0];
      const dy = s.target[1] - s.pos[1];
      const dz = s.target[2] - s.pos[2];
      const len = Math.hypot(dx, dy, dz);
      cone.position.set(s.pos[0] + dx * 0.42, s.pos[1] + dy * 0.42 + 1.5, s.pos[2] + dz * 0.42);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(dx, dy, dz).normalize());
      cone.scale.set(1, len * 0.62 / height, 1);
      cone.renderOrder = 3;
      this.emergencyGroup.add(cone);
    }
    this.emergencyGroup.visible = false;
    scene.add(this.emergencyGroup);
  }

  setMode(mode: AtmosphereMode): void {
    this.mode = mode;
    const fog = this.scene.fog as THREE.FogExp2 | null;
    const u = this.skyMat.uniforms;
    if (mode === 'day') {
      u.uTopColor!.value.set(0x203f68);
      u.uHorizonColor!.value.set(0xf0a15c);
      u.uGroundColor!.value.set(0x2a2622);
      u.uSunColor!.value.set(0xffe2b0);
      u.uHaloColor!.value.set(0xff8a45);
      u.uSunDir!.value.copy(this.daySunDir);
      u.uNight!.value = 0;
      this.sun.color.set(0xffc78f);
      this.sun.intensity = 3.4;
      this.sun.position.copy(this.daySunDir).multiplyScalar(78);
      this.hemi.color.set(0xffd8b6);
      this.hemi.groundColor.set(0x2c323b);
      this.hemi.intensity = 0.72;
      this.scene.environmentIntensity = 0.46;
      if (fog) { fog.color.set(0xb38f73); fog.density = 0.0054; }
      this.scene.background = new THREE.Color(0x1b2028);
      this.dustMat.uniforms.uColor!.value.set(0xffd09a);
      this.dustMat.uniforms.uOpacity!.value = 0.52;
      this.emergencyGroup.visible = false;
    } else {
      u.uTopColor!.value.set(0x05060b);
      u.uHorizonColor!.value.set(0x351015);
      u.uGroundColor!.value.set(0x050406);
      u.uSunColor!.value.set(0xe04a3a);
      u.uHaloColor!.value.set(0xb3221f);
      u.uSunDir!.value.copy(this.nightSunDir);
      u.uNight!.value = 1;
      this.sun.color.set(0xc9483c);
      this.sun.intensity = 1.35;
      this.sun.position.copy(this.nightSunDir).multiplyScalar(78);
      this.hemi.color.set(0x4b1a20);
      this.hemi.groundColor.set(0x07070c);
      this.hemi.intensity = 0.5;
      this.scene.environmentIntensity = 0.26;
      if (fog) { fog.color.set(0x1a0709); fog.density = 0.0165; }
      this.scene.background = new THREE.Color(0x060407);
      this.dustMat.uniforms.uColor!.value.set(0xff5a48);
      this.dustMat.uniforms.uOpacity!.value = 0.75;
      this.emergencyGroup.visible = true;
    }
  }

  getMode(): AtmosphereMode {
    return this.mode;
  }

  update(dt: number, elapsed: number): void {
    this.dustMat.uniforms.uTime!.value = elapsed;
    this.dustMat.uniforms.uPixelRatio!.value = Math.min(window.devicePixelRatio || 1, 1.5);
    if (this.mode === 'zombies') {
      // Flickering tension in the emergency lights.
      let idx = 0;
      for (const child of this.emergencyGroup.children) {
        if ((child as THREE.SpotLight).isSpotLight) {
          const flicker = 0.82 + 0.12 * Math.sin(elapsed * 6.3 + idx * 2.1) + 0.06 * Math.sin(elapsed * 17.7 + idx);
          (child as THREE.SpotLight).intensity = 720 * flicker;
          idx++;
        }
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.sun, this.sun.target, this.hemi, this.emergencyGroup, this.skyMat && this.dust);
  }
}
