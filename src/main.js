import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { WEAPON_DEFS, ALL_WEAPON_DEFS, PACK_FILE_NAMES, buildWeaponModel, buildHands, setHandLook, getHandLook, setMikuGunSkin, getMikuGunSkinState, loadGunPack, getPackModelStats, setupWeaponPackGltf, getWeaponPackModelNames, hasWeaponPack } from './weapons.js';
import { GG_DEFS } from './gunPack.js';
import { buildOutpost } from './map2.js';
import { buildExtraMap, EXTRA_MAP_IDS } from './maps.js';
import { buildImportedMap, setupImportedTemplate } from './importedMaps.js';
import { IMPORTED_MAP_IDS } from './importedMapData.js';
import { applyNamedPbr } from './textures.js';
import { buildMedkitModel } from './medkit.js';
import { buildSupplyCrate } from './supply.js';
import { Net, makeRoomCode, normalizeCode } from './multiplayer.js';
import {
  initAudio, toggleMute, setMuted, setVolume, playShot, playKnife, playHit, playEmpty, playReload, playDraw, playHolster, playHurt,
  playMedkitOpen, playPillRattle, playGulp, playMedkitClose, playDropFall, playDropLand, playSupplyOpen, playPickup, playFanfare, getGunSoundState,
  playExplosion, getExplosionState, isMuted, getVolume,
} from './audio.js';
import { createVanguardLayer } from './vanguard/layer.js';
import { VANGUARD_MODE_IDS, LINKS } from './vanguard/definitions.js';
import './vanguard.css';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */
const BASE = import.meta.env.BASE_URL || '/';
const ASSETS = {
  map: `${BASE}assets/map.glb`,
  charMan: `${BASE}assets/chars/soldier_m.glb`,
  charWoman: `${BASE}assets/chars/soldier_f.glb`,
  charMiku: `${BASE}assets/chars/miku.glb`,
  charChunli: `${BASE}assets/chars/chunli.glb`,
  charMilitary: `${BASE}assets/chars/military_man.glb`,
  charEnemy: `${BASE}assets/chars/enemy_soldier.glb`,
  zombies: [
    `${BASE}assets/chars/zombie_pirat.glb`,
  ],
  grid: `${BASE}assets/grid.json`,
  collision: `${BASE}assets/collision.glb`,
  wpPack: `${BASE}assets/weapons-pack/scene.gltf`,
  mapResoforge: `${BASE}assets/maps/resoforge/scene.gltf`,
  mapIndustrial: `${BASE}assets/maps/industrial-zone/scene.gltf`,
  mapTdm: `${BASE}assets/maps/fps-tdm-map/scene.gltf`,
};
const CHAR_KEY = 'nightfall_character_v1';
const MIKU_COOKIE = 'nightfall_miku';
const MIKU_PROMO_CODE = 'miku4';
const GAME_CHARS = ['man', 'woman', 'chunli', 'military', 'miku'];
// Secret character unlock lives in a browser cookie only (one year, path /).
function readMikuCookie() {
  try {
    return document.cookie.split(';').some((c) => c.trim() === `${MIKU_COOKIE}=1`);
  } catch { return false; }
}
function writeMikuCookie() {
  document.cookie = `${MIKU_COOKIE}=1; max-age=31536000; path=/; SameSite=Lax`;
}
function parseCharId(v) { return v === 'woman' ? 'woman' : v === 'chunli' ? 'chunli' : v === 'military' ? 'military' : v === 'miku' ? 'miku' : 'man'; }
// Miku's guns (all of them) get their own skin and sound set; other characters and guns keep the normal ones.
function isMikuGun(def) { return charChoice === 'miku' && !!def && def.type === 'gun'; }
function mikuGunSound(def) { return `${def.sound}_miku`; }
// First-person arm colours for each soldier: skin, shaded skin, sleeve, bare forearm, cuff.
const HAND_LOOKS = {
  man: { skin: '#c9a27a', skinShade: '#a07c58', sleeve: '#4f5459', forearm: '#4f5459', cuff: '#33302c' },
  woman: { skin: '#e8c6a8', skinShade: '#c49f80', sleeve: '#2a2a2c', forearm: '#e8c6a8', cuff: '#1e1e20' },
  miku: { skin: '#f3d2be', skinShade: '#cfa98f', sleeve: '#8d939a', forearm: '#f3d2be', cuff: '#35c3ba' },
  chunli: { skin: '#e8bd99', skinShade: '#bd8f6f', sleeve: '#23438c', forearm: '#e8bd99', cuff: '#17181c' },
  military: { skin: '#c18a74', skinShade: '#937062', sleeve: '#5a5844', forearm: '#5a5844', cuff: '#39362d' },
};
// The piRat / GrimZu Zombie model is 1.80 m tall; 0.862 x 1.16 gives a 1.80 m
// normal purple zombie, keeping the three monster heights close to v28.
const ZOMBIE_SCALE = 0.862;
// Three monster types for the zombie modes. Big yellow hits twice as hard and is slow;
// purple runs at normal speed and explodes on touch or death; small orange-red is fast
// with normal damage. Colours, sizes, rings and FX make them easy to tell apart.
const ZOMBIE_KINDS = {
  brute: {
    id: 'brute', label: 'Big Yellow', color: 0xffe22e, emissive: 0x7a5800, emissiveIntensity: 0.42,
    ring: 0xffe22e, tintMix: 0.62, scale: 1.62, hpMul: 1.5, dmgMul: 2.0, speedMul: 0.6, maxSpeed: 1.6, animMul: 0.8, fx: 0xffe22e,
  },
  bomber: {
    id: 'bomber', label: 'Purple', color: 0x9d4dff, emissive: 0x4a148c, emissiveIntensity: 0.5,
    ring: 0xb566ff, tintMix: 0.58, scale: 1.16, hpMul: 1.0, dmgMul: 1.0, speedMul: 1.0, maxSpeed: 2.4, animMul: 1.0, fx: 0xc06bff,
  },
  runner: {
    id: 'runner', label: 'Small', color: 0xff4426, emissive: 0x5a1600, emissiveIntensity: 0.4,
    ring: 0xff5432, tintMix: 0.62, scale: 0.72, hpMul: 0.6, dmgMul: 1.0, speedMul: 1.65, maxSpeed: 3.3, animMul: 1.35, fx: 0xff6a3a,
  },
};
const ZOMBIE_KIND_CYCLE = ['runner', 'bomber', 'brute'];
const BOMBER_BLAST_RADIUS = 4.5;
const BOMBER_TOUCH_RADIUS = 1.55;
const WALK_SPEED = 2.5;
const SPRINT_SPEED = 6.3;
const PLAYER_RADIUS = 0.30;
const GRAVITY = 15.0;
const JUMP_VELOCITY = 7.0;
const STEP_UP = 0.22;
const CAM_MIN_PITCH = -0.2;
const CAM_MAX_PITCH = 1.12;
const CAM_MIN_DIST = 2.4;
const CAM_MAX_DIST = 9.0;
const FP_MIN_PITCH = -1.3;
const FP_MAX_PITCH = 1.3;
const FP_EYE = 1.64;
const DRAW_TIME = 0.36;
const INSPECT_TIME = 1.9;
const JUMP_BUFFER = 0.14;
const COYOTE_TIME = 0.1;
const TOUCH_STICK_RADIUS = 48;
const TOUCH_STICK_DEAD = 0.12;
// Solid invisible border walls at the map edge (1 m band, very tall) and the
// active input device for device-specific hints.
const BORDER_BAND = 1.0;
const BORDER_WALL_HEIGHT = 60;
const inputMode = { current: 'kbm' };

/* ------------------------------------------------------------------ */
/* DOM                                                                 */
/* ------------------------------------------------------------------ */
const $ = (sel) => document.querySelector(sel);
const canvas = $('#scene');
const overlay = $('#overlay');
const enterBtn = $('#enterBtn');
const enterLabel = $('#enterLabel');
const loadBar = $('#loadBar');
const loadText = $('#loadText');
const hud = $('#hud');
const touchUI = $('#touchUI');
const stanceEl = $('#stance');
const speedEl = $('#speed');
const fpsEl = $('#fps');
const hintToast = $('#hintToast');
const fatalEl = $('#fatal');
const stickBase = $('#stickBase');
const stickKnob = $('#stickKnob');
const touchJump = $('#touchJump');
const touchSprint = $('#touchSprint');
const touchFireBtn = $('#touchFire');
const touchAdsBtn = $('#touchAds');
const touchMedkitBtn = $('#touchMedkit');
const emoteMenuEl = $('#emoteMenu');
const btnEmotes = $('#btnEmotes');
const btnMedkit = $('#btnMedkit');
const emoteItems = [...document.querySelectorAll('.emote-item')];
const padChip = $('#padChip');
const padChipText = $('#padChipText');
const padHintName = $('#padHintName');
const weaponPanel = $('#weaponPanel');
const weaponIconEl = $('#weaponIcon');
const ggStripEl = $('#ggStrip');
const ggStepEl = $('#ggStep');
const ggCurIconEl = $('#ggCurIcon');
const ggCurNameEl = $('#ggCurName');
const ggNextIconEl = $('#ggNextIcon');
const ggNextNameEl = $('#ggNextName');
const ggKillsEl = $('#ggKills');
const ggBarEl = $('#ggBar');
const ggWinEl = $('#ggWin');
const ggWinScoreEl = $('#ggWinScore');
const ggWinKillsEl = $('#ggWinKills');
const ggWinAgainBtn = $('#ggWinAgain');
const ggWinMenuBtn = $('#ggWinMenu');
const weaponNameEl = $('#weaponName');
const weaponModeEl = $('#weaponMode');
const ammoMagEl = $('#ammoMag');
const ammoReserveEl = $('#ammoReserve');
const ammoSlashEl = $('#ammoSlash');
const weaponStateEl = $('#weaponState');
const viewModeEl = $('#viewMode');
const hitsEl = $('#hits');
const weaponSlotButtons = [...document.querySelectorAll('.wslot')];
const btnView = $('#btnView');
const btnHolster = $('#btnHolster');
const btnReload = $('#btnReload');
const btnInspect = $('#btnInspect');
const crosshairEl = $('#crosshair');
const hitMarkerEl = $('#hitMarker');
const scopeOverlay = $('#scopeOverlay');
const scopeTag = $('#scopeTag');
const scoreValEl = $('#scoreVal');
const scoreChip = $('#scoreChip');
const scorePopEl = $('#scorePop');
const rotateGate = $('#rotateGate');
const btnMap = $('#btnMap');
const missionChip = $('#missionChip');
const missionText = $('#missionText');
const hpFill = $('#hpFill');
const hpText = $('#hpText');
const brandSub = $('#brandSub');
const damageVignette = $('#damageVignette');
const downOverlay = $('#downOverlay');
const mapCards = [...document.querySelectorAll('.map-card')];
const mapPickerEl = $('.map-picker');
const mapRandomNote = $('#mapRandomNote');
const modeCards = [...document.querySelectorAll('.mode-card')];
const modeNote = $('#modeNote');
const modeTitleEl = $('#modeTitle');
const spRecordLine = $('#spRecordLine');
const spModeMapName = $('#spModeMapName');
const spChangeMap = $('#spChangeMap');
const overlayBg = $('.overlay-bg');
const ledeEl = $('.lede');
const appEl = $('#app');
const shortHintEl = $('#shortHint');
const settingsMenu = $('#settingsMenu');
const btnSettings = $('#btnSettings');
const menuScreens = { hub: $('#menuHub'), main: $('#menuMain'), game: $('#menuGame'), chars: $('#menuChars') };
const gameTitle = $('#gameTitle');
const menuBtns = [...document.querySelectorAll('.menu-btn[data-menu]')];
const menuBackBtns = [...document.querySelectorAll('#overlay [data-back]')];
const menuLoadEl = $('#menuLoad');
const menuLoadBar = $('#menuLoadBar');
const menuLoadText = $('#menuLoadText');
const charCards = [...document.querySelectorAll('.char-card')];
const charShots = [...document.querySelectorAll('img[data-char-shot]')];
const creditsLinks = [...document.querySelectorAll('#overlay [data-open-credits]')];
let menuScreen = 'hub';
const btnSettingsClose = $('#btnSettingsClose');
const settingsTabs = [...document.querySelectorAll('.stab')];
const settingsPanes = [...document.querySelectorAll('.settings-pane')];
const kbList = $('#kbList');
const uiEditBar = $('#uiEditBar');

const params = new URLSearchParams(window.location.search);
const isTouch = window.matchMedia('(pointer: coarse)').matches || ((navigator.maxTouchPoints || 0) > 0 && window.matchMedia('(hover: none)').matches);
const isTouchDevice = isTouch || ((navigator.maxTouchPoints || 0) > 0 && !window.matchMedia('(any-pointer: fine)').matches);
const NOLOCK = params.has('nolock');
const LOWFX = params.has('lowfx');
const NOADAPT = params.has('hq');
const NORENDER = params.has('norender');

function showFatal(message) {
  fatalEl.textContent = message;
  fatalEl.classList.remove('hidden');
}

/* ------------------------------------------------------------------ */
/* Renderer / scene / camera                                           */
/* ------------------------------------------------------------------ */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  showFatal('WebGL is not available in this browser, so the 3D map cannot be shown.');
  throw err;
}
let pixelCap = isTouch ? 1.5 : 2.0;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd27c48, 0.0058);

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.08, 1400);
camera.rotation.order = 'YXZ';
scene.add(camera);

/* ------------------------------------------------------------------ */
/* Post-processing: bloom, colour grade, vignette, grain, SMAA         */
/* ------------------------------------------------------------------ */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.010 },
    uSharp: { value: 0.55 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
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
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uSharp;
    uniform vec2 uTexel;
    varying vec2 vUv;
    void main() {
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      float r2 = dot(d, d);
      vec2 ca = d * r2 * 0.0018;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - ca).b;
      vec3 nb = (
        texture2D(tDiffuse, uv + vec2(uTexel.x, 0.0)).rgb +
        texture2D(tDiffuse, uv - vec2(uTexel.x, 0.0)).rgb +
        texture2D(tDiffuse, uv + vec2(0.0, uTexel.y)).rgb +
        texture2D(tDiffuse, uv - vec2(0.0, uTexel.y)).rgb
      ) * 0.25;
      col += (col - nb) * (uSharp + 0.14);
      col = (col - 0.5) * 1.16 + 0.5;
      col = clamp(col, 0.0, 1.0);
      col = col * col * (3.0 - 2.0 * col) * 0.2 + col * 0.8;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.26);
      col += vec3(-0.016, 0.006, 0.028) * (1.0 - smoothstep(0.0, 0.42, l));
      col += vec3(0.030, 0.013, -0.018) * smoothstep(0.50, 1.0, l);
      float vig = smoothstep(0.86, 0.24, length(d) * 1.12);
      col *= mix(1.0, vig, uVignette);
      float n = fract(sin(dot(uv * vec2(1920.0, 1080.0) + uTime * 60.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

let composer = null;
let bloomPass = null;
let gradePass = null;
let gtaoPass = null;

function setupPost() {
  if (LOWFX) return;
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    if (!isTouch) {
      try {
        gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
        gtaoPass.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.35, thickness: 1.3, scale: 1.28, samples: 24, screenSpaceRadius: false });
        gtaoPass.pdRings = 3;
        gtaoPass.pdSamples = 16;
        gtaoPass.output = GTAOPass.OUTPUT.Default;
        gtaoPass.blendIntensity = 1.3;
        // GTAO renders the scene with a normal override material. Sprites and transparent
        // effects (muzzle puffs, flashes, tracers) are not solid geometry: if the AO pass
        // sees them it draws an opaque black square where the puff or flash is. Hide them
        // for the AO normal/depth pass only; the real render and bloom still show them.
        const aoHideBase = gtaoPass._overrideVisibility.bind(gtaoPass);
        gtaoPass._overrideVisibility = function () {
          aoHideBase();
          const cache = this._visibilityCache;
          this.scene.traverse((o) => {
            if (!o.visible) return;
            const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
            if (o.isSprite || mats.some((m) => m && m.transparent)) {
              o.visible = false;
              cache.push(o);
            }
          });
        };
        composer.addPass(gtaoPass);
      } catch (err) {
        console.warn('[Nightfall] ambient occlusion unavailable', err);
        gtaoPass = null;
      }
    }
    bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.30, 0.52, 0.86);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    gradePass = new ShaderPass(GradeShader);
    composer.addPass(gradePass);
    if (!isTouch) {
      const smaa = new SMAAPass(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());
      composer.addPass(smaa);
    }
  } catch (err) {
    console.warn('[Nightfall] post-processing unavailable, using direct render', err);
    composer = null;
  }
}

/* ------------------------------------------------------------------ */
/* Sky, sun, environment                                               */
/* ------------------------------------------------------------------ */
const sunDir = new THREE.Vector3(-42, 36, 34).normalize();

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const skyFragment = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uSunDir;
  uniform float uExposure;
  uniform vec3 uHorizon;
  uniform vec3 uAmber;
  uniform vec3 uRose;
  uniform vec3 uZenith;
  uniform vec3 uBelow;
  uniform vec3 uHaze;
  uniform vec3 uCloud;
  uniform vec3 uGlowA;
  uniform vec3 uGlowB;
  uniform vec3 uGlowC;
  uniform float uStars;
  uniform float uTime;
  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    vec3 col = mix(uHorizon, uAmber, smoothstep(0.0, 0.11, y));
    col = mix(col, uRose, smoothstep(0.08, 0.24, y));
    col = mix(col, uZenith, smoothstep(0.18, 0.68, y));

    // Star field for the night maps.
    if (uStars > 0.001) {
      vec2 sdir = d.xz / (abs(y) + 0.32);
      vec2 sc = sdir * 150.0;
      vec2 cell = floor(sc);
      float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
      vec2 f = fract(sc) - 0.5;
      vec2 jit = (vec2(fract(h * 17.0), fract(h * 53.0)) - 0.5) * 0.5;
      float star = step(0.986, h) * smoothstep(0.36, 0.02, length(f + jit));
      float tw = 0.7 + 0.3 * sin(uTime * 2.4 + h * 300.0);
      vec3 tint = mix(vec3(0.78, 0.86, 1.0), vec3(1.0, 0.9, 0.76), fract(h * 57.0));
      col += tint * star * tw * uStars * smoothstep(0.03, 0.2, y) * 1.7;
    }

    float haze = exp(-max(y, 0.0) * 9.0);
    col += uHaze * haze;

    // soft cloud bands near the horizon
    float cy = max(y, 0.0);
    vec2 cuv = d.xz / (cy + 0.18);
    float cl = sin(cuv.x * 1.6 + cuv.y * 0.8) * 0.5 + 0.5;
    cl *= sin(cuv.x * 3.3 - cuv.y * 2.1 + 1.7) * 0.5 + 0.5;
    cl = smoothstep(0.42, 0.95, cl) * smoothstep(0.015, 0.10, y) * (1.0 - smoothstep(0.16, 0.40, y));
    col = mix(col, uCloud, cl * 0.38);

    col = mix(col, uBelow, smoothstep(0.0, -0.18, y));

    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    col += uGlowA * pow(sd, 10.0);
    col += uGlowB * pow(sd, 90.0);
    col += uGlowC * smoothstep(0.9992, 0.99975, sd);

    gl_FragColor = vec4(col * uExposure, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SKY_PRESETS = {
  sunset: {
    horizon: [1.15, 0.598, 0.276], amber: [0.86, 0.4, 0.24], rose: [0.44, 0.28, 0.38], zenith: [0.045, 0.085, 0.22],
    below: [0.11, 0.075, 0.07], haze: [0.35, 0.15, 0.05], cloud: [0.95, 0.57, 0.38],
    glowA: [0.55, 0.286, 0.121], glowB: [1.15, 0.851, 0.506], glowC: [5.0, 4.5, 3.6], stars: 0.0,
  },
  snow: {
    horizon: [0.86, 0.9, 0.96], amber: [0.62, 0.72, 0.86], rose: [0.42, 0.54, 0.74], zenith: [0.13, 0.23, 0.44],
    below: [0.36, 0.42, 0.5], haze: [0.16, 0.2, 0.26], cloud: [0.96, 0.97, 1.0],
    glowA: [0.3, 0.3, 0.31], glowB: [0.48, 0.48, 0.49], glowC: [1.0, 0.97, 0.94], stars: 0.1,
  },
  harbor: {
    horizon: [0.36, 0.3, 0.28], amber: [0.16, 0.2, 0.32], rose: [0.08, 0.11, 0.22], zenith: [0.015, 0.025, 0.075],
    below: [0.02, 0.03, 0.05], haze: [0.14, 0.1, 0.07], cloud: [0.22, 0.26, 0.36],
    glowA: [0.1, 0.12, 0.18], glowB: [0.22, 0.28, 0.4], glowC: [0.75, 0.85, 1.1], stars: 0.95,
  },
  neon: {
    horizon: [0.52, 0.2, 0.42], amber: [0.24, 0.12, 0.34], rose: [0.12, 0.08, 0.24], zenith: [0.02, 0.015, 0.07],
    below: [0.03, 0.02, 0.05], haze: [0.22, 0.08, 0.18], cloud: [0.34, 0.2, 0.4],
    glowA: [0.13, 0.08, 0.17], glowB: [0.28, 0.22, 0.38], glowC: [0.8, 0.75, 1.1], stars: 0.78,
  },
  jungle: {
    horizon: [0.84, 0.86, 0.62], amber: [0.5, 0.62, 0.42], rose: [0.24, 0.4, 0.34], zenith: [0.06, 0.16, 0.22],
    below: [0.08, 0.12, 0.08], haze: [0.2, 0.26, 0.12], cloud: [0.9, 0.92, 0.78],
    glowA: [0.4, 0.38, 0.24], glowB: [0.72, 0.69, 0.45], glowC: [2.1, 1.85, 1.3], stars: 0.0,
  },
  dawn: {
    horizon: [1.0, 0.62, 0.42], amber: [0.72, 0.42, 0.42], rose: [0.46, 0.34, 0.5], zenith: [0.08, 0.12, 0.3],
    below: [0.14, 0.1, 0.1], haze: [0.28, 0.16, 0.1], cloud: [0.98, 0.66, 0.52],
    glowA: [0.5, 0.3, 0.15], glowB: [0.95, 0.68, 0.45], glowC: [3.2, 2.6, 2.0], stars: 0.25,
  },
  day: {
    horizon: [0.62, 0.74, 0.9], amber: [0.4, 0.56, 0.82], rose: [0.3, 0.44, 0.7], zenith: [0.08, 0.2, 0.46],
    below: [0.22, 0.28, 0.34], haze: [0.16, 0.22, 0.3], cloud: [0.98, 0.99, 1.0],
    glowA: [0.3, 0.34, 0.4], glowB: [0.55, 0.6, 0.68], glowC: [1.4, 1.35, 1.25], stars: 0.0,
  },
  night: {
    horizon: [0.07, 0.1, 0.18], amber: [0.03, 0.05, 0.11], rose: [0.02, 0.03, 0.08], zenith: [0.005, 0.008, 0.028],
    below: [0.008, 0.01, 0.018], haze: [0.03, 0.04, 0.07], cloud: [0.1, 0.12, 0.2],
    glowA: [0.04, 0.05, 0.09], glowB: [0.1, 0.13, 0.22], glowC: [0.55, 0.65, 0.95], stars: 1.0,
  },
};
const skyUniforms = {
  uSunDir: { value: sunDir.clone() },
  uExposure: { value: 1.0 },
  uHorizon: { value: new THREE.Color() },
  uAmber: { value: new THREE.Color() },
  uRose: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uBelow: { value: new THREE.Color() },
  uHaze: { value: new THREE.Color() },
  uCloud: { value: new THREE.Color() },
  uGlowA: { value: new THREE.Color() },
  uGlowB: { value: new THREE.Color() },
  uGlowC: { value: new THREE.Color() },
  uStars: { value: 0 },
  uTime: { value: 0 },
};
const skyMaterial = new THREE.ShaderMaterial({
  uniforms: skyUniforms,
  vertexShader: skyVertex,
  fragmentShader: skyFragment,
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
});
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), skyMaterial);
skyMesh.frustumCulled = false;
skyMesh.renderOrder = -100;
scene.add(skyMesh);

// Environment map built from the same sky so glass, metal and paint reflect the current map.
const envScene = new THREE.Scene();
const envSky = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), skyMaterial.clone());
envSky.material.uniforms = skyUniforms;
envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;
let currentSkyPreset = '';
const SKY_UNIFORM_KEYS = [
  ['uHorizon', 'horizon'], ['uAmber', 'amber'], ['uRose', 'rose'], ['uZenith', 'zenith'], ['uBelow', 'below'],
  ['uHaze', 'haze'], ['uCloud', 'cloud'], ['uGlowA', 'glowA'], ['uGlowB', 'glowB'], ['uGlowC', 'glowC'],
];
function rebuildEnvironment() {
  const rt = pmrem.fromScene(envScene, 0.04);
  if (envRT) envRT.dispose();
  envRT = rt;
  scene.environment = rt.texture;
  scene.environmentIntensity = 1.0;
}
function applySkyPreset(name) {
  const key = SKY_PRESETS[name] ? name : 'sunset';
  if (currentSkyPreset === key) return;
  currentSkyPreset = key;
  const p = SKY_PRESETS[key];
  for (const [u, k] of SKY_UNIFORM_KEYS) skyUniforms[u].value.fromArray(p[k]);
  skyUniforms.uStars.value = p.stars || 0;
  rebuildEnvironment();
}

const hemi = new THREE.HemisphereLight(0x9fb7ff, 0x5a3d2a, 0.62);
scene.add(hemi);

const fill = new THREE.DirectionalLight(0x7f9cff, 0.6);
fill.position.set(30, 22, -24);
scene.add(fill);

const sun = new THREE.DirectionalLight(0xffb066, 3.45);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 2048 : 4096, isTouch ? 2048 : 4096);
sun.shadow.camera.left = -26;
sun.shadow.camera.right = 26;
sun.shadow.camera.top = 26;
sun.shadow.camera.bottom = -26;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 150;
sun.shadow.bias = -0.00028;
sun.shadow.normalBias = 0.024;
scene.add(sun);
scene.add(sun.target);

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */
let started = false;
let grid = null;
let blocked = null;
let ground = null;
let topH = null;
let mapRoot = null;
let collisionRoot = null;
const collisionMeshes = [];
let currentMapId = 'compound';
let selectedMapId = 'compound';
let map1Assets = null;
let map1CollisionMeshes = [];
let map2Assets = null;
const extraMapAssets = new Map();
// Character models: male soldier, female soldier, Chun-Li, secret Miku (fan character), the Forest soldier bots and three zombie variants.
const charGltfs = { man: null, woman: null, chunli: null, military: null, miku: null, enemy: null, zombies: [] };
let mikuUnlocked = readMikuCookie();
let charChoice = 'man';
let zombieKindSerial = 0;
let gunLocalMatrix = null;
const gunLocalCache = new Map();
try {
  const storedChar = localStorage.getItem(CHAR_KEY);
  if (storedChar === 'man' || storedChar === 'woman' || storedChar === 'chunli' || storedChar === 'military') charChoice = storedChar;
  else if (storedChar === 'miku' && mikuUnlocked) charChoice = 'miku';
} catch { /* storage is optional */ }
let rangeRoot = null;
let rangeBoard = null;
let rangeScore = 0;
let rangeHits = 0;
let rangeShots = 0;
let rangeBooth = { x: 17.5, z: 15.6 };
const enemies = [];
let enemyRoot = null;
const mapLights = [];
let damageFlash = 0;
let playerRoot = null;
let playerModel = null;
let slungRifle = null;
let gunHolder = null;
let backHolder = null;
let lastThirdInHand = null;
let thirdOwner = -1;
const MEDKIT_MAX = 2;
const MEDKIT_HEAL = 55;
const MEDKIT_TIME = 2.8;
const MEDKIT_COOLDOWN = 1.2;
let medkitUses = MEDKIT_MAX;
let medkitUsed = 0; // medkits used since the last respawn (supply drop rule)
let medkitT = 0;
let medkitCd = 0;
let medkitHealLeft = 0;
let medkitHealed = 0;
let medkitFx = null;
let medkitPhase = '';
let medkitFpRoot = null;
let medkitTpRoot = null;
let medkitSfx = { open: false, pill: false, gulp: false, gulp2: false, close: false };

/* Score, supply drops and the third-person arm IK rig */
let score = 0;
let scorePopT = 0;
let scoreShown = -1;
const gg = { idx: 0, kills: 0, won: false, total: GG_DEFS.length };
let ggWinOpen = false;
const supply = { model: null, root: null, active: false, phase: 'idle', x: 0, z: 0, groundY: 0, y: 0, t: 0, landT: 0, openT: 0, removeT: 0, landed: false, opened: false };
const rig = { ready: false, bones: {}, errorR: 0, errorL: 0, targetR: new THREE.Vector3(), targetL: new THREE.Vector3(), activeR: false, activeL: false };
let mixer = null;
let currentAction = null;
let currentClipName = '';
let actions = {};
let emote = null;
let emoteMenuOpen = false;
let jumpBuffer = 0;
let coyoteT = 0;
let sprintTouch = false;
let elapsed = 0;
let hits = 0;
let hitMarkerT = 0;

let viewRoot = null;
let viewLight = null;
let muzzleLight = null;
let contactShadow = null;
let dustPoints = null;
let dustData = null;
let rainLines = null;
let ambientMode = 'dust';
let activeFlash = null;
let flashT = 0;
let dbgOrbit = 0;
let dbgAdsHold = null;
const viewModels = [];
const thirdModels = [];
const targets = [];

const player = {
  pos: new THREE.Vector3(0, 0, 0),
  vel: new THREE.Vector3(),
  yaw: Math.PI,
  vy: 0,
  grounded: true,
  hp: 100,
  maxHp: 100,
  lastDamage: -10,
  downT: 0,
};
const spawn = { x: 0, y: 0, z: 0 };
let spawnYaw = 0;

const cam = {
  yaw: 0,
  pitch: 0.2,
  dist: 4.9,
  arm: CAM_MAX_DIST,
  target: new THREE.Vector3(0, 1.35, 0),
  fov: 58,
};

const view = { first: false, fpPitch: 0, bob: 0, shake: 0 };
let dbgWallK = 1;
let dbgInspectK = 0;
let dbgLastShot = null;
let dbgPreShotAim = null;
const lookDelta = { x: 0, y: 0 };

const ammo = ALL_WEAPON_DEFS.map((d) => ({ mag: d.magSize || 0, reserve: d.reserve || 0 }));
const weapon = {
  index: 0,
  drawn: false,
  cooldown: 0,
  reloading: 0,
  drawT: 0,
  ads: 0,
  kick: 0,
  bloom: 0,
  swing: 0,
  swingDur: 0.4,
  sprintK: 0,
  sprinting: false,
  lastShot: -10,
  tpAim: 0,
  autoReloadAt: 0,
  recoilBackP: 0,
  recoilBackY: 0,
  burst: 0,
  cycle: 0,
  cycleDur: 0,
  shotsFired: 0,
  holdK: 0,
  inspectT: 0,
  get def() { return ALL_WEAPON_DEFS[this.index]; },
};

let mouseFire = false;
let mouseAds = false;
let touchFire = false;
let adsTouch = false;

const keys = Object.create(null);
const touchJoy = { active: false, id: null, ox: 0, oy: 0, nx: 0, ny: 0 };
const touchLook = { active: false, id: null, x: 0, y: 0 };
const touchFireAim = { active: false, id: null, x: 0, y: 0 };
let drag = null;
let dragRight = null;

/* Gamepad (standard mapping: Xbox, DualShock / DualSense, most Bluetooth pads) */
const PAD_DEADZONE = 0.18;
const PAD_LOOK_YAW = 2.9;
const PAD_LOOK_PITCH = 2.0;
const PAD_CHIP_OFF = 'Controller ready: pair it by Bluetooth, then press a button. L stick move · R stick look · RT fire · LT aim · A jump · L3 sprint.';

const pad = {
  active: false,
  index: -1,
  id: '',
  name: '',
  down: [],
  just: [],
  axes: [0, 0, 0, 0],
  sprintLatch: false,
};

/* ------------------------------------------------------------------ */
/* Grid helpers                                                        */
/* ------------------------------------------------------------------ */
function cellIndex(bx, by) {
  const ix = Math.floor((bx - grid.x0) / grid.cell);
  const iy = Math.floor((by - grid.y0) / grid.cell);
  if (ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny) return -1;
  return iy * grid.nx + ix;
}

function isFreeAt(x, z, r, y = 0) {
  if (!grid) return false;
  const by = -z;
  const d = r * 0.7071;
  const limit = y + STEP_UP;
  const pts = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]];
  for (let i = 0; i < pts.length; i++) {
    const idx = cellIndex(x + pts[i][0], by + pts[i][1]);
    if (idx < 0 || topH[idx] > limit) return false;
  }
  return true;
}

function isFree(x, z) {
  return isFreeAt(x, z, PLAYER_RADIUS, player.pos.y);
}

// Solid invisible walls around every map edge: a 1 m ring of cells made far
// taller than any jump so nobody can jump over a fence or leave the map.
function applyBorderWalls() {
  if (!grid) return;
  const band = Math.max(1, Math.ceil(BORDER_BAND / grid.cell));
  for (let iy = 0; iy < grid.ny; iy++) {
    const edgeY = iy < band || iy >= grid.ny - band;
    for (let ix = 0; ix < grid.nx; ix++) {
      if (!edgeY && ix >= band && ix < grid.nx - band) continue;
      const idx = iy * grid.nx + ix;
      if (topH[idx] < BORDER_WALL_HEIGHT) topH[idx] = BORDER_WALL_HEIGHT;
      blocked[idx] = 1;
    }
  }
}

// Inner safe area for the player centre, inside the border ring.
function getMapClamp() {
  if (!grid) return null;
  const band = Math.max(1, Math.ceil(BORDER_BAND / grid.cell)) * grid.cell;
  return {
    minX: grid.x0 + band + PLAYER_RADIUS,
    maxX: grid.x0 + grid.nx * grid.cell - band - PLAYER_RADIUS,
    minZ: -(grid.y0 + grid.ny * grid.cell) + band + PLAYER_RADIUS,
    maxZ: -grid.y0 - band - PLAYER_RADIUS,
  };
}

function clampPlayerToMap() {
  const c = getMapClamp();
  if (!c) return false;
  let hit = false;
  if (player.pos.x < c.minX) { player.pos.x = c.minX; if (player.vel.x < 0) player.vel.x = 0; hit = true; }
  else if (player.pos.x > c.maxX) { player.pos.x = c.maxX; if (player.vel.x > 0) player.vel.x = 0; hit = true; }
  if (player.pos.z < c.minZ) { player.pos.z = c.minZ; if (player.vel.z < 0) player.vel.z = 0; hit = true; }
  else if (player.pos.z > c.maxZ) { player.pos.z = c.maxZ; if (player.vel.z > 0) player.vel.z = 0; hit = true; }
  return hit;
}

function topAt(x, z) {
  if (!grid) return 0;
  const idx = cellIndex(x, -z);
  return idx < 0 ? 0 : topH[idx];
}

// Highest surface under the player's footprint that is at or below y + STEP_UP.
// Ground terrain is the base; low cover (curbs, sandbags, stone barricades) can
// be stepped onto or landed on when the player is high enough.
function supportHeight(x, z, y) {
  let h = groundHeight(x, z);
  if (!grid) return h;
  const by = -z;
  const r = PLAYER_RADIUS;
  const d = r * 0.7071;
  const limit = y + STEP_UP;
  const pts = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]];
  for (let i = 0; i < pts.length; i++) {
    const idx = cellIndex(x + pts[i][0], by + pts[i][1]);
    if (idx < 0) continue;
    const t = topH[idx];
    if (t > h && t <= limit) h = t;
  }
  return h;
}

function groundHeight(x, z) {
  if (!grid) return 0;
  const bx = x;
  const by = -z;
  const fx = (bx - grid.x0) / grid.cell - 0.5;
  const fy = (by - grid.y0) / grid.cell - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const h = (x1, y1) => {
    const cx = Math.min(grid.nx - 1, Math.max(0, x1));
    const cy = Math.min(grid.ny - 1, Math.max(0, y1));
    return ground[cy * grid.nx + cx] * 0.01;
  };
  const a = h(ix, iy) * (1 - tx) + h(ix + 1, iy) * tx;
  const b = h(ix, iy + 1) * (1 - tx) + h(ix + 1, iy + 1) * tx;
  return a * (1 - ty) + b * ty;
}

// 2D DDA through the occupancy grid. Used as a fallback and for tests.
function raycastGrid(ox, oy, oz, dx, dy, dz, maxDist) {
  if (!grid) return { hit: false, dist: maxDist };
  let t = 0;
  const bx = ox;
  const by = -oz;
  const vx = dx;
  const vy = -dz;
  let ix = Math.floor((bx - grid.x0) / grid.cell);
  let iy = Math.floor((by - grid.y0) / grid.cell);
  const stepX = vx > 0 ? 1 : -1;
  const stepY = vy > 0 ? 1 : -1;
  const tDeltaX = vx !== 0 ? Math.abs(grid.cell / vx) : Infinity;
  const tDeltaY = vy !== 0 ? Math.abs(grid.cell / vy) : Infinity;
  let tMaxX = vx !== 0 ? (((vx > 0 ? grid.x0 + (ix + 1) * grid.cell : grid.x0 + ix * grid.cell) - bx) / vx) : Infinity;
  let tMaxY = vy !== 0 ? (((vy > 0 ? grid.y0 + (iy + 1) * grid.cell : grid.y0 + iy * grid.cell) - by) / vy) : Infinity;
  let nx = 0, ny = 0, nz = 0;
  let guard = 0;
  while (t < maxDist && guard++ < 3000) {
    if (tMaxX < tMaxY) {
      t = tMaxX;
      tMaxX += tDeltaX;
      ix += stepX;
      nx = -stepX; ny = 0; nz = 0;
    } else {
      t = tMaxY;
      tMaxY += tDeltaY;
      iy += stepY;
      nx = 0; ny = 0; nz = stepY;
    }
    if (t > maxDist) break;
    const px = ox + dx * t;
    const py = oy + dy * t;
    const pz = oz + dz * t;
    const gh = groundHeight(px, pz);
    if (py <= gh) return { hit: true, x: px, y: gh, z: pz, nx: 0, ny: 1, nz: 0, dist: t };
    if (ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny) {
      return { hit: true, x: px, y: py, z: pz, nx, ny, nz, dist: t };
    }
    if (blocked[iy * grid.nx + ix]) {
      return { hit: true, x: px, y: py, z: pz, nx, ny, nz, dist: t };
    }
  }
  return { hit: false, dist: maxDist };
}

function setupGrid(data) {
  grid = data;
  ground = data.ground;
  blocked = new Uint8Array(data.blocked.length);
  for (let i = 0; i < data.blocked.length; i++) blocked[i] = data.blocked.charCodeAt(i) === 49 ? 1 : 0;
  topH = new Float32Array(data.blocked.length);
  if (data.top && data.top.length === topH.length) {
    for (let i = 0; i < data.top.length; i++) topH[i] = data.top[i] * 0.01;
  } else {
    for (let i = 0; i < topH.length; i++) topH[i] = blocked[i] ? 3.0 : 0;
  }
  applyBorderWalls();
  spawn.x = data.spawn[0];
  spawn.y = data.spawn[1];
  spawn.z = -data.spawn[2];
  spawnYaw = data.spawnYaw || 0;
  resetPlayer();
}

function resetPlayer() {
  player.pos.set(spawn.x, spawn.y, spawn.z);
  clampPlayerToMap();
  player.vel.set(0, 0, 0);
  player.vy = 0;
  player.grounded = true;
  player.yaw = spawnYaw + Math.PI;
  player.hp = player.maxHp;
  player.lastDamage = -10;
  player.downT = 0;
  damageFlash = 0;
  view.shake = 0;
  document.body.classList.remove('down');
  emote = null;
  medkitUses = MEDKIT_MAX;
  medkitUsed = 0;
  medkitT = 0;
  medkitCd = 0;
  medkitHealLeft = 0;
  medkitHealed = 0;
  medkitPhase = '';
  if (medkitFx) medkitFx.visible = false;
  hideMedkitModels();
  updateMedkitButton();
  jumpBuffer = 0;
  coyoteT = 0;
  closeEmoteMenu(false);
  pad.sprintLatch = false;
  cam.yaw = spawnYaw;
  cam.pitch = 0.2;
  cam.dist = 4.9;
  cam.arm = CAM_MAX_DIST;
  cam.target.set(player.pos.x, player.pos.y + 1.42, player.pos.z);
  view.fpPitch = 0;
  weapon.reloading = 0;
  weapon.tpAim = 0;
  weapon.ads = 0;
  weapon.cooldown = 0;
  weapon.kick = 0;
  weapon.swing = 0;
  weapon.autoReloadAt = 0;
  weapon.recoilBackP = 0;
  weapon.recoilBackY = 0;
  weapon.burst = 0;
  weapon.cycle = 0;
  if (playerRoot) {
    playerRoot.position.copy(player.pos);
    playerRoot.rotation.y = player.yaw;
  }
  if (started && mixer) playAction('Idle', { fade: 0.15 });
  updateEmoteButtons();
  updateWeaponModels();
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */
const progress = { map: 0, chars: 0, grid: 0, collision: 0, guns: 0, wp: 0, imported: 0 };
let assetsReady = false;

function updateProgress() {
  const total = progress.map * 0.40 + progress.chars * 0.27 + progress.grid * 0.04 + progress.collision * 0.07 + progress.guns * 0.10 + progress.wp * 0.06 + progress.imported * 0.06;
  const pct = Math.round(Math.min(1, total) * 100);
  loadBar.style.width = `${pct}%`;
  if (menuLoadBar) menuLoadBar.style.width = `${pct}%`;
  if (!assetsReady) {
    enterLabel.textContent = `Loading… ${pct}%`;
    if (menuLoadText) menuLoadText.textContent = `Loading… ${pct}%`;
    if (pct < 28) loadText.textContent = 'Building the compound…';
    else if (pct < 55) loadText.textContent = 'Unpacking the Quaternius character models…';
    else if (pct < 74) loadText.textContent = 'Placing props, lights and palm trees…';
    else if (pct < 80) loadText.textContent = 'Unpacking the Quaternius gun pack…';
    else if (pct < 94) loadText.textContent = 'Loading the 00amza weapon pack and Sketchfab maps…';
    else loadText.textContent = 'Waking up the soldiers…';
  }
}

function loadAll() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const loadGltf = (url, key) => new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        progress[key] = 1;
        updateProgress();
        resolve(gltf);
      },
      (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          progress[key] = Math.max(progress[key], Math.min(0.97, ev.loaded / ev.total));
          updateProgress();
        }
      },
      reject
    );
  });

  const gridPromise = fetch(ASSETS.grid).then((r) => {
    if (!r.ok) throw new Error(`grid.json: HTTP ${r.status}`);
    return r.json();
  });

  const gunsPromise = loadGunPack((k) => {
    progress.guns = k;
    updateProgress();
  });

  const charLoad = (url, share) => new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        progress.chars = Math.min(1, progress.chars + share);
        updateProgress();
        resolve(gltf);
      },
      undefined,
      reject
    );
  });

  Promise.all([
    loadGltf(ASSETS.map, 'map'),
    charLoad(ASSETS.charMan, 0.16),
    charLoad(ASSETS.charWoman, 0.16),
    charLoad(ASSETS.charMiku, 0.13),
    charLoad(ASSETS.charChunli, 0.16),
    charLoad(ASSETS.charMilitary, 0.18),
    charLoad(ASSETS.charEnemy, 0.16),
    ...ASSETS.zombies.map((u) => charLoad(u, 0.05 / ASSETS.zombies.length)),
    loadGltf(ASSETS.collision, 'collision'),
    gridPromise,
    gunsPromise,
    loadGltf(ASSETS.wpPack, 'wp'),
    loadGltf(ASSETS.mapResoforge, 'imported'),
    loadGltf(ASSETS.mapIndustrial, 'imported'),
    loadGltf(ASSETS.mapTdm, 'imported'),
  ])
    .then(([mapGltf, manGltf, womanGltf, mikuGltf, chunliGltf, militaryGltf, enemyGltf, ...rest]) => {
      const zombieGltfs = rest.slice(0, ASSETS.zombies.length);
      // gunsPromise resolves undefined, so keep its slot before the weapon pack and map glTFs.
      const [collisionGltf, gridData, , wpGltf, resoGltf, indGltf, tdmGltf] = rest.slice(ASSETS.zombies.length);
      progress.grid = 1;
      progress.guns = 1;
      progress.chars = 1;
      manGltf.variant = 'soldier_m';
      womanGltf.variant = 'soldier_f';
      mikuGltf.variant = 'miku';
      chunliGltf.variant = 'chunli';
      militaryGltf.variant = 'military_man';
      enemyGltf.variant = 'enemy_soldier';
      const zNames = ['zombie_pirat'];
      zombieGltfs.forEach((g, i) => { g.variant = zNames[i] || `zombie_${i}`; });
      charGltfs.man = manGltf;
      charGltfs.woman = womanGltf;
      charGltfs.miku = mikuGltf;
      charGltfs.chunli = chunliGltf;
      charGltfs.military = militaryGltf;
      charGltfs.enemy = enemyGltf;
      charGltfs.zombies = zombieGltfs;
      map1Assets = { mapGltf, collisionGltf, gridData };
      setupMap(mapGltf);
      setupCollision(collisionGltf);
      map1CollisionMeshes = collisionMeshes.slice();
      setupPlayer();
      progress.wp = 1;
      progress.imported = 1;
      setupWeaponPackGltf(wpGltf);
      setupImportedTemplate('resoforge', resoGltf.scene);
      setupImportedTemplate('industrial', indGltf.scene);
      setupImportedTemplate('tdm', tdmGltf.scene);
      setupWeapons();
      const q = params.get('map');
      const initial = isMapId(q) ? q : 'compound';
      selectedMapId = initial;
      loadMap(initial);
      assetsReady = true;
      if (menuLoadEl) menuLoadEl.classList.add('done');
      updateProgress();
      updateWeaponModels();

      renderer.compile(scene, camera);
      renderFrame(0.016);
      renderCharPreviews();

      enterBtn.disabled = false;
      updateEnterLabel();
      loadText.textContent = 'Ready. Choose Singleplayer or Multiplayer.';
      window.__nightfall.ready = true;
    })
    .catch((err) => {
      console.error(err);
      loadText.textContent = 'Could not load the map. See the error below.';
      showFatal(`Failed to load assets: ${err?.message || err}. Make sure the files in public/assets exist and reload the page.`);
    });
}

function setupMap(gltf) {
  mapRoot = gltf.scene;
  mapRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const isSkyline = /skyline/i.test(obj.name);
    obj.castShadow = !isSkyline;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      m.envMapIntensity = 1.05;
      if (m.map) { m.map.anisotropy = 8; m.map.needsUpdate = true; }
      if (m.normalMap) m.normalMap.anisotropy = 8;
      applyNamedPbr(m, m.name, { normalScale: 0.9 });
      if (m.vertexColors) m.needsUpdate = true;
    }
  });
  scene.add(mapRoot);
}

function setupCollision(gltf) {
  collisionRoot = gltf.scene;
  collisionRoot.updateMatrixWorld(true);
  collisionRoot.traverse((obj) => {
    if (obj.isMesh) {
      obj.frustumCulled = false;
      collisionMeshes.push(obj);
    }
  });
}

function findRigBones(model) {
  const find = (re) => {
    let found = null;
    model.traverse((o) => { if (o.isBone && !found && re.test(o.name)) found = o; });
    return found;
  };
  // Bone names: Quaternius rig (WristR, UpperArmR, ...; GLTFLoader drops the dots) and Mixamo names.
  return {
    hips: find(/^(mixamorig:)?Hips$/), spine: find(/^(mixamorig:)?Spine$/), spine1: find(/^(mixamorig:)?Spine1$/), spine2: find(/^(mixamorig:)?Spine2$/),
    neck: find(/^(mixamorig:)?Neck$/), head: find(/^(mixamorig:)?Head$/),
    rArm: find(/^(mixamorig:)?RightArm$|^UpperArm\.?R$/), rFore: find(/^(mixamorig:)?RightForeArm$|^LowerArm\.?R$/), rHand: find(/^(mixamorig:)?RightHand$|^Wrist\.?R$/),
    lArm: find(/^(mixamorig:)?LeftArm$|^UpperArm\.?L$/), lFore: find(/^(mixamorig:)?LeftForeArm$|^LowerArm\.?L$/), lHand: find(/^(mixamorig:)?LeftHand$|^Wrist\.?L$/),
  };
}

// Solve the weapon holder offset in the Idle pose so the barrel points forward (+Z)
// from the right hand. Works for any soldier model with the same hand bone.
function computeGunLocalMatrix(rootObj, model, handBone, animations, idleAction) {
  if (!handBone) return null;
  let tempMixer = null;
  if (!idleAction) {
    const idle = animations.find((c) => c.name === 'Idle');
    if (idle) {
      tempMixer = new THREE.AnimationMixer(model);
      tempMixer.clipAction(idle).play();
      tempMixer.update(0.0001);
    }
  }
  rootObj.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(rootObj.matrixWorld).invert();
  const handLocal = new THREE.Matrix4().multiplyMatrices(rootInv, handBone.matrixWorld);
  const handPos = new THREE.Vector3().setFromMatrixPosition(handLocal);
  const desiredPos = handPos.clone().add(new THREE.Vector3(0.0, 0.02, 0.12));
  const desired = new THREE.Matrix4().compose(
    desiredPos,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)),
    new THREE.Vector3(1, 1, 1)
  );
  const local = handLocal.clone().invert().multiply(desired);
  if (tempMixer) tempMixer.stopAllAction();
  return local;
}

function setupPlayer() {
  playerRoot = new THREE.Group();
  playerRoot.position.copy(player.pos);
  playerRoot.rotation.y = player.yaw;
  scene.add(playerRoot);

  // Player's third-person gun holder. It is driven every frame in playerRoot space
  // so the gun aims where the camera looks; the arms reach it with IK.
  gunHolder = new THREE.Group();
  gunHolder.name = 'PlayerGunHolder';
  gunHolder.visible = false;
  playerRoot.add(gunHolder);

  // Back holder: the drawn gun rests across the back until the operator shoots or aims.
  backHolder = new THREE.Group();
  backHolder.name = 'PlayerBackHolder';
  backHolder.matrixAutoUpdate = false;
  const gz = new THREE.Vector3(0.38, 0.92, 0).normalize();
  const gy = new THREE.Vector3(0, 0, -1);
  const gx = new THREE.Vector3().crossVectors(gy, gz).normalize();
  backHolder.matrix.makeBasis(gx, gy, gz);
  backHolder.matrix.setPosition(0.17, 1.3, -0.23);
  backHolder.visible = false;
  playerRoot.add(backHolder);

  contactShadow = makeContactShadow();
  applyPlayerModel(charChoice);
  updateCharUi();
}

// Swap every player gun model (viewmodel and third-person, in hand or on the back) between the normal look and Miku's skin.
function updateMikuGunSkin() {
  const on = charChoice === 'miku';
  for (let i = 0; i < ALL_WEAPON_DEFS.length; i++) {
    const def = ALL_WEAPON_DEFS[i];
    if (!def || def.type !== 'gun') continue;
    if (viewModels[i]) setMikuGunSkin(viewModels[i], on);
    if (thirdModels[i]) setMikuGunSkin(thirdModels[i], on);
  }
}

// Show the chosen character (man, woman or unlocked Miku) as the third-person player body.
function applyPlayerModel(gender) {
  if (!playerRoot) return;
  const g = gender === 'woman' ? 'woman' : gender === 'chunli' && charGltfs.chunli ? 'chunli' : gender === 'military' && charGltfs.military ? 'military' : gender === 'miku' && mikuUnlocked && charGltfs.miku ? 'miku' : 'man';
  const gltf = charGltfs[g] || charGltfs.man;
  if (!gltf) return;
  if (emote) { emote = null; updateEmoteButtons(); }
  if (mixer) {
    mixer.stopAllAction();
    if (playerModel) mixer.uncacheRoot(playerModel);
  }
  if (playerModel && playerModel.parent) playerModel.parent.remove(playerModel);
  slungRifle = null;
  playerModel = skeletonClone(gltf.scene);
  playerModel.name = `Player_${g}`;
  playerModel.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        m.envMapIntensity = 1.0;
        applyNamedPbr(m, m.name, { normalScale: 0.7 });
      }
    }
  });
  playerRoot.add(playerModel);
  setHandLook(HAND_LOOKS[g] || HAND_LOOKS.man);
  updateMikuGunSkin();
  rig.bones = findRigBones(playerModel);
  rig.ready = !!(rig.bones.rArm && rig.bones.rFore && rig.bones.rHand && rig.bones.lArm && rig.bones.lFore && rig.bones.lHand);

  mixer = new THREE.AnimationMixer(playerModel);
  actions = {};
  for (const clip of gltf.animations) {
    actions[clip.name] = mixer.clipAction(clip);
  }
  mixer.addEventListener('finished', (e) => {
    if (emote && actions[emote.name] === e.action) {
      emote = null;
      updateEmoteButtons();
    }
  });
  currentAction = actions.Idle || null;
  currentClipName = currentAction ? 'Idle' : '';
  if (currentAction) currentAction.play();

  // Attach offset for guns held in the hands (player IK target and enemy bots).
  gunLocalMatrix = computeGunLocalMatrix(playerRoot, playerModel, rig.bones.rHand, gltf.animations, null);
  window.__nightfall.clips = Object.keys(actions);
  window.__nightfall.character = g;
  console.info(`[Nightfall] soldier model: ${gltf.variant || g} (${Object.keys(actions).length} clips)`);
}

// Pick the man, the woman soldier or unlocked Miku and remember the choice.
function setCharacter(gender, save = true) {
  let g = parseCharId(gender);
  if (g === 'miku' && (!mikuUnlocked || !charGltfs.miku)) g = charChoice === 'miku' ? 'man' : charChoice;
  charChoice = g;
  if (save) { try { localStorage.setItem(CHAR_KEY, g); } catch { /* storage is optional */ } }
  if (charGltfs.man && charGltfs.woman && (g !== 'miku' || charGltfs.miku) && (g !== 'chunli' || charGltfs.chunli) && (g !== 'military' || charGltfs.military)) applyPlayerModel(g);
  updateCharUi();
  window.__nightfall.character = g;
  return g;
}

// Render small pictures of the characters for the Characters screen. Runs once at load.
function renderCharPreviews() {
  if (!charGltfs.man || !charGltfs.woman || !renderer) return;
  const W = 300, H = 380;
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true });
  const pScene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xfff0dc, 0x2a1c14, 1.1);
  const key = new THREE.DirectionalLight(0xfff2e2, 2.5);
  key.position.set(1.4, 2.2, 2.6);
  const fill = new THREE.DirectionalLight(0xffb070, 1.0);
  fill.position.set(-2.2, 1.0, 1.8);
  const rim = new THREE.DirectionalLight(0xff8a4a, 1.8);
  rim.position.set(-0.8, 1.8, -2.4);
  pScene.add(hemi, key, fill, rim);
  const cam = new THREE.PerspectiveCamera(24, W / H, 0.1, 30);
  cam.position.set(0.9, 1.2, 4.9);
  cam.lookAt(0, 1.0, 0);
  const prevTarget = renderer.getRenderTarget();
  const prevExposure = renderer.toneMappingExposure;
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  renderer.toneMappingExposure = 1.02;
  renderer.setClearColor(0x000000, 0);
  const canvas2d = document.createElement('canvas');
  canvas2d.width = W; canvas2d.height = H;
  const ctx = canvas2d.getContext('2d');
  const img = ctx.createImageData(W, H);
  const lin2srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const previewChars = ['man', 'woman'];
  if (charGltfs.chunli) previewChars.push('chunli');
  if (charGltfs.military) previewChars.push('military');
  if (charGltfs.miku) previewChars.push('miku');
  for (const g of previewChars) {
    const gltf = charGltfs[g];
    if (!gltf) continue;
    const model = skeletonClone(gltf.scene);
    model.rotation.y = 0.32;
    const idle = gltf.animations.find((c) => c.name === 'Idle');
    let pm = null;
    if (idle) {
      pm = new THREE.AnimationMixer(model);
      pm.clipAction(idle).play();
      pm.update(0.4);
    }
    pScene.add(model);
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(pScene, cam);
    const buf = new Uint8Array(W * H * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * W * 4;
      const dst = y * W * 4;
      for (let x = 0; x < W * 4; x += 4) {
        const a = buf[src + x + 3];
        if (a === 0) { img.data[dst + x + 3] = 0; continue; }
        img.data[dst + x] = Math.round(lin2srgb(buf[src + x] / 255) * 255);
        img.data[dst + x + 1] = Math.round(lin2srgb(buf[src + x + 1] / 255) * 255);
        img.data[dst + x + 2] = Math.round(lin2srgb(buf[src + x + 2] / 255) * 255);
        img.data[dst + x + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    const url = canvas2d.toDataURL('image/webp', 0.9);
    for (const el of charShots) if (el.dataset.charShot === g) el.src = url;
    pScene.remove(model);
    if (pm) pm.stopAllAction();
  }
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.toneMappingExposure = prevExposure;
  rt.dispose();
}

function makeContactShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.6)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

/* ------------------------------------------------------------------ */
/* Weapons: models, viewmodel, firing                                  */
/* ------------------------------------------------------------------ */
let flashTex = null;
let flashMat = null;

function makeFlashTexture() {
  if (flashTex) return flashTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,235,1)');
  grd.addColorStop(0.18, 'rgba(255,225,150,0.95)');
  grd.addColorStop(0.45, 'rgba(255,140,50,0.55)');
  grd.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(255,220,160,0.85)';
  g.lineWidth = 5;
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const r = i % 2 ? 52 : 60;
    g.beginPath();
    g.moveTo(64, 64);
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    g.stroke();
  }
  flashTex = new THREE.CanvasTexture(c);
  flashTex.colorSpace = THREE.SRGBColorSpace;
  flashMat = new THREE.MeshBasicMaterial({
    map: flashTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  return flashTex;
}

function makeFlashMesh(def) {
  makeFlashTexture();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.30), flashMat);
  m.visible = false;
  m.renderOrder = 20;
  m.userData.baseScale = def.muzzleScale || 1;
  const cross = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), flashMat);
  cross.rotation.y = Math.PI / 2;
  cross.scale.setScalar(0.85);
  m.add(cross);
  return m;
}

function setupWeapons() {
  viewRoot = new THREE.Group();
  viewRoot.visible = false;
  camera.add(viewRoot);

  viewLight = new THREE.PointLight(0xffe4c8, 1.4, 3.0, 2);
  viewLight.position.set(0.35, 0.25, 0.2);
  camera.add(viewLight);

  muzzleLight = new THREE.PointLight(0xffc070, 0, 9, 2);
  scene.add(muzzleLight);

  for (const def of ALL_WEAPON_DEFS) {
    const vm = buildWeaponModel(def);
    vm.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
        if (o.material) o.material.envMapIntensity = 1.15;
      }
    });
    vm.add(buildHands(def));
    const vf = makeFlashMesh(def);
    vm.userData.muzzle.add(vf);
    vm.userData.flash = vf;
    viewRoot.add(vm);
    viewModels.push(vm);

    const tm = buildWeaponModel(def);
    tm.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (o.material) o.material.envMapIntensity = 1.0;
      }
    });
    const tf = makeFlashMesh(def);
    tm.userData.muzzle.add(tf);
    tm.userData.flash = tf;
    if (gunHolder) gunHolder.add(tm);
    thirdModels.push(tm);
  }
  updateMikuGunSkin();
  // Medkit item models: first person (with gloved hands) and third person.
  medkitFpRoot = buildMedkitModel({ hands: true });
  medkitFpRoot.visible = false;
  camera.add(medkitFpRoot);
  medkitTpRoot = buildMedkitModel({ hands: false });
  medkitTpRoot.visible = false;
  if (playerRoot) playerRoot.add(medkitTpRoot);
  updateWeaponModels();
}

function applyThirdGunState(force = false) {
  // Switch at the halfway point of the raised-arm transition so the change is less abrupt.
  const inHand = weapon.holdK > 0.5 || view.first;
  const showThird = weapon.drawn && medkitT <= 0;
  if (force || lastThirdInHand !== inHand || thirdOwner !== weapon.index) {
    lastThirdInHand = inHand;
    thirdOwner = weapon.index;
    for (const tm of thirdModels) {
      if (!tm) continue;
      if (inHand && gunHolder) { if (tm.parent !== gunHolder) gunHolder.add(tm); }
      else if (backHolder) { if (tm.parent !== backHolder) backHolder.add(tm); }
    }
  }
  if (gunHolder) gunHolder.visible = inHand && showThird;
  if (backHolder) backHolder.visible = !inHand && showThird;
  for (let i = 0; i < thirdModels.length; i++) thirdModels[i].visible = showThird && i === weapon.index;
}

function updateWeaponModels() {
  if (slungRifle) slungRifle.visible = false;
  for (let i = 0; i < viewModels.length; i++) viewModels[i].visible = weapon.drawn && i === weapon.index;
  if (viewRoot) viewRoot.visible = weapon.drawn && view.first;
  applyThirdGunState(true);
}

function selectWeapon(i) {
  if (gameMode === 'battlefield') {
    // Slot 1 is the pistol, slot 2 is the last gun picked up on the map.
    if (i < 0 || i > 1) return;
    const idx = bf.carried[i];
    if (idx < 0) { showToast('BATTLEFIELD · Pick up a gun first.', 1400); return; }
    i = idx;
  } else if (i < 0 || i >= WEAPON_DEFS.length) return;
  if (gameMode === 'gungame') {
    if (weapon.index !== i && !gg.won) showToast('GUN GAME · Each kill gives you the next gun.', 1500);
    return;
  }
  if (!sandboxLoadoutAllowed(i)) return;
  if (weapon.index === i && weapon.drawn) return;
  weapon.index = i;
  weapon.reloading = 0;
  weapon.inspectT = 0;
  weapon.cooldown = Math.max(weapon.cooldown, 0.12);
  weapon.autoReloadAt = 0;
  weapon.drawn = true;
  weapon.drawT = DRAW_TIME * (vanguard ? vanguard.drawTimeMult() : 1);
  if (emote) {
    emote = null;
    updateEmoteButtons();
  }
  playDraw();
  updateWeaponModels();
  pulseWeaponPanel();
}

function pulseWeaponPanel() {
  if (!weaponPanel) return;
  weaponPanel.classList.remove('pick');
  void weaponPanel.offsetWidth;
  weaponPanel.classList.add('pick');
}

function startInspect() {
  if (!started || player.downT > 0 || medkitT > 0 || !weapon.drawn) return false;
  if (!view.first) {
    showToast('Inspect works in first person. Press V to switch.', 1800);
    return false;
  }
  if (weapon.reloading > 0 || weapon.drawT > 0) return false;
  weapon.inspectT = INSPECT_TIME;
  return true;
}

function toggleHolster() {
  weapon.inspectT = 0;
  if (weapon.drawn) {
    weapon.drawn = false;
    weapon.reloading = 0;
    weapon.drawT = 0;
    weapon.autoReloadAt = 0;
    playHolster();
  } else {
    weapon.drawn = true;
    weapon.drawT = DRAW_TIME;
    if (emote) {
      emote = null;
      updateEmoteButtons();
    }
    playDraw();
  }
  updateWeaponModels();
}

function cycleWeapon(dir) {
  if (gameMode === 'battlefield') {
    const cur = bf.carried.indexOf(weapon.index);
    selectWeapon(cur === 0 && bf.carried[1] >= 0 ? 1 : 0);
    return;
  }
  const n = WEAPON_DEFS.length;
  const next = (weapon.index + dir + n) % n;
  selectWeapon(next);
}

function setFirstPerson(on, silent = false) {
  if (gameMode === 'multiplayer' && mp.active && !on) return;
  if (view.first === on) return;
  view.first = on;
  if (on) {
    view.fpPitch = THREE.MathUtils.clamp(-cam.pitch * 0.6, -0.6, 0.6);
    player.yaw = cam.yaw + Math.PI;
    if (emote) {
      emote = null;
      updateEmoteButtons();
    }
  } else {
    cam.pitch = 0.2;
    cam.arm = cam.dist;
    cam.target.set(player.pos.x, player.pos.y + 1.42, player.pos.z);
  }
  if (playerRoot) playerRoot.visible = !on;
  if (contactShadow) contactShadow.visible = !on;
  updateWeaponModels();
  if (!silent) showToast(on ? 'First-person view. Press V to switch back.' : 'Third-person view.', 2200);
}

function startReload() {
  const def = weapon.def;
  const a = ammo[weapon.index];
  if (!weapon.drawn || def.type !== 'gun' || weapon.reloading > 0 || weapon.drawT > 0) return;
  if (a.mag >= def.magSize || a.reserve <= 0) return;
  weapon.inspectT = 0;
  weapon.reloading = def.reloadTime;
  weapon.autoReloadAt = 0;
  playReload(def.reloadTime, isMikuGun(def) ? mikuGunSound(def) : null);
}

function triggerMuzzleFlash(def) {
  const models = view.first ? viewModels : thirdModels;
  const m = models[weapon.index];
  if (m && m.userData.flash) {
    const f = m.userData.flash;
    if (activeFlash && activeFlash !== f) activeFlash.visible = false;
    f.visible = true;
    f.rotation.z = Math.random() * Math.PI * 2;
    const s = (def.muzzleScale || 1) * (0.75 + Math.random() * 0.5);
    f.scale.setScalar(s);
    activeFlash = f;
    flashT = 0.055;
  }
  const mz = m && m.userData.muzzle;
  if (mz) {
    mz.getWorldPosition(tmpV1);
    muzzleLight.position.copy(tmpV1);
    muzzleLight.intensity = 8;
    spawnPuff(tmpV1, 0.22, 0.35, 0.28);
  }
}

function getSpreadDeg() {
  const def = weapon.def;
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const isSniper = def.id === 'sniper' || def.mode === 'BOLT' || def.cat === 'sniper';
  const scoped = weapon.ads > 0.5;
  if (isSniper) {
    // Sniper rifles are laser-accurate through the scope, but very loose from the hip.
    if (scoped) return 0.02 + (speed / SPRINT_SPEED) * 0.12 + (player.grounded ? 0 : 0.25);
    return 8.5 + (speed / SPRINT_SPEED) * 2.4 + (player.grounded ? 0 : 3.0);
  }
  return (scoped ? def.adsSpread : def.spread) + (speed / SPRINT_SPEED) * (scoped ? 0.32 : 0.7) + (player.grounded ? 0 : (scoped ? 0.6 : 1.2));
}

function tryFire() {
  const def = weapon.def;
  const a = ammo[weapon.index];
  if (medkitT > 0) return;
  // Firing is never blocked by an inspect: the first shot cancels it and returns to the hold.
  if (weapon.inspectT > 0) weapon.inspectT = 0;
  if (!weapon.drawn || weapon.reloading > 0 || weapon.drawT > 0 || weapon.cooldown > 0) return;
  if (def.type === 'knife') {
    swingKnife();
    return;
  }
  if (a.mag <= 0) {
    playEmpty();
    weapon.cooldown = 0.28;
    if (a.reserve > 0) startReload();
    return;
  }
  a.mag -= 1;
  if (isSandboxMap() && sandbox.infiniteAmmo) { a.mag = def.magSize; a.reserve = def.reserve; }
  weapon.shotsFired += 1;
  if (currentMapId === 'compound' && Math.hypot(player.pos.x - rangeBooth.x, player.pos.z - rangeBooth.z) < 24) {
    rangeShots += 1;
    drawRangeBoard();
  }
  weapon.burst = elapsed - weapon.lastShot < 0.32 ? weapon.burst + 1 : 0;
  weapon.cooldown = 60 / def.rpm;
  weapon.lastShot = elapsed;
  weapon.kick = Math.min(1.5, weapon.kick + 1.0);
  weapon.bloom = Math.min(1, weapon.bloom + 0.55);
  const burstK = weapon.burst < 3 ? 1.15 : 0.9;
  const adsK = 1 - weapon.ads * 0.35;
  let rp = def.recoilPitch * burstK * (0.85 + Math.random() * 0.3) * adsK;
  let ry = (Math.sin(weapon.burst * 1.9 + 0.4) * 0.7 + (Math.random() - 0.5) * 0.6) * def.recoilYaw * adsK;
  // Vanguard: deterministic ramping climb curve, figure-eight horizontal sweep and spring recovery.
  const vgRec = vanguard ? vanguard.nextRecoil(weapon.index, weapon.ads > 0.5, Math.hypot(player.vel.x, player.vel.z) < 1.2) : null;
  if (vgRec) { rp = vgRec.pitch; ry = vgRec.yaw; }
  // Remember the aim point before the shot. The bullet uses this aim; the recoil kick moves the view
  // only after the shot, so the bullet always goes to the red dot / crosshair, never above it.
  dbgPreShotAim = { pitch: view.first ? view.fpPitch : cam.pitch, yaw: cam.yaw };
  weapon.cycle = def.cycleTime || 0.12;
  weapon.cycleDur = weapon.cycle;
  view.shake = Math.min(1, view.shake + (def.shake || 0.2));
  triggerMuzzleFlash(def);
  const vgSupp = !!(vanguard && vanguard.isSuppressed(weapon.index));
  playShot(isMikuGun(def) ? mikuGunSound(def) : def.sound, vgSupp ? 0.32 : 1);
  if (vanguard) vanguard.onFire(weapon.index, { suppressed: vgSupp, indoor: currentMapId === 'resoforge' || currentMapId === 'industrial' });
  if (!vgSupp) alertBotsByGunshot();
  spawnShell(def);
  const spreadDeg = getSpreadDeg();
  const spreadRad = THREE.MathUtils.degToRad(spreadDeg);
  const pellets = def.pellets || 1;
  for (let p = 0; p < pellets; p++) fireBullet(def, spreadRad);
  // Apply the recoil kick after the shot, so the bullet never lifts above the aim point.
  if (view.first) {
    view.fpPitch = Math.min(FP_MAX_PITCH, view.fpPitch + rp);
    cam.yaw += ry;
    weapon.recoilBackP += rp * 0.55;
    weapon.recoilBackY += ry * 0.55;
  } else {
    cam.pitch = Math.max(CAM_MIN_PITCH, cam.pitch - rp * 0.9);
    cam.yaw += ry;
    weapon.recoilBackP -= rp * 0.5;
    weapon.recoilBackY += ry * 0.5;
  }
  if (gameMode === 'multiplayer') mpFlushShot(def);
  if (a.mag === 0 && a.reserve > 0) weapon.autoReloadAt = elapsed + 0.4;
}

function swingKnife() {
  const def = weapon.def;
  weapon.cooldown = def.swingTime;
  weapon.swing = def.swingTime;
  weapon.swingDur = def.swingTime;
  weapon.lastShot = elapsed;
  playKnife();
  const origin = new THREE.Vector3();
  const forward = new THREE.Vector3();
  if (view.first) {
    const cp = Math.cos(view.fpPitch);
    const sp = Math.sin(view.fpPitch);
    forward.set(-Math.sin(cam.yaw) * cp, sp, -Math.cos(cam.yaw) * cp);
    origin.copy(camera.position);
  } else {
    camera.getWorldDirection(forward);
    origin.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
  }
  if (gameMode === 'multiplayer' && mp.active && !mp.linkLost) {
    mpSend({ t: 'knife', w: def.id, o: [origin.x, origin.y, origin.z], d: [forward.x, forward.y, forward.z], r: def.range });
  }
  let hitAny = false;
  for (const t of targets) {
    if (t.down) continue;
    tmpV1.copy(t.pos).sub(origin);
    const dist = tmpV1.length();
    if (dist > def.range + t.radius) continue;
    tmpV1.multiplyScalar(1 / Math.max(0.0001, dist));
    if (tmpV1.dot(forward) < 0.5) continue;
    applyTargetHit(t, def.damage);
    hitAny = true;
    break;
  }
  if (!hitAny) {
    const wh = raycastWorld(origin, forward, def.range);
    if (wh.hit) spawnImpact(new THREE.Vector3(wh.x, wh.y, wh.z), new THREE.Vector3(wh.nx, wh.ny, wh.nz), 'wall');
  }
}

function fireBullet(def, spreadRad) {
  const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const forward = new THREE.Vector3();
  const origin = new THREE.Vector3();
  if (view.first) {
    const cp = Math.cos(view.fpPitch);
    const sp = Math.sin(view.fpPitch);
    forward.set(-Math.sin(cam.yaw) * cp, sp, -Math.cos(cam.yaw) * cp);
    origin.copy(camera.position);
  } else {
    camera.getWorldDirection(forward);
    const camHit = raycastWorld(camera.position, forward, 90);
    const camToPlayer = camera.position.distanceTo(player.pos);
    const useHit = camHit.hit && camHit.dist > camToPlayer + 0.4;
    const aim = useHit
      ? new THREE.Vector3(camHit.x, camHit.y, camHit.z)
      : camera.position.clone().addScaledVector(forward, 90);
    origin.set(player.pos.x, player.pos.y + 1.45, player.pos.z);
    forward.copy(aim).sub(origin).normalize();
  }
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const dir = forward.clone();
  if (spreadRad > 0) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * Math.tan(spreadRad);
    dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
  }
  const maxDist = def.range || 120;
  if (gameMode === 'multiplayer' && mp.active) mp.pellets.push([origin.x, origin.y, origin.z, dir.x, dir.y, dir.z]);
  const wallHit = raycastWorld(origin, dir, maxDist);
  let hitDist = wallHit.hit ? wallHit.dist : maxDist;
  const hitPoint = wallHit.hit
    ? new THREE.Vector3(wallHit.x, wallHit.y, wallHit.z)
    : origin.clone().addScaledVector(dir, maxDist);
  let hitNormal = wallHit.hit ? new THREE.Vector3(wallHit.nx, wallHit.ny, wallHit.nz) : null;
  let hitKind = wallHit.hit ? (wallHit.ny > 0.7 ? 'ground' : 'wall') : 'none';

  const tHit = hitTarget(origin, dir, hitDist);
  if (tHit) {
    hitDist = tHit.dist;
    hitPoint.copy(tHit.point);
    hitNormal = tHit.normal;
    hitKind = 'target';
    applyTargetHit(tHit.target, def.damage * damageFalloff(def, tHit.dist));
  }
  const eHit = hitEnemy(origin, dir, hitDist);
  if (eHit) {
    hitDist = eHit.dist;
    hitPoint.copy(eHit.point);
    hitNormal = eV1.copy(dir).negate();
    hitKind = 'enemy';
    const dmg = def.damage * damageFalloff(def, eHit.dist) * (eHit.head ? 1.8 : 1);
    applyEnemyHit(eHit.enemy, dmg, eHit.head, hitPoint);
    spawnImpact(hitPoint, hitNormal, 'enemy');
  } else if (wallHit.hit && vanguard && vanguard.canWallbang(weapon.index) && Math.abs(wallHit.ny) < 0.7) {
    // Vanguard ballistics: armor-piercing rounds and heavy rifles can punch through cover.
    const wDist = wallHit.dist;
    const behind = hitEnemy(origin, dir, wDist + vanguard.wallbangRange(weapon.index));
    if (behind && behind.dist > wDist + 0.05) {
      const wPoint = new THREE.Vector3(wallHit.x, wallHit.y, wallHit.z);
      const wNormal = new THREE.Vector3(wallHit.nx, wallHit.ny, wallHit.nz);
      hitDist = behind.dist;
      hitPoint.copy(behind.point);
      hitNormal = eV1.copy(dir).negate();
      hitKind = 'enemy';
      const dmg = def.damage * damageFalloff(def, behind.dist) * (behind.head ? 1.8 : 1) * vanguard.wallbangRetention(weapon.index);
      applyEnemyHit(behind.enemy, dmg, behind.head, hitPoint);
      spawnImpact(wPoint, wNormal, 'wall');
      spawnImpact(hitPoint, hitNormal, 'enemy');
    }
  }

  const start = new THREE.Vector3();
  if (view.first) {
    start.copy(camera.position).addScaledVector(forward, 0.75).addScaledVector(right, 0.14).addScaledVector(up, -0.11);
  } else {
    start.set(player.pos.x, player.pos.y + 1.38, player.pos.z).addScaledVector(forward, 0.5).addScaledVector(right, 0.18);
  }
  dbgLastShot = {
    id: def.id, spreadDeg: +THREE.MathUtils.radToDeg(spreadRad).toFixed(4),
    origin: origin.toArray().map((v) => +v.toFixed(4)),
    aimDir: forward.toArray().map((v) => +v.toFixed(5)),
    dir: dir.toArray().map((v) => +v.toFixed(5)),
    hitKind, hitDist: +hitDist.toFixed(3), hitPoint: hitPoint.toArray().map((v) => +v.toFixed(4)),
    preAim: dbgPreShotAim ? { pitch: dbgPreShotAim.pitch, yaw: dbgPreShotAim.yaw } : null,
    fpPitch: +view.fpPitch.toFixed(4), yaw: +cam.yaw.toFixed(4),
  };
  spawnTracer(start, hitPoint);
  if (hitKind === 'wall' || hitKind === 'ground') spawnImpact(hitPoint, hitNormal, hitKind);
}

const raycaster = new THREE.Raycaster();
const tmpN = new THREE.Vector3();

function raycastWorld(origin, dir, maxDist) {
  if (collisionMeshes.length) {
    raycaster.set(origin, dir);
    raycaster.near = 0;
    raycaster.far = maxDist;
    const hitList = raycaster.intersectObjects(collisionMeshes, false);
    if (hitList.length) {
      const h = hitList[0];
      let nx = 0, ny = 1, nz = 0;
      if (h.face) {
        tmpN.copy(h.face.normal).transformDirection(h.object.matrixWorld);
        nx = tmpN.x; ny = tmpN.y; nz = tmpN.z;
      }
      return { hit: true, x: h.point.x, y: h.point.y, z: h.point.z, nx, ny, nz, dist: h.distance };
    }
    return { hit: false, dist: maxDist };
  }
  return raycastGrid(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist);
}

function hitTarget(origin, dir, maxDist) {
  let best = null;
  for (const t of targets) {
    if (t.down) continue;
    tmpV1.copy(t.pos).sub(origin);
    const proj = tmpV1.dot(dir);
    if (proj < 0 || proj > maxDist) continue;
    const d2 = tmpV1.lengthSq() - proj * proj;
    if (d2 > t.radius * t.radius) continue;
    const dist = proj - Math.sqrt(t.radius * t.radius - d2);
    if (dist < 0 || dist > maxDist) continue;
    if (!best || dist < best.dist) {
      const point = origin.clone().addScaledVector(dir, dist);
      const normal = point.clone().sub(t.pos).normalize();
      best = { target: t, dist, point, normal };
    }
  }
  return best;
}

function damageFalloff(def, dist) {
  const start = def.falloffStart || 20;
  if (dist <= start) return 1;
  const end = def.range || 120;
  return THREE.MathUtils.clamp(1 - ((dist - start) / Math.max(1, end - start)) * 0.55, 0.45, 1);
}

function hitEnemy(origin, dir, maxDist) {
  let best = null;
  for (const e of enemies) {
    if (e.dead || e.team === 'blue') continue;
    const s = e.zombie ? (e.zScale || 1) : 1;
    const parts = [
      { x: e.x, y: e.y + 1.62 * s, z: e.z, r: 0.24 * s + (e.zombie ? 0.04 : 0), head: true },
      { x: e.x, y: e.y + 1.15 * s, z: e.z, r: 0.42 * s, head: false },
      { x: e.x, y: e.y + 0.55 * s, z: e.z, r: 0.36 * s, head: false },
    ];
    for (const p of parts) {
      eV1.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
      const proj = eV1.dot(dir);
      if (proj < 0 || proj > maxDist) continue;
      const d2 = eV1.lengthSq() - proj * proj;
      if (d2 > p.r * p.r) continue;
      const dist = proj - Math.sqrt(p.r * p.r - d2);
      if (dist < 0 || dist > maxDist) continue;
      if (!best || dist < best.dist) {
        best = { enemy: e, dist, head: p.head, point: origin.clone().addScaledVector(dir, dist) };
      }
    }
  }
  return best;
}

function applyTargetHit(t, damage) {
  if (t.range) {
    if (t.down) return;
    t.hp = 0;
    t.flash = 1;
    t.down = true;
    t.respawn = t.respawnTime || 1.8;
    rangeScore += t.points || 10;
    rangeHits += 1;
    drawRangeBoard();
    hits += 1;
    hitMarkerT = 0.22;
    hitMarkerEl.classList.remove('head');
    playHit();
    return;
  }
  t.hp -= damage;
  t.flash = 1;
  hits += 1;
  hitMarkerT = 0.22;
  hitMarkerEl.classList.remove('head');
  hitMarkerEl.classList.remove('kill');
  playHit();
  if (t.hp <= 0) {
    t.down = true;
    t.respawn = t.respawnTime || 4.0;
    if (t.dummy) { sandboxDummyKills += 1; addScore(100, 'DUMMY DOWN'); }
    showToast(t.dummy ? 'Dummy down!' : 'Target down!', 1200);
    if (t.dummy) gunGameOnKill();
  }
}

function updateWeapons(dt) {
  const def = weapon.def;
  const a = ammo[weapon.index];
  weapon.cooldown = Math.max(0, weapon.cooldown - dt);
  weapon.kick = Math.max(0, weapon.kick - dt * 9);
  weapon.bloom = Math.max(0, weapon.bloom - dt * 2.4);
  if (weapon.drawT > 0) weapon.drawT = Math.max(0, weapon.drawT - dt);
  if (weapon.swing > 0) weapon.swing = Math.max(0, weapon.swing - dt);
  if (weapon.cycle > 0) weapon.cycle = Math.max(0, weapon.cycle - dt);
  if (weapon.recoilBackP !== 0) {
    // Ease the recoil back toward the target: aiming down sights settles a little faster.
    const settle = weapon.ads > 0.5 ? 9 : 6;
    const step = weapon.recoilBackP * (1 - Math.exp(-settle * dt));
    if (Math.abs(weapon.recoilBackP) < 0.00002) weapon.recoilBackP = 0;
    weapon.recoilBackP -= step;
    if (view.first) view.fpPitch = THREE.MathUtils.clamp(view.fpPitch - step, FP_MIN_PITCH, FP_MAX_PITCH);
    else cam.pitch = THREE.MathUtils.clamp(cam.pitch - step, CAM_MIN_PITCH, CAM_MAX_PITCH);
  }
  if (weapon.recoilBackY !== 0) {
    const stepY = Math.sign(weapon.recoilBackY) * Math.min(Math.abs(weapon.recoilBackY), dt * 0.35);
    weapon.recoilBackY -= stepY;
    cam.yaw -= stepY;
  }
  if (weapon.reloading > 0) {
    weapon.reloading -= dt;
    if (weapon.reloading <= 0) {
      weapon.reloading = 0;
      const need = def.magSize - a.mag;
      const take = Math.min(need, a.reserve);
      a.mag += take;
      a.reserve -= take;
    }
  }
  if (weapon.autoReloadAt && elapsed >= weapon.autoReloadAt) {
    weapon.autoReloadAt = 0;
    if (weapon.drawn && a.mag === 0 && a.reserve > 0) startReload();
  }
  const portraitBlocked = isPortraitPhone();
  const down = player.downT > 0;
  const padAds = pad.active && !!pad.down[6];
  const adsHeld = !emoteMenuOpen && !portraitBlocked && !down && medkitT <= 0 && weapon.drawn && def.type === 'gun' && !weapon.reloading && weapon.drawT <= 0 && (mouseAds || adsTouch || padAds || dbgAdsHold === true);
  weapon.ads = dbgAdsHold != null ? dbgAdsHold : THREE.MathUtils.damp(weapon.ads, adsHeld ? 1 : 0, 12, dt);
  if (weapon.ads < 0.002) weapon.ads = 0;
  if (weapon.inspectT > 0) {
    if (!weapon.drawn || !view.first || weapon.reloading > 0 || weapon.drawT > 0 || adsHeld || medkitT > 0 || player.downT > 0) weapon.inspectT = 0;
    else weapon.inspectT = Math.max(0, weapon.inspectT - dt);
  }

  const padFire = pad.active && !!pad.down[7];
  const fireInputNow = mouseFire || !!keys[settings.keybinds.fire] || touchFire || padFire || (pad.active && !!pad.down[6]);
  const wantHold = weapon.drawn && medkitT <= 0;
  weapon.holdK = THREE.MathUtils.damp(weapon.holdK, wantHold ? 1 : 0, 6.5, dt);
  if (weapon.holdK < 0.002) weapon.holdK = 0;
  applyThirdGunState();
  const firingNow = !emoteMenuOpen && !portraitBlocked && !down && medkitT <= 0 && weapon.drawn && (mouseFire || !!keys[settings.keybinds.fire] || touchFire || padFire);
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const sprintingNow = player.grounded && speed > 3.4 && weapon.ads < 0.3 && !firingNow;
  weapon.sprinting = sprintingNow;
  weapon.sprintK = THREE.MathUtils.damp(weapon.sprintK, sprintingNow ? 1 : 0, 8, dt);

  updateViewmodel(dt);
  if (firingNow) tryFire();
}

function updateViewmodel(dt) {
  dbgInspectK = 0;
  const def = weapon.def;
  const show = view.first && weapon.drawn && medkitT <= 0;
  // While a scope is up, hide the gun model so the lens view is clean.
  const scopedView = show && !!def.scope && weapon.ads > 0.72;
  if (!show || scopedView) {
    if (viewRoot) viewRoot.visible = false;
    return;
  }
  // Keep the first-person gun from poking through walls: pull it back and tip it down when close.
  let wallK = 1;
  if (collisionMeshes.length) {
    camera.getWorldDirection(tmpV1);
    raycaster.set(camera.position, tmpV1);
    raycaster.near = 0;
    raycaster.far = 1.15;
    const fr = raycaster.intersectObjects(collisionMeshes, false);
    if (fr.length) wallK = THREE.MathUtils.clamp((fr[0].distance - 0.28) / 0.87, 0, 1);
  }
  dbgWallK = wallK;
  if (wallK <= 0.22) {
    if (viewRoot) viewRoot.visible = false;
    return;
  }
  if (viewRoot) viewRoot.visible = true;
  for (let i = 0; i < viewModels.length; i++) viewModels[i].visible = i === weapon.index;
  const bp = def.viewPos;
  const ap = def.adsPos;
  const ads = weapon.ads;
  let px = THREE.MathUtils.lerp(bp[0], ap[0], ads);
  let py = THREE.MathUtils.lerp(bp[1], ap[1], ads);
  let pz = THREE.MathUtils.lerp(bp[2], ap[2], ads);

  const drawK = weapon.drawT > 0 ? weapon.drawT / DRAW_TIME : 0;
  py -= drawK * 0.38;
  px += drawK * 0.06;
  py -= weapon.sprintK * 0.07;
  px += weapon.sprintK * 0.035;
  pz += weapon.sprintK * 0.05;

  let reloadK = 0;
  if (weapon.reloading > 0 && def.reloadTime) {
    const p = 1 - weapon.reloading / def.reloadTime;
    reloadK = Math.sin(Math.min(1, p) * Math.PI);
  }
  py -= reloadK * 0.13;
  px -= reloadK * 0.05;
  pz += reloadK * 0.02;

  pz += weapon.kick * 0.05;
  py += weapon.kick * 0.012;

  const swayScale = 1 - ads * 0.82;
  const swayX = THREE.MathUtils.clamp(-lookDelta.x * 0.00045, -0.018, 0.018) * swayScale;
  const swayY = THREE.MathUtils.clamp(lookDelta.y * 0.00045, -0.018, 0.018) * swayScale;
  px += swayX;
  py += swayY;

  const speed = Math.hypot(player.vel.x, player.vel.z);
  const bobAmt = player.grounded ? Math.min(1, speed / SPRINT_SPEED) : 0;
  const bobScale = (1 - ads * 0.8) * (1 - weapon.sprintK * 0.5);
  px += Math.cos(view.bob) * 0.009 * bobAmt * bobScale;
  py += Math.abs(Math.sin(view.bob)) * 0.009 * bobAmt * bobScale;
  // idle breathing
  const breathK = 1 - ads * 0.7;
  py += Math.sin(elapsed * 1.6) * 0.0028 * breathK;
  px += Math.cos(elapsed * 0.9) * 0.0020 * breathK;

  // Animate moving gun parts (pump, bolt, slide)
  const parts = viewModels[weapon.index] && viewModels[weapon.index].userData.parts;
  if (parts) {
    const cyc = weapon.cycleDur > 0 ? weapon.cycle / weapon.cycleDur : 0;
    const cycK = cyc > 0 ? Math.sin((1 - cyc) * Math.PI) : 0;
    if (parts.pump) parts.pump.position.z = cycK * 0.085;
    if (parts.bolt) { parts.bolt.position.z = cycK * 0.055; parts.bolt.rotation.z = cycK * 0.5; }
    if (parts.slide) parts.slide.position.z = cycK * 0.035;
  }

  let rx = -weapon.kick * 0.07 + swayY * 1.6 - reloadK * 0.55;
  let ry = swayX * 1.6 + reloadK * 0.3;
  let rz = reloadK * 0.4;
  if (def.type === 'knife' && weapon.swing > 0) {
    const p = 1 - weapon.swing / weapon.swingDur;
    const s = Math.sin(Math.min(1, p) * Math.PI);
    const dirSign = def.id === 'karambit' ? -1 : 1;
    rx -= s * 0.45;
    ry += s * 0.85 * dirSign;
    rz += s * 0.55 * dirSign;
    px -= s * 0.10;
    pz -= s * 0.14;
  }

  if (weapon.inspectT > 0) {
    // Weapon inspect: lift the gun toward the center, tip the muzzle up a little and turn it
    // to show its side, then ease back to the normal hold. The hands are part of the gun model,
    // so the gun stays in the hands for the whole motion.
    const p = THREE.MathUtils.clamp(1 - weapon.inspectT / INSPECT_TIME, 0, 1);
    const ease = (t) => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const k = ease(p / 0.16) * (1 - ease((p - 0.82) / 0.18));
    const turn = k * (0.3 + 0.7 * ease((p - 0.12) / 0.4));
    px -= 0.085 * k;
    py += 0.06 * k;
    pz -= 0.05 * k;
    rx += 0.16 * k;
    ry += 0.95 * turn;
    rz += 0.42 * turn;
    dbgInspectK = k;
  }

  if (wallK < 1) {
    const wk = (1 - wallK) / 0.78;
    pz += wk * 0.16;
    py -= wk * 0.22;
    px += wk * 0.04;
    rx -= wk * 0.62;
    rz += wk * 0.24;
  }
  viewRoot.position.set(px, py, pz);
  viewRoot.rotation.set(rx, ry, rz);
  viewRoot.scale.setScalar(def.viewScale || 1);
  viewRoot.updateMatrixWorld(true);
}

/* ------------------------------------------------------------------ */
/* Third-person gun pose + two-bone arm IK                              */
/* The gun aims where the camera looks; both arms reach it so the       */
/* operator holds it like a real rifle while keeping the leg animation. */
/* ------------------------------------------------------------------ */
const ik = {
  q: new THREE.Quaternion(), pq: new THREE.Quaternion(), q0: new THREE.Quaternion(), q1: new THREE.Quaternion(),
  v0: new THREE.Vector3(), v1: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(),
  v4: new THREE.Vector3(), v5: new THREE.Vector3(), v6: new THREE.Vector3(), v7: new THREE.Vector3(),
  tA: new THREE.Vector3(), tB: new THREE.Vector3(), poleR: new THREE.Vector3(), poleL: new THREE.Vector3(),
};

function solveArmIK(upper, fore, hand, target, poleDir, weight) {
  if (!upper || !fore || !hand || weight <= 0.001) return hand ? hand.getWorldPosition(ik.tB).distanceTo(target) : 0;
  playerRoot.updateMatrixWorld(true);
  const S = ik.v0, E0 = ik.v1, H0 = ik.v2;
  upper.getWorldPosition(S);
  fore.getWorldPosition(E0);
  hand.getWorldPosition(H0);
  const L1 = S.distanceTo(E0), L2 = E0.distanceTo(H0);
  if (L1 < 1e-4 || L2 < 1e-4) return 1;
  const dirT = ik.v3.copy(target).sub(S);
  const dRaw = dirT.length();
  if (dRaw < 1e-5) return 1;
  dirT.multiplyScalar(1 / dRaw);
  const d = THREE.MathUtils.clamp(dRaw, Math.abs(L1 - L2) + 0.03, (L1 + L2) * 0.995);
  const cosA = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const perp = ik.v4.copy(poleDir);
  perp.addScaledVector(dirT, -perp.dot(dirT));
  if (perp.lengthSq() < 1e-6) { perp.set(0, -1, 0); perp.addScaledVector(dirT, -perp.dot(dirT)); }
  perp.normalize();
  const E = ik.v5.copy(S).addScaledVector(dirT, L1 * cosA).addScaledVector(perp, L1 * sinA);
  // 1) Upper arm: move the elbow to the solved point.
  const cur1 = ik.v6.copy(E0).sub(S).normalize();
  const want1 = ik.v7.copy(E).sub(S).normalize();
  ik.q.setFromUnitVectors(cur1, want1);
  upper.getWorldQuaternion(ik.pq);
  ik.q0.copy(ik.pq).premultiply(ik.q);
  upper.parent.getWorldQuaternion(ik.pq);
  ik.q1.copy(ik.pq).invert().multiply(ik.q0);
  ik.q0.copy(upper.quaternion);
  upper.quaternion.copy(ik.q0).slerp(ik.q1, weight);
  upper.updateWorldMatrix(false, true);
  // 2) Forearm: point the hand at the target.
  fore.getWorldPosition(E0);
  hand.getWorldPosition(H0);
  const cur2 = ik.v6.copy(H0).sub(E0).normalize();
  const want2 = ik.v7.copy(target).sub(E0).normalize();
  ik.q.setFromUnitVectors(cur2, want2);
  fore.getWorldQuaternion(ik.pq);
  ik.q0.copy(ik.pq).premultiply(ik.q);
  fore.parent.getWorldQuaternion(ik.pq);
  ik.q1.copy(ik.pq).invert().multiply(ik.q0);
  ik.q0.copy(fore.quaternion);
  fore.quaternion.copy(ik.q0).slerp(ik.q1, weight);
  fore.updateWorldMatrix(false, true);
  hand.getWorldPosition(H0);
  return H0.distanceTo(target);
}

function updateThirdPersonGun(dt) {
  if (!playerRoot || !gunHolder) return;
  playerRoot.updateMatrixWorld(true);
  const def = weapon.def;
  const thirdInHand = weapon.drawn && !view.first && medkitT <= 0 && weapon.holdK > 0.5 && thirdModels[weapon.index] && thirdModels[weapon.index].parent === gunHolder;

  // Pose the gun in playerRoot space. Long guns sit low-ready on the right hip
  // (stock beside the torso, not inside it) and rise to the shoulder for ADS/firing.
  if (gunHolder.visible) {
    const ads = weapon.ads;
    let aimYaw = (cam.yaw + Math.PI) - player.yaw;
    aimYaw = Math.atan2(Math.sin(aimYaw), Math.cos(aimYaw));
    const upPitch = -cam.pitch * 0.9;
    const recent = elapsed - weapon.lastShot < 1.35 ? 0.85 : 0;
    const targetAim = THREE.MathUtils.clamp(ads * 1.25 + recent - weapon.sprintK, 0, 1);
    weapon.tpAim = THREE.MathUtils.damp(weapon.tpAim || 0, targetAim, 12, dt);
    const aimK = weapon.tpAim;
    const readyK = 1 - aimK;
    const drawK = weapon.drawT > 0 ? weapon.drawT / DRAW_TIME : 0;
    const reloadK = weapon.reloading > 0 && def.reloadTime ? Math.sin(Math.min(1, 1 - weapon.reloading / def.reloadTime) * Math.PI) : 0;
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const bobAmt = player.grounded ? Math.min(1, speed / SPRINT_SPEED) : 0;
    const sidearm = def.type === 'gun' && (def.handgun || (def.leftHand && def.leftHand[2] > -0.05));
    const knife = def.type === 'knife';
    let px, py, pz, rx, ry, rz;
    if (sidearm) {
      // Pistols and revolvers: held forward of the chest in both hands, raised to eye line when aiming.
      px = lerp(-0.115, -0.105, aimK) + weapon.sprintK * 0.015 + Math.cos(view.bob) * 0.007 * bobAmt * (1 - aimK * 0.6);
      py = lerp(1.24, 1.415, aimK) - drawK * 0.30 - weapon.sprintK * 0.05 + Math.abs(Math.sin(view.bob)) * 0.009 * bobAmt * (1 - aimK * 0.6);
      pz = lerp(0.22, 0.34, aimK) - weapon.sprintK * 0.02 - weapon.kick * 0.012;
      rx = upPitch + readyK * 0.34 + weapon.sprintK * 0.24 + weapon.kick * 0.06 - reloadK * 0.32;
      ry = aimYaw + Math.PI + readyK * 0.06 + weapon.sprintK * 0.05 - reloadK * 0.1;
      rz = reloadK * 0.32 + weapon.sprintK * 0.12;
    } else if (knife) {
      px = -0.22 + weapon.sprintK * 0.02 + Math.cos(view.bob) * 0.007 * bobAmt;
      py = 1.24 - drawK * 0.30 - weapon.sprintK * 0.05 + Math.abs(Math.sin(view.bob)) * 0.009 * bobAmt;
      pz = 0.15;
      rx = upPitch + readyK * 0.42 + weapon.sprintK * 0.24 + weapon.kick * 0.06;
      ry = aimYaw + Math.PI + readyK * 0.10;
      rz = weapon.sprintK * 0.12;
    } else {
      // Rifles, SMGs, shotguns, snipers: stock passes outside the right shoulder and the muzzle
      // sweeps across the front in low-ready. ADS raises the gun and lines it up under the chin.
      px = lerp(-0.155, -0.175, aimK) + weapon.sprintK * 0.015 + Math.cos(view.bob) * 0.007 * bobAmt * (1 - aimK * 0.6);
      py = lerp(1.27, 1.385, aimK) - drawK * 0.32 - weapon.sprintK * 0.06 - reloadK * 0.04 + Math.abs(Math.sin(view.bob)) * 0.009 * bobAmt * (1 - aimK * 0.6);
      pz = lerp(0.05, 0.07, aimK) - weapon.sprintK * 0.015 - weapon.kick * 0.022;
      rx = upPitch + readyK * 0.42 + weapon.sprintK * 0.26 + weapon.kick * 0.045 - reloadK * 0.24;
      ry = aimYaw + Math.PI + readyK * 0.24 + aimK * 0.07 + weapon.sprintK * 0.12 - reloadK * 0.12;
      rz = reloadK * 0.46 + weapon.sprintK * 0.16;
    }
    gunHolder.position.set(px, py, pz);
    gunHolder.rotation.set(rx, ry, rz, 'YXZ');
    gunHolder.updateWorldMatrix(false, true);
  }

  if (!rig.ready || view.first) { rig.activeL = false; rig.activeR = false; return; }

  const yaw = player.yaw;
  const fwX = Math.sin(yaw), fwZ = Math.cos(yaw);
  // Elbow hints (world space): down, a little back and out to the side.
  ik.poleR.set(-Math.cos(yaw), -1, Math.sin(yaw)).addScaledVector(ik.v4.set(-fwX, 0, -fwZ), 0.3);
  ik.poleL.set(Math.cos(yaw), -1, -Math.sin(yaw)).addScaledVector(ik.v4.set(-fwX, 0, -fwZ), 0.3);

  let wR = 0, wL = 0;
  let targetR = rig.targetR, targetL = rig.targetL;
  if (thirdInHand && gunHolder.visible) {
    wR = THREE.MathUtils.clamp((weapon.holdK - 0.35) / 0.5, 0, 1);
    wL = wR;
    // Right hand on the grip.
    targetR.set(def.rightHand[0], def.rightHand[1], def.rightHand[2]);
    gunHolder.localToWorld(targetR);
    // Left hand on the handguard. If the character's arm cannot reach that far along
    // the gun, slide the support hand back toward the grip so it always touches the weapon.
    if (def.leftHand) {
      const reloadK = weapon.reloading > 0 && def.reloadTime ? Math.sin(Math.min(1, 1 - weapon.reloading / def.reloadTime) * Math.PI) : 0;
      const lhx = def.leftHand[0], lhy = def.leftHand[1], lhz = def.leftHand[2];
      const rhx = def.rightHand[0], rhy = def.rightHand[1], rhz = def.rightHand[2];
      targetL.set(lhx, lhy, lhz);
      gunHolder.localToWorld(targetL);
      const shoulder = rig.bones.lArm.getWorldPosition(ik.v0);
      const fore = rig.bones.lFore.getWorldPosition(ik.v1);
      const handB = rig.bones.lHand.getWorldPosition(ik.v2);
      const reach = shoulder.distanceTo(fore) + fore.distanceTo(handB);
      const maxReach = reach * 0.985;
      if (targetL.distanceTo(shoulder) > maxReach) {
        let lo = 0, hi = 1;
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) * 0.5;
          targetL.set(lhx + (rhx - lhx) * mid, lhy + (rhy - lhy) * mid, lhz + (rhz - lhz) * mid);
          gunHolder.localToWorld(targetL);
          if (targetL.distanceTo(shoulder) <= maxReach) hi = mid; else lo = mid;
        }
        targetL.set(lhx + (rhx - lhx) * hi, lhy + (rhy - lhy) * hi, lhz + (rhz - lhz) * hi);
        gunHolder.localToWorld(targetL);
      }
      if (reloadK > 0.02) {
        ik.tA.set(0.02, -0.17, -0.01);
        gunHolder.localToWorld(ik.tA);
        targetL.lerp(ik.tA, reloadK);
      }
    } else {
      wL = 0;
    }
  } else if (medkitT > 0 && medkitTpRoot && medkitTpRoot.visible) {
    wR = 1;
    wL = 1;
    // Left hand (local +X) holds the box side; right hand (local -X) follows the pill or bottle to the mouth.
    const p = 1 - medkitT / MEDKIT_TIME;
    const qEat = THREE.MathUtils.clamp((p - 0.12) / 0.34, 0, 1);
    const qDrink = THREE.MathUtils.clamp((p - 0.46) / 0.38, 0, 1);
    const itemUp = (qDrink > 0.02 && qDrink < 0.99) || (qEat > 0.02 && qEat < 0.99);
    targetL.set(itemUp ? 0.19 : 0.17, 0.05, 0.06);
    medkitTpRoot.localToWorld(targetL);
    if (qDrink > 0.02 && qDrink < 0.99 && medkitTpRoot.userData.parts.bottle) {
      medkitTpRoot.userData.parts.bottle.getWorldPosition(targetR);
      targetR.x += 0.03; targetR.y += 0.01; targetR.z += 0.02;
    } else if (qEat > 0.02 && qEat < 0.99) {
      medkitTpRoot.userData.parts.pill.getWorldPosition(targetR);
      targetR.x += 0.03; targetR.y -= 0.02; targetR.z += 0.02;
    } else {
      targetR.set(-0.17, 0.05, 0.06);
      medkitTpRoot.localToWorld(targetR);
    }
  }

  rig.activeR = wR > 0.01;
  rig.activeL = wL > 0.01;
  if (rig.activeR) rig.errorR = solveArmIK(rig.bones.rArm, rig.bones.rFore, rig.bones.rHand, targetR, ik.poleR, wR);
  if (rig.activeL) rig.errorL = solveArmIK(rig.bones.lArm, rig.bones.lFore, rig.bones.lHand, targetL, ik.poleL, wL);
}

/* ------------------------------------------------------------------ */
/* Effects: tracers, impacts, decals, shells, targets                  */
/* ------------------------------------------------------------------ */
const tracers = [];
const decals = [];
const sparks = [];
const shells = [];
const puffs = [];
const blasts = [];
let decalIdx = 0;
let sparkIdx = 0;
let shellIdx = 0;
let puffIdx = 0;
let blastIdx = 0;

function setupEffects() {
  const tracerGeo = new THREE.BoxGeometry(0.014, 0.014, 1);
  for (let i = 0; i < 18; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(tracerGeo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    tracers.push({ mesh, t: 0, life: 0.085 });
  }

  const decalGeo = new THREE.CircleGeometry(0.038, 8);
  const decalMat = new THREE.MeshBasicMaterial({
    color: 0x0b0b0c, transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  for (let i = 0; i < 40; i++) {
    const mesh = new THREE.Mesh(decalGeo, decalMat);
    mesh.visible = false;
    scene.add(mesh);
    decals.push(mesh);
  }

  const sparkGeo = new THREE.BoxGeometry(0.014, 0.014, 0.09);
  for (let i = 0; i < 28; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffc46a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    sparks.push({ mesh, vel: new THREE.Vector3(), life: 0, max: 0.28 });
  }

  const shellGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.032, 8);
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a04a, metalness: 0.95, roughness: 0.3 });
  for (let i = 0; i < 18; i++) {
    const mesh = new THREE.Mesh(shellGeo, shellMat);
    mesh.visible = false;
    scene.add(mesh);
    shells.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, bounced: false });
  }

  // Soft smoke puffs for muzzle blast and bullet impacts.
  const sc = document.createElement('canvas');
  sc.width = sc.height = 64;
  const sg = sc.getContext('2d');
  const sgr = sg.createRadialGradient(32, 32, 2, 32, 32, 32);
  sgr.addColorStop(0, 'rgba(230,220,205,0.75)');
  sgr.addColorStop(0.5, 'rgba(190,180,165,0.35)');
  sgr.addColorStop(1, 'rgba(160,150,140,0)');
  sg.fillStyle = sgr;
  sg.fillRect(0, 0, 64, 64);
  const smokeTex = new THREE.CanvasTexture(sc);
  for (let i = 0; i < 20; i++) {
    const mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false, color: 0xd8cfc0 });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    scene.add(sp);
    puffs.push({ sprite: sp, life: 0, max: 0.5, size: 0.4, opacity: 0.4, vel: new THREE.Vector3() });
  }

  // Purple monster explosion cores: short-lived additive glow spheres.
  const blastGeo = new THREE.SphereGeometry(1, 18, 12);
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xb45cff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(blastGeo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    blasts.push({ mesh, life: 0, max: 0.34, radius: 4.5 });
  }

  // Ambient particles: dust/embers, snow, rain, fireflies and neon motes.
  const MAX_P = 420;
  const pos = new Float32Array(MAX_P * 3);
  const seed = new Float32Array(MAX_P * 4);
  for (let i = 0; i < MAX_P * 4; i++) seed[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  const dustTex = new THREE.CanvasTexture(c);
  const dustMat = new THREE.PointsMaterial({
    map: dustTex, size: 0.075, sizeAttenuation: true, transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc98a, toneMapped: false,
  });
  dustPoints = new THREE.Points(geo, dustMat);
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 5;
  scene.add(dustPoints);

  // Rain streaks as thin lines.
  const MAX_R = 420;
  const rainPos = new Float32Array(MAX_R * 6);
  const rainSeed = new Float32Array(MAX_R * 4);
  for (let i = 0; i < MAX_R * 4; i++) rainSeed[i] = Math.random();
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xbcd8ff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.renderOrder = 6;
  rainLines.visible = false;
  scene.add(rainLines);

  dustData = { seeds: seed, pos, geo, rainSeeds: rainSeed, rainPos, rainGeo };
}

const AMBIENT_MODES = {
  dust: { kind: 'points', count: 150, size: 0.075, opacity: 0.5, color: 0xffc98a, additive: true },
  snow: { kind: 'points', count: 380, size: 0.115, opacity: 0.85, color: 0xffffff, additive: false },
  fireflies: { kind: 'points', count: 120, size: 0.17, opacity: 0.95, color: 0xc8ffb0, additive: true },
  motes: { kind: 'points', count: 150, size: 0.09, opacity: 0.6, color: 0xffa0dd, additive: true },
  rain: { kind: 'rain', count: 420, color: 0xbcd8ff, opacity: 0.34 },
  rainNeon: { kind: 'rain', count: 400, color: 0xe0b0ff, opacity: 0.32 },
};
function setAmbient(mode) {
  const m = AMBIENT_MODES[mode] || AMBIENT_MODES.dust;
  ambientMode = AMBIENT_MODES[mode] ? mode : 'dust';
  if (!dustPoints || !rainLines) return;
  const rain = m.kind === 'rain';
  dustPoints.visible = !rain;
  rainLines.visible = rain;
  if (rain) {
    dustData.rainGeo.setDrawRange(0, m.count * 2);
    rainLines.material.color.setHex(m.color);
    rainLines.material.opacity = m.opacity;
  } else {
    dustData.geo.setDrawRange(0, m.count);
    dustPoints.material.size = m.size;
    dustPoints.material.opacity = m.opacity;
    dustPoints.material.color.setHex(m.color);
    const blend = m.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (dustPoints.material.blending !== blend) {
      dustPoints.material.blending = blend;
      dustPoints.material.needsUpdate = true;
    }
  }
}

function updateDust(dt = 0.016) {
  if (!dustData) return;
  const m = AMBIENT_MODES[ambientMode] || AMBIENT_MODES.dust;
  const t = elapsed;
  const cx = camera.position.x, cz = camera.position.z;
  const range = 26;
  if (m.kind === 'rain') {
    const { rainSeeds, rainPos, rainGeo } = dustData;
    const N = m.count, H = 11;
    for (let i = 0; i < N; i++) {
      const s0 = rainSeeds[i * 4], s1 = rainSeeds[i * 4 + 1], s2 = rainSeeds[i * 4 + 2], s3 = rainSeeds[i * 4 + 3];
      const speed = 11 + s1 * 7;
      let x = s0 * range + t * (1.1 + s1 * 0.5);
      let z = s3 * range + t * 0.25;
      x = ((x - cx + range * 0.5) % range + range) % range + cx - range * 0.5;
      z = ((z - cz + range * 0.5) % range + range) % range + cz - range * 0.5;
      const y = H - ((t * speed + s2 * H) % H);
      const len = 0.35 + s2 * 0.5;
      const o = i * 6;
      rainPos[o] = x; rainPos[o + 1] = y; rainPos[o + 2] = z;
      rainPos[o + 3] = x - 0.09; rainPos[o + 4] = y + len; rainPos[o + 5] = z - 0.02;
    }
    rainGeo.attributes.position.needsUpdate = true;
    return;
  }
  const { seeds: seed, pos, geo } = dustData;
  const N = m.count;
  for (let i = 0; i < N; i++) {
    const s0 = seed[i * 4], s1 = seed[i * 4 + 1], s2 = seed[i * 4 + 2], s3 = seed[i * 4 + 3];
    let x, y, z;
    if (ambientMode === 'snow') {
      const H = 12;
      y = H - ((t * (0.9 + s1 * 0.9) + s2 * H) % H) + 0.15;
      x = s0 * range + Math.sin(t * 0.7 + s1 * 6.283) * 1.4 + t * (0.4 + s3 * 0.4);
      z = s3 * range + Math.cos(t * 0.5 + s0 * 6.283) * 0.9 + t * 0.15;
      x = ((x - cx + range * 0.5) % range + range) % range + cx - range * 0.5;
      z = ((z - cz + range * 0.5) % range + range) % range + cz - range * 0.5;
    } else if (ambientMode === 'fireflies') {
      x = s0 * range + Math.sin(t * (0.35 + s1 * 0.5) + s1 * 6.283) * 2.4 + t * 0.12;
      z = s3 * range + Math.cos(t * (0.3 + s3 * 0.4) + s0 * 6.283) * 2.4;
      y = 0.5 + s2 * 3.4 + Math.sin(t * (0.6 + s0 * 0.6) + s3 * 6.283) * 0.55;
      x = ((x - cx + range * 0.5) % range + range) % range + cx - range * 0.5;
      z = ((z - cz + range * 0.5) % range + range) % range + cz - range * 0.5;
    } else {
      // Soft dust and embers (also used for the neon motes).
      x = s0 * range + Math.sin(t * 0.25 + s1 * 6.283) * 1.2 + t * 0.35;
      z = s3 * range + Math.cos(t * 0.22 + s0 * 6.283) * 1.2;
      y = s2 * 7 + Math.sin(t * 0.4 + s3 * 6.283) * 0.6 + t * 0.12;
      x = ((x - cx + range * 0.5) % range + range) % range + cx - range * 0.5;
      z = ((z - cz + range * 0.5) % range + range) % range + cz - range * 0.5;
      y = ((y - 0.2) % 7 + 7) % 7 + 0.2;
    }
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
  }
  geo.attributes.position.needsUpdate = true;
}

function spawnPuff(pos, size = 0.4, life = 0.5, opacity = 0.4, color = 0xd8cfc0) {
  if (!puffs.length) return;
  const p = puffs[puffIdx++ % puffs.length];
  p.sprite.position.copy(pos);
  p.sprite.material.rotation = Math.random() * 6.28;
  p.sprite.material.color.setHex(color);
  p.sprite.material.opacity = opacity;
  p.sprite.scale.setScalar(size);
  p.sprite.visible = true;
  p.life = life;
  p.max = life;
  p.size = size;
  p.opacity = opacity;
  p.vel.set((Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4);
}

function spawnTracer(start, end) {
  if (!tracers.length) return;
  const tr = tracers.find((t) => t.t <= 0) || tracers[0];
  const dir = tmpV1.copy(end).sub(start);
  const len = dir.length();
  if (len < 0.05) return;
  tr.mesh.position.copy(start).addScaledVector(dir, 0.5);
  tr.mesh.lookAt(end);
  tr.mesh.scale.set(1, 1, len);
  tr.mesh.visible = true;
  tr.mesh.material.opacity = 0.9;
  tr.t = tr.life;
}

function spawnImpact(point, normal, kind) {
  if (!normal) return;
  // bullet hole decal
  if (decals.length && kind !== 'enemy') {
    const d = decals[decalIdx++ % decals.length];
    d.position.copy(point).addScaledVector(normal, 0.012);
    if (Math.abs(normal.y) > 0.95) {
      d.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    } else {
      d.lookAt(tmpV1.copy(point).add(normal));
      d.rotateZ(Math.random() * Math.PI * 2);
    }
    d.scale.setScalar(0.8 + Math.random() * 0.5);
    d.visible = true;
  }
  // sparks
  if (sparks.length) {
    const count = kind === 'ground' ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const s = sparks[sparkIdx++ % sparks.length];
      s.mesh.position.copy(point).addScaledVector(normal, 0.03);
      s.vel.set(
        normal.x * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 2.2,
        normal.y * (1.2 + Math.random() * 1.8) + Math.random() * 1.8,
        normal.z * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 2.2
      );
      s.life = s.max;
      s.mesh.material.opacity = 1;
      s.mesh.material.color.setHex(0xffc46a);
      s.mesh.visible = true;
      s.mesh.lookAt(tmpV1.copy(s.mesh.position).add(s.vel));
    }
  }
  if (kind !== 'enemy') spawnPuff(tmpV1.copy(point).addScaledVector(normal, 0.06), 0.32, 0.45, 0.32);
}

function spawnShell(def) {
  if (!shells.length) return;
  const s = shells.find((x) => x.life <= 0) || shells[shellIdx++ % shells.length];
  const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const forward = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  if (view.first) {
    const cp = Math.cos(view.fpPitch);
    const sp = Math.sin(view.fpPitch);
    forward.set(-Math.sin(cam.yaw) * cp, sp, -Math.cos(cam.yaw) * cp);
    s.mesh.position.copy(camera.position).addScaledVector(forward, 0.35).addScaledVector(right, 0.22).addScaledVector(up, 0.02);
  } else {
    camera.getWorldDirection(forward);
    s.mesh.position.set(player.pos.x, player.pos.y + 1.35, player.pos.z).addScaledVector(right, 0.25).addScaledVector(forward, 0.15);
  }
  s.vel.copy(right).multiplyScalar(1.0 + Math.random() * 1.0)
    .addScaledVector(up, 1.0 + Math.random() * 0.8)
    .addScaledVector(forward, Math.random() * 0.4 - 0.1)
    .addScaledVector(player.vel, 0.5);
  s.spin.set(Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7);
  s.life = 1.6;
  s.bounced = false;
  s.mesh.visible = true;
}

function makeTargetTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#d8d2c4';
  g.fillRect(0, 0, 256, 256);
  const rings = [[128, '#c9302c'], [104, '#f2ede2'], [80, '#c9302c'], [56, '#f2ede2'], [32, '#c9302c'], [14, '#f2ede2']];
  for (const [r, col] of rings) {
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.fillStyle = col;
    g.fill();
  }
  g.strokeStyle = 'rgba(20,20,20,0.35)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(128, 128, 126, 0, Math.PI * 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function findFreeSpot(x, z, r = 0.45) {
  for (let rad = 0; rad <= 3.0; rad += 0.25) {
    const steps = rad === 0 ? 1 : 12;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(a) * rad;
      const pz = z + Math.sin(a) * rad;
      if (isFreeAt(px, pz, r)) return [px, pz];
    }
  }
  return null;
}

function setupTargets() {
  const TARGET_SPOTS = [
    [0.6, 5.6], [2.8, 2.6], [-3.2, 1.2], [6.8, 5.2], [-7.8, 4.0], [10.4, -2.4], [-10.2, -2.8], [4.6, -3.6],
  ];
  const tex = makeTargetTexture();
  const baseFaceMat = new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.55, metalness: 0.25, emissive: 0xff5a22, emissiveIntensity: 0,
  });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.7 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x33373e, roughness: 0.55, metalness: 0.65 });
  const plateGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.05, 28);

  for (const [sx, sz] of TARGET_SPOTS) {
    const spot = findFreeSpot(sx, sz, 0.45);
    if (!spot) continue;
    const [x, z] = spot;
    if (targets.some((t) => Math.hypot(t.x - x, t.z - z) < 1.5)) continue;
    const gy = groundHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, gy, z);
    const yaw = Math.atan2(spawn.x - x, spawn.z - z);
    group.rotation.y = yaw;
    const pivot = new THREE.Group();
    group.add(pivot);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.62), postMat);
    base.position.y = 0.04;
    base.castShadow = true;
    base.receiveShadow = true;
    pivot.add(base);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.25, 0.08), postMat);
    post.position.y = 0.66;
    post.castShadow = true;
    post.receiveShadow = true;
    pivot.add(post);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.5), postMat);
    brace.position.set(0, 0.16, 0.2);
    brace.rotation.x = 0.55;
    brace.castShadow = true;
    pivot.add(brace);

    const faceMat = baseFaceMat.clone();
    const plate = new THREE.Mesh(plateGeo, [sideMat, faceMat, faceMat]);
    plate.rotation.x = Math.PI / 2;
    plate.position.y = 1.38;
    plate.castShadow = true;
    plate.receiveShadow = true;
    pivot.add(plate);

    scene.add(group);
    targets.push({
      group, pivot, plate, faceMat, x, z,
      pos: new THREE.Vector3(x, gy + 1.38, z),
      radius: 0.37, hp: 100, maxHp: 100, down: false, respawn: 0, flash: 0, fall: 0, yaw,
    });

    // Block player movement around the stand so it cannot be walked through.
    const br = 0.34;
    const bx = x;
    const by = -z;
    const ix0 = Math.floor((bx - br - grid.x0) / grid.cell);
    const ix1 = Math.floor((bx + br - grid.x0) / grid.cell);
    const iy0 = Math.floor((by - br - grid.y0) / grid.cell);
    const iy1 = Math.floor((by + br - grid.y0) / grid.cell);
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        if (ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny) continue;
        const cx = grid.x0 + (ix + 0.5) * grid.cell;
        const cy = grid.y0 + (iy + 0.5) * grid.cell;
        if (Math.hypot(cx - bx, cy - by) <= br) {
          blocked[iy * grid.nx + ix] = 1;
          topH[iy * grid.nx + ix] = 1.5;
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Maps, shooting range, enemies, player health                        */
/* ------------------------------------------------------------------ */
/* Highscores: best round and best score, saved for each map + mode. */
const HIGHSCORE_KEY = 'nightfall_highscores_v1';
let highscoreData = null;
function loadHighscores() {
  if (highscoreData) return highscoreData;
  try {
    const raw = JSON.parse(localStorage.getItem(HIGHSCORE_KEY) || '{}');
    highscoreData = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) { highscoreData = {}; }
  return highscoreData;
}
function saveHighscores() {
  try { localStorage.setItem(HIGHSCORE_KEY, JSON.stringify(loadHighscores())); } catch (e) { /* storage can be blocked */ }
}
function getHighscore(mapId, mode) {
  const all = loadHighscores();
  const m = all && all[mapId];
  const r = m && typeof m === 'object' ? m[mode] : null;
  return r && typeof r === 'object'
    ? { round: Math.max(0, Math.floor(Number(r.round) || 0)), score: Math.max(0, Math.floor(Number(r.score) || 0)) }
    : { round: 0, score: 0 };
}
function modeLabel(mode) {
  if (mode === 'endless') return 'ZOMBIE ENDLESS';
  if (mode === 'waves') return 'ZOMBIE WAVES';
  if (mode === 'nightmare') return 'NIGHTMARE';
  if (mode === 'gungame') return 'GUN GAME';
  if (mode === 'sandbox') return 'SANDBOX';
  if (mode === 'battlefield') return 'BATTLEFIELD';
  if (mode === 'multiplayer') return 'MULTIPLAYER';
  if (mode === 'ffa') return 'FREE-FOR-ALL';
  if (mode === 'domination') return 'DOMINATION';
  if (mode === 'hardpoint') return 'HARDPOINT';
  return 'CLASSIC';
}
function currentRoundReached() {
  if (gameMode === 'waves' || gameMode === 'nightmare') return Math.max(1, wave);
  if (gameMode === 'gungame') return Math.max(1, (gg.idx | 0) + 1);
  if (gameMode === 'endless') return Math.max(1, Math.floor(Math.max(0, endlessT) / 45) + 1);
  if (gameMode === 'battlefield') return Math.max(1, bf.blue | 0);
  if (gameMode === 'multiplayer') return Math.max(1, mp.myScore | 0);
  return 1;
}
function recordHighscore(mapId = currentMapId, mode = gameMode, round = currentRoundReached(), pts = score) {
  const safeMap = isMapId(mapId) ? mapId : 'compound';
  const safeMode = GAME_MODES[mode] ? mode : 'classic';
  const cur = getHighscore(safeMap, safeMode);
  const nr = Math.max(cur.round, Math.max(0, Math.floor(Number(round) || 0)));
  const ns = Math.max(cur.score, Math.max(0, Math.floor(Number(pts) || 0)));
  const changed = nr > cur.round || ns > cur.score;
  if (changed) {
    const all = loadHighscores();
    if (!all[safeMap] || typeof all[safeMap] !== 'object') all[safeMap] = {};
    all[safeMap][safeMode] = { round: nr, score: ns };
    saveHighscores();
  }
  return { round: nr, score: ns, isNew: changed, prevRound: cur.round, prevScore: cur.score };
}
function refreshLiveHighscore() {
  if (!started) return { round: 0, score: 0, isNew: false };
  return recordHighscore(currentMapId, gameMode, currentRoundReached(), score);
}
function getMapBestScore(mapId) {
  let bestRound = 0, bestScore = 0, roundMode = 'classic', scoreMode = 'classic';
  const normal = ['classic', 'endless', 'waves', 'nightmare'];
  const modes = mapId === 'battlefield' ? ['battlefield', ...normal, 'sandbox']
    : mapId === 'gungame' ? ['gungame', ...normal, 'sandbox']
    : [...normal, 'sandbox', ...(isVanguardMapAllowed(mapId) ? VANGUARD_MODE_IDS : [])];
  for (const mode of modes) {
    const r = getHighscore(mapId, mode);
    if (r.round > bestRound) { bestRound = r.round; roundMode = mode; }
    if (r.score > bestScore) { bestScore = r.score; scoreMode = mode; }
  }
  return { round: bestRound, score: bestScore, mode: bestScore > 0 ? scoreMode : roundMode };
}

const MAP_IDS = ['compound', 'outpost', ...EXTRA_MAP_IDS];
const MAP_INFO = {
  compound: {
    name: 'Sector 7', sub: 'SECTOR 7',
    lede: 'Step into the golden-hour compound as a special-forces operator. Pick guns with 1–5 and knives with 6–7, choose emotes with B, and train on the shooting range.',
    toast: 'Shooting range is on the right side of the compound. Press P for the map menu.',
  },
  outpost: {
    name: 'Dune Outpost', sub: 'DUNE OUTPOST', hostile: true,
    lede: 'Drop into the Dune Outpost at sunset. Six hostiles patrol the courtyard. Use cover, watch your health, and clear the fort.',
    toast: 'Hostiles patrol the outpost. Use cover, watch your health, and press P for the map menu.',
  },
  frost: {
    name: 'Frost Ridge', sub: 'FROST RIDGE', hostile: true,
    lede: 'Climb into Frost Ridge, a snowed-in mountain research base. Hostiles guard the lodge, the radar station and the watch platform.',
    toast: 'Hostiles hold Frost Ridge. Watch the open snow lanes and press P for the map menu.',
  },
  harbor: {
    name: 'Harbor Docks', sub: 'HARBOR DOCKS', hostile: true,
    lede: 'Slip into the Harbor Docks at night. Fight between container stacks, the gantry crane and the port control tower.',
    toast: 'Hostiles patrol the docks. Use the containers for cover and press P for the map menu.',
  },
  neon: {
    name: 'Neon District', sub: 'NEON DISTRICT', hostile: true,
    lede: 'Take the Neon District after dark. Hostiles move between parked cars and neon-lit shops in the city plaza.',
    toast: 'Hostiles hold the Neon District. Use the cars for cover and press P for the map menu.',
  },
  ruins: {
    name: 'Jungle Ruins', sub: 'JUNGLE RUINS', hostile: true,
    lede: 'Push into the Jungle Ruins. Hostiles guard the stepped temple, the old pillars and the overgrown shrines.',
    toast: 'Hostiles guard the ruins. Fight past the pillars and press P for the map menu.',
  },
  resoforge: {
    name: 'Resoforge Arena', sub: 'RESOFORGE ARENA', hostile: true,
    lede: 'Enter the Resoforge Arena, a neon-lit close-quarters warehouse by Space_One (ResoForge). Classic firefights and zombie modes all work here.',
    toast: 'RESOFORGE ARENA · Hostiles hold the warehouse lanes. Use crates and shelves for cover and press P for the map menu.',
  },
  industrial: {
    name: 'Industrial Zone', sub: 'INDUSTRIAL ZONE', hostile: true,
    lede: 'Drop into the Industrial Zone by novikto, a wide low-poly island factory complex. Fight through the yard, roads and workshops in Classic or zombie modes.',
    toast: 'INDUSTRIAL ZONE · Hostiles patrol the factory yard. Use the buildings for cover and press P for the map menu.',
  },
  tdm: {
    name: 'FPS TDM Arena', sub: 'FPS TDM ARENA', hostile: true,
    lede: 'Enter the FPS TDM Arena by Riyan, a brick-and-concrete team deathmatch map with tight lanes, a raised centre and two open ends. Play Classic or zombie modes.',
    toast: 'FPS TDM ARENA · Hostiles patrol the brick lanes. Use the pillars and crates for cover and press P for the map menu.',
  },
  gungame: {
    name: 'Gun Game Arena', sub: 'GUN GAME ARENA', hostile: true,
    lede: 'Gun Game Arena: a neon colosseum built for the 40-gun ladder. Open circular floor, ring cover, gun gates, floodlights and a central 40-gun score monument. Every kill gives you the next gun.',
    toast: 'GUN GAME ARENA · Every kill gives you the next gun. Clear all 40 guns to win. You have one life — no respawn.',
  },
  sandbox: {
    name: 'Sandbox Yard', sub: 'SANDBOX YARD', hostile: true,
    lede: 'Build your own match in the Sandbox Yard. Choose bots, difficulty, behaviour, weapons, speed, health, time of day, weather and training dummies right here, then deploy.',
    toast: 'Sandbox active. Press P for the map menu to change the setup.',
  },
  killhouse: {
    name: 'Killhouse Sector 7', sub: 'KILLHOUSE SECTOR 7', hostile: true,
    lede: 'Project Vanguard\'s Killhouse Sector 7, rebuilt as a 42 × 32 m three-lane arena. Fight through the central killhouse, crates and floodlights in any Crossplay mode.',
    toast: 'KILLHOUSE SECTOR 7 · Vanguard arena. Classic, Zombies, Gun Game, FFA, Domination, Hardpoint and more.',
  },
  battlefield: {
    name: 'Battlefield', sub: 'BATTLEFIELD', hostile: true,
    lede: 'Big open war map: hills, buildings, cover, three capture flags and guns to find. You start with a pistol. Pick up guns, hold flags and lead Blue team to 30 points.',
    toast: 'BATTLEFIELD · You start with a pistol. Find guns on crates and tables, capture flags A, B and C, first team to 30 wins.',
  },
  mikulandia: {
    name: 'Miku Landia', sub: 'MIKU LANDIA', hostile: true,
    lede: 'Miku Landia: a bright teal, pink and white world built around a big castle with towers, a gate, a courtyard and a palace hall. Giant twin-tails, music notes, stars, hearts, speakers and two stages fill the grounds.',
    toast: 'MIKU LANDIA · Hostiles guard the castle courtyard and the palace hall. Use the stages, speakers and gift boxes for cover.',
  },
};
const COMPOUND_ATMOSPHERE = {
  fog: { color: 0xd27c48, density: 0.0042 },
  sunIntensity: 3.65, sunColor: 0xffb066, skyExposure: 1.0, sky: 'sunset', ambient: 'dust', exposure: 1.12,
  hemi: { sky: 0x9fb7ff, ground: 0x5a3d2a, intensity: 0.66 },
  fill: { color: 0x7f9cff, intensity: 0.55 },
};

/* ------------------------------------------------------------------ */
/* Sandbox Yard options                                                */
/* ------------------------------------------------------------------ */
const SANDBOX_DEFAULTS = {
  bots: 6, difficulty: 'normal', behaviour: 'patrol', botWeapon: 'mixed',
  loadout: 'all', speed: 100, health: 100, botsRespawn: true,
  timeOfDay: 'day', weather: 'clear', dummies: 4, lowGravity: false, infiniteAmmo: false,
};
const SANDBOX_DIFF = {
  easy: { acc: 0.55, dmg: 0.55, react: 1.55, fire: 1.45, speed: 0.82, hp: 70, sight: 21 },
  normal: { acc: 1.0, dmg: 1.0, react: 1.0, fire: 1.0, speed: 1.0, hp: 100, sight: 28 },
  hard: { acc: 1.42, dmg: 1.45, react: 0.62, fire: 0.7, speed: 1.2, hp: 150, sight: 36 },
};
const SANDBOX_BOT_GUNS = { rifle: 0, smg: 2, shotgun: 3, sniper: 4 };
const SANDBOX_GUN_TUNE = {
  m4: { acc: 1.0, dmg: 1.0, burst: [2, 3], gap: 1.0, sound: 'm4' },
  ak: { acc: 0.92, dmg: 1.15, burst: [2, 3], gap: 1.05, sound: 'ak' },
  mp5: { acc: 0.85, dmg: 0.72, burst: [3, 4], gap: 0.82, sound: 'mp5' },
  spas: { acc: 0.7, dmg: 1.9, burst: [1, 1], gap: 1.55, sound: 'spas' },
  sniper: { acc: 1.3, dmg: 2.4, burst: [1, 1], gap: 2.0, sound: 'sniper' },
};
const SANDBOX_LOADOUTS = {
  all: [0, 1, 2, 3, 4, 5, 6],
  rifle: [0, 5], smg: [2, 6], shotgun: [3, 5], sniper: [4, 6], knives: [5, 6],
};
const SANDBOX_DUMMY_SPOTS = [
  [-9, -12], [-3, -12], [3, -12], [9, -12],
  [-9, -17], [-3, -17], [3, -17], [9, -17],
  [-9, -22], [-3, -22], [3, -22], [9, -22],
];
const SANDBOX_TIMES = {
  dawn: {
    sky: 'dawn', sunDir: [-0.62, 0.28, 0.5], sunIntensity: 2.5, sunColor: 0xffc098, skyExposure: 1.0, exposure: 1.08,
    fog: { color: 0xc9957c, density: 0.0052 }, hemi: { sky: 0xb2b8e2, ground: 0x5c4438, intensity: 0.62 }, fill: { color: 0x8a9cff, intensity: 0.42 },
  },
  day: {
    sky: 'day', sunDir: [-0.42, 0.72, 0.42], sunIntensity: 3.3, sunColor: 0xffedc9, skyExposure: 1.0, exposure: 1.04,
    fog: { color: 0xc2cedb, density: 0.0032 }, hemi: { sky: 0xbcd2f4, ground: 0x6b5c4a, intensity: 0.94 }, fill: { color: 0x9fb8ff, intensity: 0.52 },
  },
  sunset: {
    sky: 'sunset', sunDir: [-42, 36, 34], sunIntensity: 3.45, sunColor: 0xffb066, skyExposure: 1.0, exposure: 1.06,
    fog: { color: 0xd27c48, density: 0.005 }, hemi: { sky: 0x9fb7ff, ground: 0x5a3d2a, intensity: 0.6 }, fill: { color: 0x7f9cff, intensity: 0.55 },
  },
  night: {
    sky: 'night', sunDir: [-0.38, 0.6, 0.5], sunIntensity: 1.15, sunColor: 0xa8bcff, skyExposure: 1.0, exposure: 1.16,
    fog: { color: 0x0d1422, density: 0.0064 }, hemi: { sky: 0x3e5388, ground: 0x1a1e26, intensity: 0.6 }, fill: { color: 0x5f78c0, intensity: 0.38 },
  },
};
let sandbox = { ...SANDBOX_DEFAULTS };
let sandboxKills = 0;
let sandboxDeaths = 0;
let sandboxTotal = 0;
let sandboxDummyKills = 0;

function normalizeSandbox(raw) {
  const s = { ...SANDBOX_DEFAULTS, ...(raw || {}) };
  s.bots = THREE.MathUtils.clamp(Math.round(Number(s.bots) || 0), 0, 20);
  s.difficulty = SANDBOX_DIFF[s.difficulty] ? s.difficulty : 'normal';
  s.behaviour = ['patrol', 'hold', 'rush', 'mixed', 'passive'].includes(s.behaviour) ? s.behaviour : 'patrol';
  s.botWeapon = ['mixed', 'rifle', 'smg', 'shotgun', 'sniper'].includes(s.botWeapon) ? s.botWeapon : 'mixed';
  s.loadout = SANDBOX_LOADOUTS[s.loadout] ? s.loadout : 'all';
  s.speed = THREE.MathUtils.clamp(Math.round(Number(s.speed) || 100), 50, 200);
  s.health = THREE.MathUtils.clamp(Math.round(Number(s.health) || 100), 25, 300);
  s.botsRespawn = s.botsRespawn !== false;
  s.timeOfDay = SANDBOX_TIMES[s.timeOfDay] ? s.timeOfDay : 'day';
  s.weather = ['clear', 'rain', 'snow', 'fog'].includes(s.weather) ? s.weather : 'clear';
  s.dummies = THREE.MathUtils.clamp(Math.round(Number(s.dummies) || 0), 0, 12);
  s.lowGravity = !!s.lowGravity;
  s.infiniteAmmo = !!s.infiniteAmmo;
  return s;
}
function loadSandboxConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem('nightfall_sandbox_v1') || 'null');
    if (raw && typeof raw === 'object') sandbox = normalizeSandbox(raw);
  } catch (e) { /* keep defaults */ }
}
function saveSandboxConfig() {
  try { localStorage.setItem('nightfall_sandbox_v1', JSON.stringify(sandbox)); } catch (e) { /* ignore */ }
}
loadSandboxConfig();

/* ------------------------------------------------------------------ */
/* Game modes: Classic, Zombie Endless, Zombie Waves, Nightmare        */
/* ------------------------------------------------------------------ */
const GAME_MODES = { classic: true, endless: true, waves: true, nightmare: true, gungame: true, battlefield: true, multiplayer: true, ffa: true, domination: true, hardpoint: true };
const VANGUARD_MODES_SET = new Set(VANGUARD_MODE_IDS);
function isVanguardMode(mode = gameMode) { return VANGUARD_MODES_SET.has(mode); }
function isVanguardMapAllowed(id) { return id !== 'gungame' && id !== 'sandbox'; }
const MODE_KEY = 'nightfall_mode_v1';
let gameMode = 'classic';
let lastSpMode = 'classic';
try {
  const savedMode = localStorage.getItem(MODE_KEY);
  // Multiplayer and Battlefield are separate menu entries, not saved single-player modes.
  if (savedMode && GAME_MODES[savedMode] && savedMode !== 'multiplayer' && savedMode !== 'battlefield') { gameMode = savedMode; lastSpMode = savedMode; }
} catch (e) { /* ignore */ }
function saveGameMode() {
  if (gameMode !== 'multiplayer' && gameMode !== 'battlefield') lastSpMode = gameMode;
  try { localStorage.setItem(MODE_KEY, lastSpMode); } catch (e) { /* ignore */ }
}
function isZombieMode() { return gameMode === 'endless' || gameMode === 'waves' || gameMode === 'nightmare' || gameMode === 'gungame'; }
function isVanguardRespawnMode() { return isVanguardMode(); }
function isMultiplayer() { return gameMode === 'multiplayer'; }
let currentMapSpawns = [];
let zombieSerial = 0;
let zombieKills = 0;
let wave = 0, waveTotal = 0, waveSpawned = 0, waveKilled = 0, waveHp = 70, waveDmg = 7, waveSpeed = 1.15, waveMaxAlive = 5;
let waveBreak = 0, waveSpawnT = 0, waveActive = false;
let endlessT = 0, endlessNext = 0;

function modeNoteText() {
  if (gameMode === 'classic') return '';
  if (gameMode === 'battlefield') return 'BATTLEFIELD: Blue team (you and friendly bots) vs Red team (enemy bots) on a big open war map. You start with a pistol only. Find guns on crates and tables, capture flags A, B and C, and be the first team to reach 30 points. Kills give 1 point, a captured flag gives 2, and each flag you hold gives 1 point every 6 seconds.';
  if (gameMode === 'multiplayer') return 'MULTIPLAYER (1 VS 1): Two real players only, no bots. Pick a map, then CREATE ROOM and share the 5-letter code, or type your friend\'s code and JOIN ROOM. Classic rules, first person only. One life each — no respawn — and the first kill wins.';
  if (gameMode === 'ffa') return 'FREE-FOR-ALL (VANGUARD): 7 hostile bots, instant respawn and first to 30 kills. Your loadout attachments, perks, recoil, wall penetration, killstreaks (F1–F4) and field upgrade (Q) are active. Kills build XP for Nyan_Cat.';
  if (gameMode === 'domination') return 'DOMINATION (VANGUARD): Capture and hold zones A, B and C. Stand in a zone to capture it; each held zone scores every 3 seconds, and the first team to 200 points wins. Attachments, perks, killstreaks (F1–F4) and field upgrade (Q) are active.';
  if (gameMode === 'hardpoint') return 'HARDPOINT (VANGUARD): One hill is active at a time and moves every 45 seconds. Hold the hill to score each second; first team to 200 points wins. Attachments, perks, killstreaks (F1–F4) and field upgrade (Q) are active.';
  if (gameMode === 'gungame') return 'GUN GAME: Every kill gives you the next gun, from pistols to sniper rifles. Clear all 40 guns to win. This mode uses its own Gun Game Arena map. Zombies keep coming — and you have one life, so a single death ends the run.';
  const head = gameMode === 'nightmare' ? 'NIGHTMARE' : gameMode === 'endless' ? 'ZOMBIE ENDLESS' : 'ZOMBIE WAVES';
  let tail;
  if (gameMode === 'endless') tail = 'Zombies keep coming and get stronger over time. How long can you last?';
  else if (gameMode === 'nightmare') tail = 'Every round adds more and stronger zombies. They hit hard, so keep moving and aim for heads.';
  else tail = 'Each round adds more and slightly stronger zombies. Round 1 is easy, then it builds up.';
  return `${head}: ${tail} Zombies chase you and hit in melee only. Headshots deal extra damage. Monsters: the big yellow one is slow but deals 2x damage; the purple one moves at normal speed and explodes on touch or death (40 damage, or 30 if you are under 40 HP); the small orange-red one is fast with normal damage. Zombie modes work on every map.`;
}
function updateModeUi() {
  const mpNow = isMultiplayer();
  const onGgMap = selectedMapId === 'gungame' && !mpNow;
  const onBfMap = selectedMapId === 'battlefield' && !mpNow;
  const onSandboxMap = selectedMapId === 'sandbox' && !mpNow;
  // Battlefield mode exists only on the Battlefield map. If an old saved state or a
  // direct call asks for Battlefield on another map, fall back to Classic on that map.
  if (gameMode === 'battlefield' && !onBfMap && !mpNow) {
    gameMode = 'classic';
    lastSpMode = 'classic';
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  // Vanguard modes use the respawn arena maps, not Gun Game Arena or Sandbox Yard.
  if (isVanguardMode() && !isVanguardMapAllowed(selectedMapId) && !mpNow) {
    gameMode = 'classic';
    lastSpMode = 'classic';
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  const vanguardOk = !mpNow && !onGgMap && isVanguardMapAllowed(selectedMapId);
  for (const c of modeCards) {
    const m = c.dataset.mode;
    const isVgCard = VANGUARD_MODES_SET.has(m);
    // Crossplay: every mode fits every map. Gun Game Arena keeps Gun Game; Battlefield keeps its flag mode plus all mixed modes.
    const show = onGgMap ? m === 'gungame' : (m !== 'gungame' && !(m === 'battlefield' && !onBfMap) && (!isVgCard || vanguardOk));
    c.classList.toggle('hidden', !show);
    c.classList.toggle('active', show && m === gameMode);
  }
  if (modeTitleEl) modeTitleEl.textContent = onGgMap ? 'GUN GAME ARENA MODE' : selectedMapId === 'battlefield' ? 'BATTLEFIELD GAME MODE' : 'CHOOSE A GAME MODE';
  if (modeNote) {
    const base = modeNoteText();
    const safeMap = isMapId(selectedMapId) ? selectedMapId : 'compound';
    const rec = getHighscore(safeMap, gameMode);
    const mapName = (MAP_INFO[safeMap] || MAP_INFO.compound).name.toUpperCase();
    const recLine = `HIGHSCORE · ${mapName} · ${modeLabel(gameMode)} — BEST ROUND ${rec.round} · BEST SCORE ${rec.score}`;
    modeNote.textContent = base ? `${base} ${recLine}` : recLine;
  }
  document.body.classList.toggle('mode-zombie', isZombieMode());
  document.body.classList.toggle('gungame', gameMode === 'gungame');
  document.body.classList.toggle('mode-battlefield', gameMode === 'battlefield');
  document.body.classList.toggle('mode-mp', gameMode === 'multiplayer');
  document.body.classList.toggle('mode-vanguard', isVanguardMode());
  if (gameMode !== 'gungame' && gameMode !== 'battlefield' && gameMode !== 'multiplayer' && ggWinOpen) hideGunGameWin();
  if (gameMode !== 'battlefield' && bf.wonOpen) { bf.wonOpen = false; hideGunGameWin(); }
  if (mpEls.panel) mpEls.panel.classList.toggle('hidden', gameMode !== 'multiplayer');
  if (mpEls.mapName) mpEls.mapName.textContent = (MAP_INFO[isMapId(selectedMapId) ? selectedMapId : 'compound'] || MAP_INFO.compound).name.toUpperCase();
  if (gameMode !== 'multiplayer') {
    if (mp.net || mp.active || mp.wonOpen) mpCloseAll();
    if (ggWinMenuBtn && ggWinMenuBtn.textContent !== 'CHANGE MODE / MAP') ggWinMenuBtn.textContent = 'CHANGE MODE / MAP';
  }
  updateEnterLabel();
}
function waveParams(n) {
  if (gameMode === 'nightmare') {
    return {
      count: 4 + Math.ceil(n * 1.1),
      hp: Math.round(95 * (1 + 0.22 * (n - 1))),
      dmg: +(11 + 1.3 * (n - 1)).toFixed(1),
      speed: Math.min(2.35, 1.28 + 0.045 * (n - 1)),
      maxAlive: Math.min(12, 5 + Math.floor(n / 2)),
    };
  }
  return {
    count: 3 + n,
    hp: Math.round(70 * (1 + 0.13 * (n - 1))),
    dmg: +(7 + 0.7 * (n - 1)).toFixed(1),
    speed: Math.min(2.1, 1.15 + 0.03 * (n - 1)),
    maxAlive: Math.min(10, 4 + Math.floor((n + 1) / 2)),
  };
}

function isSandboxMap() { return currentMapId === 'sandbox'; }
function sandboxLoadoutAllowed(i) {
  if (!isSandboxMap() || isMultiplayer()) return true;
  return (SANDBOX_LOADOUTS[sandbox.loadout] || SANDBOX_LOADOUTS.all).includes(i);
}
function pickBotGunIndex() {
  if (sandbox.botWeapon === 'mixed') {
    const pool = [0, 1, 2, 3, 4];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  return SANDBOX_BOT_GUNS[sandbox.botWeapon] ?? 1;
}
function sandboxSummaryText() {
  const parts = [];
  if (sandbox.bots === 0) parts.push('NO BOTS');
  else parts.push(`${sandbox.bots} ${sandbox.difficulty.toUpperCase()} BOT${sandbox.bots > 1 ? 'S' : ''} (${sandbox.behaviour.toUpperCase()})`);
  if (sandbox.dummies > 0) parts.push(`${sandbox.dummies} DUMMIES`);
  parts.push(sandbox.timeOfDay.toUpperCase(), sandbox.weather.toUpperCase());
  if (sandbox.lowGravity) parts.push('LOW GRAVITY');
  if (sandbox.infiniteAmmo) parts.push('INFINITE AMMO');
  return parts.join(' · ');
}
function sandboxAtmosphere() {
  const t = SANDBOX_TIMES[sandbox.timeOfDay] || SANDBOX_TIMES.day;
  const w = sandbox.weather;
  const atm = { ...t, fog: { ...t.fog }, hemi: { ...t.hemi }, fill: { ...t.fill } };
  if (w === 'rain') {
    atm.fog.density = t.fog.density * 1.5;
    atm.fog.color = 0x3c4858;
    atm.sunIntensity = t.sunIntensity * 0.6;
    atm.hemi.intensity = t.hemi.intensity * 0.85;
    atm.exposure = t.exposure + 0.05;
  } else if (w === 'snow') {
    atm.fog.density = t.fog.density * 1.35;
    atm.fog.color = 0xc8d2de;
    atm.sunIntensity = t.sunIntensity * 0.72;
    atm.hemi.intensity = Math.max(0.7, t.hemi.intensity);
  } else if (w === 'fog') {
    atm.fog.density = t.fog.density * 3.0;
    atm.fog.color = 0x9aa6b4;
    atm.sunIntensity = t.sunIntensity * 0.6;
  }
  atm.ambient = w === 'rain' ? 'rain' : w === 'snow' ? 'snow' : (w === 'fog' ? 'dust' : (sandbox.timeOfDay === 'night' ? 'fireflies' : 'dust'));
  return atm;
}
function updateWeaponLockUi() {
  const bfMode = gameMode === 'battlefield';
  const allowed = isSandboxMap() && !isMultiplayer() ? (SANDBOX_LOADOUTS[sandbox.loadout] || SANDBOX_LOADOUTS.all) : null;
  for (const b of document.querySelectorAll('#weaponSlots .wslot')) {
    const i = Number(b.dataset.slot);
    const locked = bfMode ? (i > 1 || (i === 1 && bf.carried[1] < 0)) : (!!allowed && !allowed.includes(i));
    b.classList.toggle('locked', locked);
  }
}
function spawnSandboxDummies() {
  const spots = SANDBOX_DUMMY_SPOTS.slice(0, sandbox.dummies);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.5, metalness: 0.7 });
  const basePostGeo = new THREE.CylinderGeometry(0.36, 0.42, 0.1, 12);
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.9, 8);
  const chestGeo = new THREE.BoxGeometry(0.56, 0.72, 0.26);
  const stripeGeo = new THREE.BoxGeometry(0.58, 0.12, 0.28);
  const headGeo = new THREE.SphereGeometry(0.19, 12, 10);
  const chestMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c4, roughness: 0.8 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xff8a3a, roughness: 0.6, emissive: 0xff6a20, emissiveIntensity: 0.35 });
  for (const [x, z] of spots) {
    const gy = groundHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, gy, z);
    const pivot = new THREE.Group();
    group.add(pivot);
    const base = new THREE.Mesh(basePostGeo, postMat); base.position.y = 0.05; pivot.add(base);
    const post = new THREE.Mesh(postGeo, postMat); post.position.y = 0.5; pivot.add(post);
    const chest = new THREE.Mesh(chestGeo, chestMat); chest.position.y = 1.08; pivot.add(chest);
    const stripe = new THREE.Mesh(stripeGeo, headMat); stripe.position.y = 1.2; pivot.add(stripe);
    const head = new THREE.Mesh(headGeo, headMat); head.position.y = 1.62; pivot.add(head);
    for (const mesh of [base, post, chest, stripe, head]) { mesh.castShadow = true; mesh.receiveShadow = true; }
    scene.add(group);
    targets.push({
      group, pivot, plate: head, faceMat: headMat.clone(), x, z,
      pos: new THREE.Vector3(x, gy + 1.15, z), radius: 0.42, hp: 70, maxHp: 70,
      down: false, respawn: 0, flash: 0, fall: 0, yaw: 0, range: false, dummy: true, respawnTime: 4.0,
    });
  }
}
function setupSandbox(m) {
  sandboxKills = 0;
  sandboxDeaths = 0;
  sandboxDummyKills = 0;
  sandboxTotal = sandbox.bots;
  for (let i = 0; i < ammo.length; i++) {
    const d = ALL_WEAPON_DEFS[i];
    ammo[i].mag = d.magSize || 0;
    ammo[i].reserve = d.reserve || 0;
  }
  const allowed = SANDBOX_LOADOUTS[sandbox.loadout] || SANDBOX_LOADOUTS.all;
  if (!allowed.includes(weapon.index)) selectWeapon(allowed[0]);
  else updateWeaponModels();
  spawnSandboxDummies();
  if (isZombieMode()) {
    if (gameMode === 'gungame') setupGunGame({ enemySpawns: currentMapSpawns });
    else setupZombieMode();
    return;
  }
  if (sandbox.bots > 0) setupEnemies((m.enemySpawns || []).slice(0, sandbox.bots), true);
}

// Miku Landia is tied to Miku: it is usable only while Miku is unlocked and equipped.
function isMikuEquipped() { return mikuUnlocked && charChoice === 'miku'; }
function isMapId(id) {
  // Miku Landia only counts as a map while Miku is equipped.
  if (id === 'mikulandia' && !isMikuEquipped()) return false;
  return MAP_IDS.includes(id);
}
// Show the Miku Landia card only while Miku is equipped; switch away from it when she is not.
function updateMikuMapUi() {
  const card = mapCards.find((c) => c.dataset.map === 'mikulandia');
  const canUse = isMikuEquipped();
  if (card) card.hidden = !canUse;
  if (!canUse && selectedMapId === 'mikulandia') {
    selectedMapId = 'compound';
    return true;
  }
  return false;
}
function mapInfo(id) {
  return MAP_INFO[id] || MAP_INFO.compound;
}
function ensureMap2() {
  if (!map2Assets) map2Assets = buildOutpost();
  return map2Assets;
}
function ensureExtraMap(id) {
  if (!extraMapAssets.has(id)) extraMapAssets.set(id, IMPORTED_MAP_IDS.includes(id) ? buildImportedMap(id) : buildExtraMap(id));
  return extraMapAssets.get(id);
}
function applyMapRandomUi() {
  // Random deploy is a single-player option. In a 1v1 room the picked map is always used.
  const on = !!settings.randomize && !isMultiplayer();
  if (mapPickerEl) mapPickerEl.classList.toggle('random-on', on);
  if (mapRandomNote) mapRandomNote.classList.toggle('hidden', !on);
  for (const c of mapCards) c.classList.toggle('active', !on && c.dataset.map === selectedMapId);
}
function updateMapUi() {
  updateMikuMapUi();
  const ggCard = mapCards.find((c) => c.dataset.map === 'gungame');
  const bfCard = mapCards.find((c) => c.dataset.map === 'battlefield');
  const mpNow = gameMode === 'multiplayer';
  if (ggCard) ggCard.hidden = mpNow;
  if (bfCard) bfCard.hidden = mpNow;
  if (mpNow && (selectedMapId === 'gungame' || selectedMapId === 'battlefield')) selectedMapId = 'compound';
  if (!mpNow) {
    if (selectedMapId === 'gungame') gameMode = 'gungame';
    else if (gameMode === 'battlefield' && selectedMapId !== 'battlefield') {
      gameMode = 'classic';
      lastSpMode = 'classic';
      try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
    }
  }
  if (spRecordLine) {
    const safeMap = isMapId(selectedMapId) ? selectedMapId : 'compound';
    const best = getMapBestScore(safeMap);
    const nm = (MAP_INFO[safeMap] || MAP_INFO.compound).name.toUpperCase();
    spRecordLine.textContent = (best.round > 0 || best.score > 0)
      ? `BEST ON ${nm} · ROUND ${best.round} · SCORE ${best.score} (${modeLabel(best.mode)})`
      : `BEST ON ${nm} · NO RECORD YET — SET THE FIRST HIGHSCORE`;
  }
  if (overlayBg) {
    for (const id of MAP_IDS) if (id !== 'compound') overlayBg.classList.remove(`map-${id}`);
    if (selectedMapId !== 'compound') overlayBg.classList.add(`map-${selectedMapId}`);
  }
  if (ledeEl) ledeEl.textContent = mapInfo(selectedMapId).lede;
  updateModeUi();
  if (missionChip) missionChip.dataset.map = currentMapId;
  if (brandSub) brandSub.textContent = `${mapInfo(currentMapId).sub} · HP ${Math.ceil(player.hp)}`;
  if (sandboxPanel) sandboxPanel.classList.toggle('hidden', selectedMapId !== 'sandbox');
  if (selectedMapId === 'sandbox') updateSandboxPanel();
  applyMapRandomUi();
  updateWeaponLockUi();
  updateEnterLabel();
}
function applyMapAtmosphere(m) {
  scene.fog.color.setHex(m.fog.color);
  scene.fog.density = m.fog.density;
  sun.intensity = m.sunIntensity;
  sun.color.setHex(m.sunColor || 0xffb066);
  if (m.sunDir) sunDir.fromArray(m.sunDir).normalize();
  else sunDir.set(-42, 36, 34).normalize();
  skyUniforms.uSunDir.value.copy(sunDir);
  const h = m.hemi || COMPOUND_ATMOSPHERE.hemi;
  hemi.color.setHex(h.sky);
  hemi.groundColor.setHex(h.ground);
  hemi.intensity = h.intensity;
  const f = m.fill || COMPOUND_ATMOSPHERE.fill;
  fill.color.setHex(f.color);
  fill.intensity = f.intensity;
  skyUniforms.uExposure.value = m.skyExposure || 1.0;
  renderer.toneMappingExposure = m.exposure || 1.06;
  applySkyPreset(m.sky || 'sunset');
  setAmbient(m.ambient || 'dust');
}
function shuffleSpawns(spawns) {
  const list = spawns.map((s) => ({
    ...s,
    patrol: Math.random() < 0.5 ? s.patrol.map((p) => [...p]).reverse() : s.patrol.map((p) => [...p]),
  }));
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Remove every combat effect from the old match: tracers, bullet holes, sparks,
// shell casings, smoke puffs, muzzle flash and pending multiplayer shots.
function clearCombatEffects() {
  for (const tr of tracers) {
    tr.t = 0;
    tr.mesh.visible = false;
    if (tr.mesh.material) tr.mesh.material.opacity = 0;
  }
  for (const d of decals) d.visible = false;
  for (const s of sparks) {
    s.life = 0;
    s.mesh.visible = false;
    if (s.mesh.material) s.mesh.material.opacity = 0;
  }
  for (const s of shells) {
    s.life = 0;
    s.mesh.visible = false;
  }
  for (const p of puffs) {
    p.life = 0;
    p.sprite.visible = false;
    if (p.sprite.material) p.sprite.material.opacity = 0;
  }
  for (const b of blasts) {
    b.life = 0;
    b.mesh.visible = false;
    if (b.mesh.material) b.mesh.material.opacity = 0;
  }
  decalIdx = 0; sparkIdx = 0; shellIdx = 0; puffIdx = 0; blastIdx = 0;
  if (activeFlash) { activeFlash.visible = false; activeFlash = null; }
  flashT = 0;
  if (muzzleLight) muzzleLight.intensity = 0;
  if (mp && Array.isArray(mp.pellets)) mp.pellets.length = 0;
  hitMarkerT = 0;
  if (hitMarkerEl) hitMarkerEl.classList.remove('on', 'head', 'kill');
}

// Reset every value that belongs to one match. Called at the start of loadMap so
// no score, wave, timer, weapon or overlay from the old mode can leak into the new one.
function resetMatchState() {
  clearCombatEffects();
  hideGunGameWin();
  ggWinOpen = false;
  document.body.classList.remove('gg-won');
  resetScore();
  resetGunGameRun();
  rangeScore = 0;
  rangeHits = 0;
  rangeShots = 0;
  sandboxKills = 0;
  sandboxDeaths = 0;
  sandboxDummyKills = 0;
  sandboxTotal = 0;
  zombieKills = 0;
  zombieSerial = 0;
  zombieKindSerial = 0;
  wave = 0; waveTotal = 0; waveSpawned = 0; waveKilled = 0;
  waveHp = 70; waveDmg = 7; waveSpeed = 1.15; waveMaxAlive = 5;
  waveBreak = 0; waveSpawnT = 0; waveActive = false;
  endlessT = 0; endlessNext = 0;
  hits = 0;
  scorePopT = 0;
  damageFlash = 0;
  emote = null;
  if (emoteMenuOpen) closeEmoteMenu(false);
  // Fresh loadout: M4A1 with full ammo. Mode setup can pick a different start gun.
  for (let i = 0; i < ALL_WEAPON_DEFS.length; i++) {
    const d = ALL_WEAPON_DEFS[i];
    if (!ammo[i]) continue;
    ammo[i].mag = d.magSize || 0;
    ammo[i].reserve = d.reserve || 0;
  }
  weapon.index = 0;
  weapon.reloading = 0;
  weapon.autoReloadAt = 0;
  weapon.cooldown = 0;
  weapon.drawT = 0;
  weapon.ads = 0;
  weapon.kick = 0;
  weapon.swing = 0;
  weapon.burst = 0;
  weapon.cycle = 0;
  weapon.drawn = true;
  updateWeaponModels();
}

function clearMapContent() {
  mpClearRemote();
  bfClear();
  clearVanguardZones();
  if (vanguard) vanguard.finishMode();
  removeSupplyDrop();
  clearCombatEffects();
  currentMapSpawns = [];
  if (mapRoot && mapRoot.parent) mapRoot.parent.remove(mapRoot);
  if (enemyRoot) { scene.remove(enemyRoot); enemyRoot = null; }
  for (const e of enemies) {
    if (e.bar && e.bar.group.parent) e.bar.group.parent.remove(e.bar.group);
    if (e.flashSprite && e.flashSprite.parent) e.flashSprite.parent.remove(e.flashSprite);
    if (e.mixer) e.mixer.stopAllAction();
  }
  enemies.length = 0;
  for (const t of targets) {
    if (t.group && t.group.parent) t.group.parent.remove(t.group);
  }
  targets.length = 0;
  if (rangeRoot) { scene.remove(rangeRoot); rangeRoot = null; }
  rangeBoard = null;
  for (const l of mapLights) scene.remove(l);
  mapLights.length = 0;
  collisionMeshes.length = 0;
  mapRoot = null;
  collisionRoot = null;
}

function loadMap(id) {
  if (vanguard) vanguard.finishMode();
  // Vanguard modes use respawn arena maps. Battlefield, Gun Game Arena and Sandbox Yard fall back to Classic.
  if (isVanguardMode() && !isVanguardMapAllowed(id) && gameMode !== 'multiplayer') {
    gameMode = 'classic';
    lastSpMode = 'classic';
    selectedMapId = isMapId(id) ? id : 'compound';
    id = selectedMapId;
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  // Battlefield mode runs only on the Battlefield map; the map itself also hosts every Crossplay mode.
  if (gameMode === 'battlefield' && id !== 'battlefield') {
    gameMode = 'classic';
    lastSpMode = 'classic';
    selectedMapId = isMapId(id) ? id : 'compound';
    id = selectedMapId;
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  if (gameMode === 'gungame') { id = 'gungame'; selectedMapId = 'gungame'; }
  if (!isMapId(id)) id = 'compound';
  // Fully clear the old match first: enemies, pickups, effects, score, waves and timers.
  resetMatchState();
  clearMapContent();
  currentMapId = id;
  if (currentMapId === 'compound') {
    const a = map1Assets;
    mapRoot = a.mapGltf.scene;
    scene.add(mapRoot);
    collisionRoot = a.collisionGltf.scene;
    for (const mesh of map1CollisionMeshes) collisionMeshes.push(mesh);
    applyMapAtmosphere(COMPOUND_ATMOSPHERE);
    setupGrid(a.gridData);
    setupTargets();
    setupRange();
    if (isZombieMode()) {
      currentMapSpawns = buildZombieSpawns([]);
      if (gameMode === 'gungame') setupGunGame({ enemySpawns: currentMapSpawns });
      else setupZombieMode();
    }
  } else {
    const m = currentMapId === 'outpost' ? ensureMap2() : ensureExtraMap(currentMapId);
    mapRoot = m.group;
    scene.add(mapRoot);
    collisionMeshes.push(m.collisionMesh);
    for (const l of m.lights) {
      const pl = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
      pl.position.set(l.x, l.y, l.z);
      scene.add(pl);
      mapLights.push(pl);
    }
    setupGrid(m.grid);
    // Zombie modes only use spawn points inside the map border and on free ground.
    // Battlefield has no enemySpawns; use its team base spawns and scanned free spots.
    if (isZombieMode()) {
      const pref = [...(m.enemySpawns || []), ...(m.blueSpawns || []), ...(m.redSpawns || [])];
      currentMapSpawns = buildZombieSpawns(pref);
    } else {
      currentMapSpawns = (m.enemySpawns || []).map((s) => ({ ...s, patrol: (s.patrol || [[s.x, s.z]]).map((p) => [...p]) }));
    }
    if (gameMode === 'multiplayer') {
      // 1v1: no bots, no flags, no pickups. Just the map and the two players.
      applyMapAtmosphere(m);
    } else if (currentMapId === 'battlefield') {
      applyMapAtmosphere(m);
      if (isZombieMode()) {
        if (gameMode === 'gungame') setupGunGame({ enemySpawns: currentMapSpawns });
        else setupZombieMode();
      } else if (gameMode === 'battlefield') {
        setupBattlefield(m);
      } else if (currentMapSpawns.length) {
        setupEnemies(currentMapSpawns.slice(0, 6));
      }
    } else if (currentMapId === 'sandbox') {
      applyMapAtmosphere(sandboxAtmosphere());
      setupSandbox(m);
    } else {
      applyMapAtmosphere(m);
      if (isZombieMode()) {
        if (gameMode === 'gungame') setupGunGame({ enemySpawns: currentMapSpawns });
        else setupZombieMode();
      } else {
        const count = m.enemyCount || 6;
        let spawns = m.enemySpawns || [];
        if (settings.randomize) spawns = shuffleSpawns(spawns);
        if (spawns.length) setupEnemies(spawns.slice(0, count));
      }
    }
  }
  if (isVanguardMode()) setupVanguardMatch();
  else if (vanguard && !isMultiplayer()) setupCrossplayLayer();
  player.maxHp = currentMapId === 'sandbox' && !isMultiplayer() ? sandbox.health : 100;
  player.hp = player.maxHp;
  player.lastDamage = -10;
  player.downT = 0;
  damageFlash = 0;
  document.body.classList.remove('down');
  updateMapUi();
  resetPlayer();
  if (renderer) renderer.compile(scene, camera);
}

function addGridBlock(x, z, w, d, top) {
  if (!grid) return;
  const ix0 = Math.max(0, Math.floor((x - w / 2 - grid.x0) / grid.cell));
  const ix1 = Math.min(grid.nx - 1, Math.floor((x + w / 2 - grid.x0) / grid.cell));
  const iy0 = Math.max(0, Math.floor((-z - d / 2 - grid.y0) / grid.cell));
  const iy1 = Math.min(grid.ny - 1, Math.floor((-z + d / 2 - grid.y0) / grid.cell));
  for (let iy = iy0; iy <= iy1; iy++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const idx = iy * grid.nx + ix;
      if (top > topH[idx]) topH[idx] = top;
      if (top > 0.3) blocked[idx] = 1;
    }
  }
}

function drawRangeBoard() {
  if (!rangeBoard) return;
  const { ctx, canvas, tex } = rangeBoard;
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#1a120d'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#ff9a45'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = '#ffb257'; ctx.font = '800 42px Inter, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('SHOOTING RANGE', w / 2, 46);
  ctx.fillStyle = '#fff0dc'; ctx.font = '800 62px Inter, Arial, sans-serif';
  ctx.fillText(`${rangeScore} PTS`, w / 2, 116);
  ctx.font = '600 28px Inter, Arial, sans-serif'; ctx.fillStyle = '#e8dcc9';
  const acc = rangeShots > 0 ? Math.round(Math.min(1, rangeHits / rangeShots) * 100) : 0;
  ctx.fillText(`HITS ${rangeHits} / SHOTS ${rangeShots}  ·  ACC ${acc}%`, w / 2, 186);
  ctx.fillStyle = '#b9ac97'; ctx.font = '600 21px Inter, Arial, sans-serif';
  ctx.fillText('5 steel targets · 4.5 m to 22.5 m', w / 2, 228);
  tex.needsUpdate = true;
}

function setupRange() {
  rangeRoot = new THREE.Group();
  rangeRoot.name = 'ShootingRange';
  scene.add(rangeRoot);
  const bx = 17.5, bz = 15.6;
  rangeBooth = { x: bx, z: bz };
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e4526, roughness: 0.82 });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x4a2d18, roughness: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.5, metalness: 0.7 });
  const addBox = (mat, w, h, d, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = true;
    m.receiveShadow = true;
    rangeRoot.add(m);
    return m;
  };
  // Counter, posts and canopy
  addBox(woodMat, 3.4, 0.9, 0.5, bx, 0.45, 15.2);
  addBox(woodDark, 3.6, 0.08, 0.62, bx, 0.94, 15.2);
  for (const sx of [-1.6, 1.6]) {
    addBox(woodDark, 0.12, 2.7, 0.12, bx + sx, 1.35, 15.45);
    addBox(woodDark, 0.12, 2.7, 0.12, bx + sx, 1.35, 14.9);
  }
  addBox(woodDark, 3.8, 0.1, 1.3, bx, 2.72, 15.2);
  // Scoreboard sign
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  rangeBoard = { canvas, ctx: canvas.getContext('2d'), tex };
  drawRangeBoard();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.position.set(bx, 3.55, 15.62);
  rangeRoot.add(sign);
  addBox(woodDark, 3.4, 0.12, 0.12, bx, 4.4, 15.66);
  for (const sx of [-1.55, 1.55]) addBox(woodDark, 0.1, 2.2, 0.1, bx + sx, 3.3, 15.66);
  // Ammo table
  addBox(woodMat, 1.2, 0.08, 0.6, bx - 1.0, 1.0, 15.2);
  addBox(metal, 0.3, 0.2, 0.2, bx - 1.2, 1.14, 15.2);
  addBox(metal, 0.3, 0.2, 0.2, bx - 0.8, 1.14, 15.2);
  // Backstop
  addBox(woodDark, 3.6, 2.4, 0.25, bx, 1.2, -8.4);
  addBox(woodMat, 3.6, 0.2, 0.4, bx, 2.5, -8.4);
  addGridBlock(bx, 15.2, 3.4, 0.5, 1.0);
  addGridBlock(bx, -8.4, 3.6, 0.25, 2.6);
  for (const sx of [-1.6, 1.6]) {
    addGridBlock(bx + sx, 15.45, 0.16, 0.16, 2.7);
    addGridBlock(bx + sx, 14.9, 0.16, 0.16, 2.7);
  }
  // Distance markers + steel targets
  const dists = [4.5, 9, 13.5, 18, 22.5];
  const plateGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.05, 24);
  const faceBase = new THREE.MeshStandardMaterial({ color: 0xff7a2f, roughness: 0.5, metalness: 0.3, emissive: 0xff5a22, emissiveIntensity: 0.15 });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.7 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x33373e, roughness: 0.55, metalness: 0.65 });
  for (let i = 0; i < dists.length; i++) {
    const z = 15.2 - dists[i];
    for (const sx of [-1.75, 1.75]) {
      addBox(woodDark, 0.08, 1.1, 0.08, bx + sx, 0.55, z);
      const c = document.createElement('canvas');
      c.width = 128; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#1b1410'; g.fillRect(0, 0, 128, 64);
      g.strokeStyle = '#ffb257'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 60);
      g.fillStyle = '#ffd699'; g.font = '700 34px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(`${dists[i]} m`, 64, 34);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), new THREE.MeshBasicMaterial({ map: t, toneMapped: false, side: THREE.DoubleSide }));
      plate.position.set(bx + sx, 1.2, z);
      rangeRoot.add(plate);
    }
    const gy = groundHeight(bx, z);
    const group = new THREE.Group();
    group.position.set(bx, gy, z);
    const pivot = new THREE.Group();
    group.add(pivot);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.6), postMat);
    base.position.y = 0.04; base.castShadow = true; pivot.add(base);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.08), postMat);
    post.position.y = 0.6; post.castShadow = true; pivot.add(post);
    const fm = faceBase.clone();
    const plate = new THREE.Mesh(plateGeo, [sideMat, fm, fm]);
    plate.rotation.x = Math.PI / 2; plate.position.y = 1.25; plate.castShadow = true; pivot.add(plate);
    rangeRoot.add(group);
    targets.push({
      group, pivot, plate, faceMat: fm, x: bx, z, pos: new THREE.Vector3(bx, gy + 1.25, z), radius: 0.36,
      hp: 1, maxHp: 1, down: false, respawn: 0, flash: 0, fall: 0, yaw: 0, range: true, points: 10 + i * 5, respawnTime: 1.8,
    });
    addGridBlock(bx, z, 0.5, 0.5, 1.4);
  }
}

/* ---------------- Enemies ---------------- */
const eV1 = new THREE.Vector3();
const eV2 = new THREE.Vector3();
const eV3 = new THREE.Vector3();

function makeEnemyBar() {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.1), new THREE.MeshBasicMaterial({ color: 0x120c0a, transparent: true, opacity: 0.78, depthWrite: false }));
  const fillGeo = new THREE.PlaneGeometry(0.7, 0.06).translate(0.35, 0, 0);
  const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ color: 0xff6a3a, depthWrite: false, toneMapped: false }));
  fill.position.set(-0.35, 0, 0.002);
  g.add(bg);
  g.add(fill);
  g.renderOrder = 12;
  g.visible = false;
  return { group: g, fill };
}

function playEnemyAction(e, name, fade = 0.2, once = false) {
  const next = e.actions[name];
  if (!next) return;
  if (e.current === name && !once) return;
  const prev = e.actions[e.current];
  next.reset();
  next.enabled = true;
  next.setEffectiveTimeScale(name === 'Walk' ? (e.zAnimMul || 1) : 1);
  next.setEffectiveWeight(1);
  if (once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
  else next.setLoop(THREE.LoopRepeat, Infinity);
  next.play();
  if (prev && prev !== next && prev.isRunning()) next.crossFadeFrom(prev, fade, false);
  e.current = name;
}

function setEnemyFlash(e, k) {
  for (const m of e.mats) {
    if (!m.m.emissive) continue;
    if (k > 0) {
      m.m.emissive.setHex(0xff2010);
      m.m.emissiveIntensity = k * 1.8;
    } else {
      m.m.emissive.setHex(m.em);
      m.m.emissiveIntensity = m.ei;
    }
  }
}

function alertBotsByGunshot() {
  if (!enemies.length) return;
  const radius = 24;
  for (const e of enemies) {
    if (e.dead || e.alerted || e.beh === 'passive') continue;
    const d = Math.hypot(e.x - player.pos.x, e.z - player.pos.z);
    if (d > radius) continue;
    e.alerted = true;
    e.yaw = Math.atan2(player.pos.x - e.x, player.pos.z - e.z);
    e.reactT = 0.45 + Math.random() * 0.4;
    e.fireTimer = e.reactT;
    e.burstLeft = 0;
  }
}

function enemyStep(e, stepX, stepZ, px, pz, minDist = 1.4) {
  const ok = (x, z) => isFreeAt(x, z, 0.3, 0) && (minDist <= 0 || Math.hypot(x - px, z - pz) > minDist);
  const nx = e.x + stepX, nz = e.z + stepZ;
  if (ok(nx, nz)) { e.x = nx; e.z = nz; return true; }
  if (Math.abs(stepX) > 0.0001 && ok(e.x + stepX, e.z)) { e.x += stepX; return true; }
  if (Math.abs(stepZ) > 0.0001 && ok(e.x, e.z + stepZ)) { e.z += stepZ; return true; }
  return false;
}

// Pick the next monster type: runner, bomber, brute in rotation, so every zombie mode
// shows all three types early and keeps a clear mix at every wave.
function pickZombieKind() {
  const id = ZOMBIE_KIND_CYCLE[zombieKindSerial % ZOMBIE_KIND_CYCLE.length];
  zombieKindSerial += 1;
  return id;
}

// All three monster types use the piRat / GrimZu Zombie model; kind colour,
// glow, ground ring and scale keep the types distinct.
function charGltfForEnemy(zombieMode, kindId = null) {
  if (zombieMode && charGltfs.zombies.length) return charGltfs.zombies[0];
  // Human enemies and bots use the Forest soldier model in Classic, Battlefield and Gun Game.
  return charGltfs.enemy || charGltfs[charChoice === 'man' ? 'woman' : 'man'] || charGltfs.man;
}

function createEnemy(spawnDef, idx, sandboxMode = false, zombieMode = false, team = null, zombieKind = null) {
  const root = new THREE.Group();
  const kindId = zombieMode ? (ZOMBIE_KINDS[zombieKind] ? zombieKind : pickZombieKind()) : null;
  const kind = kindId ? ZOMBIE_KINDS[kindId] : null;
  const gltf = charGltfForEnemy(zombieMode, kindId);
  const model = skeletonClone(gltf.scene);
  const mats = [];
  // Zombie monsters are strongly tinted yellow, purple or orange-red. Bots keep their own colours with a team tint.
  const tint = zombieMode ? null : team === 'blue' ? new THREE.Color(0.62, 0.72, 1.0) : new THREE.Color(0.86, 0.5, 0.44);
  const kindColor = kind ? new THREE.Color(kind.color) : null;
  model.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = !isTouch && !zombieMode;
      o.receiveShadow = true;
      o.frustumCulled = false;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = list.map((m) => {
        const c = m.clone();
        if (zombieMode && kind && c.color) c.color.lerp(kindColor, kind.tintMix);
        else if (tint && c.color) c.color.multiply(tint);
        if (zombieMode && kind && c.emissive) {
          c.emissive.setHex(kind.emissive);
          c.emissiveIntensity = kind.emissiveIntensity;
        }
        c.envMapIntensity = 0.8;
        mats.push({ m: c, em: c.emissive ? c.emissive.getHex() : 0, ei: c.emissiveIntensity || 0 });
        return c;
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
    }
  });
  if (zombieMode) model.scale.setScalar(ZOMBIE_SCALE * (kind ? kind.scale : 1));
  root.add(model);
  const hand = findRigBones(model).rHand;
  const botGunIdx = team ? (team === 'blue' ? 0 : 1) : sandboxMode ? pickBotGunIndex() : 1;
  const botGunTune = SANDBOX_GUN_TUNE[WEAPON_DEFS[botGunIdx].id] || SANDBOX_GUN_TUNE.m4;
  const diff = SANDBOX_DIFF[sandbox.difficulty] || SANDBOX_DIFF.normal;
  let botBeh = sandbox.behaviour;
  if (botBeh === 'mixed') botBeh = ['patrol', 'hold', 'rush'][Math.floor(Math.random() * 3)];
  if (!zombieMode && hand) {
    let gunLocal = gunLocalCache.get(gltf);
    if (!gunLocal) {
      gunLocal = computeGunLocalMatrix(root, model, hand, gltf.animations, null);
      gunLocalCache.set(gltf, gunLocal);
    }
    if (gunLocal) {
      const holder = new THREE.Group();
      holder.matrixAutoUpdate = false;
      holder.matrix.copy(gunLocal);
      const gun = buildWeaponModel(WEAPON_DEFS[botGunIdx]);
      gun.traverse((o) => { if (o.isMesh) { o.castShadow = !isTouch; o.receiveShadow = true; o.frustumCulled = false; } });
      holder.add(gun);
      hand.add(holder);
    }
  }
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  const bar = makeEnemyBar();
  scene.add(bar.group);
  const flashMat = new THREE.SpriteMaterial({ map: makeFlashTexture(), color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const flashSprite = new THREE.Sprite(flashMat);
  flashSprite.scale.set(0.6, 0.6, 1);
  flashSprite.visible = false;
  scene.add(flashSprite);
  const e = {
    id: idx, root, model, mixer, actions, mats, bar, flashSprite,
    spawnX: spawnDef.x, spawnZ: spawnDef.z, patrol: spawnDef.patrol.map((p) => ({ x: p[0], z: p[1] })),
    x: spawnDef.x, z: spawnDef.z, y: 0, yaw: 0, hp: 100, maxHp: 100, dead: false, respawn: 0,
    alerted: false, reactT: 0, fireTimer: 1.5 + Math.random() * 1.5, burstLeft: 0,
    strafeDir: Math.random() < 0.5 ? -1 : 1, strafeT: 1 + Math.random() * 2, flash: 0, hitT: 0,
    wp: 0, waitT: Math.random() * 2, current: '', flashT: 0,
    sandbox: !!sandboxMode,
    zombie: !!zombieMode, modelName: gltf.variant || '', spawnK: 0, deathT: 0, deathFall: 0, deathSink: 0,
    zType: kindId || null, zLabel: kind ? kind.label : '', zScale: kind ? kind.scale : 1, zAnimMul: kind ? kind.animMul : 1, exploded: false,
    zDmg: 8, zSpeed: 1.2, zAtk: 0, zWind: 0, zStagger: 0, zSide: 1, zSideT: 0,
    beh: zombieMode ? 'rush' : sandboxMode ? botBeh : 'patrol',
    team: team || null,
    // Classic (normal) bots are weaker: slower to react, less accurate and lower damage.
    // Sandbox bots keep their own Easy / Normal / Hard settings. Battlefield bots use their own tune.
    accMul: team ? 0.5 : sandboxMode ? diff.acc * botGunTune.acc : 0.52,
    dmgMul: team ? 0.5 : sandboxMode ? diff.dmg * botGunTune.dmg : 0.58,
    reactMul: team ? 1.5 : sandboxMode ? diff.react : 1.65,
    fireMul: team ? 1.4 : sandboxMode ? diff.fire * botGunTune.gap : 1.5,
    spdMul: team ? 0.95 : sandboxMode ? diff.speed : 0.92,
    sight: team ? 30 : sandboxMode ? diff.sight : 24,
    burstRange: botGunTune.burst,
    botSound: team ? (team === 'blue' ? 'm4' : 'ak') : sandboxMode ? botGunTune.sound : 'ak',
    bfScanT: 0, bfTarget: null, bfGoal: null, bfGoalT: 0, ring: null,
  };
  if (zombieMode && kind) {
    // Coloured ring under each monster so the type is clear even in low light or at range.
    const ringMat = new THREE.MeshBasicMaterial({ color: kind.ring, transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.48, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    ring.scale.setScalar(kind.scale * 1.08);
    root.add(ring);
    e.ring = ring;
  }
  if (team) {
    // Team ring under the bot: blue for friendly, red for enemy.
    const ringMat = new THREE.MeshBasicMaterial({ color: team === 'blue' ? 0x3f8cff : 0xff4a3a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 20), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    root.add(ring);
    e.ring = ring;
  }
  if (sandboxMode) {
    e.maxHp = diff.hp;
    e.hp = diff.hp;
    if (e.beh === 'hold') e.waitT = 9999;
  }
  if (zombieMode) {
    e.sight = 60;
    e.alerted = true;
    e.waitT = 0;
  }
  root.position.set(e.x, 0, e.z);
  enemyRoot.add(root);
  playEnemyAction(e, 'Idle', 0.01);
  enemies.push(e);
  return e;
}

function setupEnemies(spawns, sandboxMode = false) {
  if (enemyRoot && enemyRoot.parent) enemyRoot.parent.remove(enemyRoot);
  enemies.length = 0;
  enemyRoot = new THREE.Group();
  enemyRoot.name = 'Enemies';
  scene.add(enemyRoot);
  for (let i = 0; i < spawns.length; i++) createEnemy(spawns[i], i, sandboxMode);
}

function spawnDeathBurst(x, y, z, tint = 0xff8a4a) {
  for (let i = 0; i < 7; i++) {
    if (!sparks.length) break;
    const s = sparks[sparkIdx++ % sparks.length];
    s.mesh.position.set(x + (Math.random() - 0.5) * 0.3, y + 0.25 + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.3);
    const a = Math.random() * Math.PI * 2;
    const sp = 1.2 + Math.random() * 2.0;
    s.vel.set(Math.cos(a) * sp, 1.3 + Math.random() * 2.2, Math.sin(a) * sp);
    s.life = s.max;
    s.mesh.material.opacity = 1;
    s.mesh.material.color.setHex(tint);
    s.mesh.visible = true;
    s.mesh.lookAt(eV1.copy(s.mesh.position).add(s.vel));
  }
  for (let i = 0; i < 3; i++) {
    spawnPuff(eV1.set(x + (Math.random() - 0.5) * 0.5, y + 0.35 + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.5), 0.5 + Math.random() * 0.25, 0.55, 0.4);
  }
}

function spawnRespawnFx(x, z, tint = 0x8fe6ff) {
  for (let i = 0; i < 4; i++) {
    if (!sparks.length) break;
    const s = sparks[sparkIdx++ % sparks.length];
    const a = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
    s.mesh.position.set(x + Math.cos(a) * 0.42, 0.15 + Math.random() * 0.25, z + Math.sin(a) * 0.42);
    s.vel.set(Math.cos(a) * 0.6, 1.4 + Math.random() * 1.1, Math.sin(a) * 0.6);
    s.life = s.max;
    s.mesh.material.opacity = 1;
    s.mesh.material.color.setHex(tint);
    s.mesh.visible = true;
    s.mesh.lookAt(eV1.copy(s.mesh.position).add(s.vel));
  }
  spawnPuff(eV1.set(x, 0.25, z), 0.55, 0.5, 0.32);
}

function respawnEnemy(e) {
  if (e.zombie) { e.respawn = 99999; return; }
  if (e.team) {
    const list = e.team === 'blue' ? bf.blueSpawns : bf.redSpawns;
    const s = list[Math.floor(Math.random() * list.length)] || [e.spawnX, e.spawnZ];
    e.spawnX = s[0]; e.spawnZ = s[1];
  }
  e.dead = false;
  e.hp = e.maxHp;
  e.x = e.spawnX;
  e.z = e.spawnZ;
  e.y = e.team ? groundHeight(e.x, e.z) : 0;
  e.yaw = 0;
  e.alerted = false;
  e.reactT = 0;
  e.burstLeft = 0;
  e.fireTimer = 1.5;
  e.hitT = 0;
  e.flash = 0;
  e.wp = 0;
  e.waitT = e.beh === 'hold' ? 9999 : 1;
  e.deathT = 0; e.deathFall = 0; e.deathSink = 0;
  e.spawnK = 1;
  e.current = '';
  setEnemyFlash(e, 0);
  e.root.visible = true;
  e.root.rotation.set(0, 0, 0);
  e.root.position.set(e.x, e.y, e.z);
  e.root.scale.setScalar(1);
  if (e.mixer) e.mixer.stopAllAction();
  playEnemyAction(e, 'Pick Up', 0.05);
  spawnRespawnFx(e.x, e.z, e.team === 'blue' ? 0x7fb6ff : 0xffc47a);
}

function turnToward(a, b, maxStep) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + THREE.MathUtils.clamp(d, -maxStep, maxStep);
}

function hasLOS(from, to, dist) {
  eV1.copy(to).sub(from).normalize();
  const hit = raycastWorld(from, eV1, dist);
  return !(hit.hit && hit.dist < dist - 0.35);
}

function enemyShoot(e, dist) {
  const vgAcc = vanguard ? vanguard.enemyAccuracyMult() : 1;
  const eye = new THREE.Vector3(e.x, 1.42, e.z);
  const target = new THREE.Vector3(player.pos.x, player.pos.y + 1.15, player.pos.z);
  const dir = target.clone().sub(eye).normalize();
  const muzzle = eye.clone().addScaledVector(dir, 0.55);
  let acc = (dist < 10 ? 0.34 : dist < 18 ? 0.24 : 0.15) * (e.accMul || 1) * vgAcc;
  const pspeed = Math.hypot(player.vel.x, player.vel.z);
  if (pspeed > 4) acc *= 0.72;
  const hit = Math.random() < acc;
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, dir).normalize();
  let aim;
  if (hit) {
    aim = target.clone().addScaledVector(right, (Math.random() - 0.5) * 0.25).addScaledVector(up, (Math.random() - 0.5) * 0.25);
  } else {
    const off = 0.6 + Math.random() * 1.3;
    const a = Math.random() * Math.PI * 2;
    aim = target.clone().addScaledVector(right, Math.cos(a) * off).addScaledVector(up, Math.sin(a) * off * 0.7);
  }
  const shotDir = aim.clone().sub(muzzle).normalize();
  const wh = raycastWorld(muzzle, shotDir, 80);
  const end = wh.hit ? new THREE.Vector3(wh.x, wh.y, wh.z) : muzzle.clone().addScaledVector(shotDir, 60);
  const blocked = wh.hit && wh.dist < dist - 0.5;
  if (hit && !blocked) {
    applyPlayerDamage((7 + Math.random() * 4) * (e.dmgMul || 1));
    end.copy(aim);
  }
  spawnTracer(muzzle, end);
  if (wh.hit && (!hit || blocked)) spawnImpact(end, new THREE.Vector3(wh.nx, wh.ny, wh.nz), wh.ny > 0.7 ? 'ground' : 'wall');
  e.flashSprite.position.copy(muzzle);
  e.flashSprite.material.rotation = Math.random() * 6.28;
  e.flashSprite.visible = true;
  e.flashT = 0.05;
  playShot(e.botSound || 'ak', 0.32);
}

function applyEnemyHit(e, dmg, isHead, point, silent = false, vgSource = 'gun') {
  if (e.dead) return;
  e.hp -= dmg;
  e.flash = 1;
  e.hitT = 0.22;
  e.alerted = true;
  e.reactT = Math.min(e.reactT, e.sandbox ? 0.15 : 0.55);
  if (!silent) {
    hits += 1;
    hitMarkerT = 0.22;
    hitMarkerEl.classList.toggle('head', !!isHead);
    hitMarkerEl.classList.remove('kill');
    playHit();
  }
  if (e.hp <= 0) {
    e.hp = 0;
    e.dead = true;
    if (!silent) {
      hitMarkerT = 0.3;
      hitMarkerEl.classList.add('kill');
      view.shake = Math.min(1, view.shake + 0.12);
      addScore(100 + (isHead ? 50 : 0), isHead ? 'HEADSHOT KILL' : 'KILL');
    }
    e.deathT = 2.2;
    e.deathFall = 0;
    e.deathSink = 0;
    e.bar.group.visible = false;
    e.flashSprite.visible = false;
    playEnemyAction(e, 'Death', 0.1, true);
    // Death burst: sparks, dust and a short flash. Zombies get a bigger coloured goo burst + shock ring.
    spawnDeathBurst(e.x, e.y, e.z, e.zombie ? ((ZOMBIE_KINDS[e.zType] || {}).fx || 0xa8e66a) : 0xff8a4a);
    if (e.zombie) spawnZombieDeathFx(e);
    const left = enemies.filter((x) => !x.dead).length;
    if (e.team) {
      e.respawn = 5;
      if (e.team === 'red') {
        bf.kills += 1;
        bfAddScore('blue', 1, 'KILL');
        showToast(isHead ? 'Headshot! Enemy down. +1 point' : 'Enemy down. +1 point', 1200);
      }
    } else if (e.zombie) {
      zombieKills += 1;
      waveKilled += 1;
      e.respawn = 99999;
      const tag = isHead ? 'Headshot! Zombie down.' : 'Zombie down.';
      if (!silent && (left === 0 || zombieKills % 3 === 0)) showToast(`${tag} ${left} left.`, 1200);
    } else if (e.sandbox) {
      sandboxKills += 1;
      e.respawn = sandbox.botsRespawn ? 10.0 : 99999;
      showToast(isHead ? `Headshot! Bot down. ${left} left.` : `Bot down. ${left} left.`, 1400);
      if (left === 0) showToast(sandbox.botsRespawn ? 'Range clear! Bots return in 10 seconds.' : 'Range clear! All bots are down.', 2400);
    } else {
      e.respawn = isVanguardMode() ? 4 : 10;
      if (!isVanguardMode()) {
        showToast(isHead ? `Headshot! Hostile down. ${left} left.` : `Hostile down. ${left} left.`, 1400);
        if (left === 0) showToast('Area clear! Hostiles return in 10 seconds.', 2600);
      }
    }
    // Purple monster: exploding on death can also hurt the player if they are close.
    if (e.zombie && e.zType === 'bomber') explodeBomber(e);
    if (!silent) gunGameOnKill();
    if (!silent && vanguard) vanguard.onEnemyKilled(e, { headshot: !!isHead, source: vgSource, weaponId: weapon.def?.id || null });
  }
}

function updateZombieAI(e, dt, px, pz, playerAlive, dx, dz, dist) {
  const scale = e.zScale || 1;
  const stopDist = 1.25 * scale;
  const attackDist = 1.9 * scale;
  if (e.zStagger > 0) e.zStagger -= dt;
  const toYaw = Math.atan2(dx, dz);
  // Purple monster: explodes as soon as it touches the player.
  if (e.zType === 'bomber' && playerAlive && dist <= BOMBER_TOUCH_RADIUS * scale) {
    explodeBomber(e);
    applyEnemyHit(e, e.hp + 9999, false, null, true);
    return;
  }
  if (e.zWind > 0) {
    // Melee windup: freeze, then swipe if the player is still close.
    e.zWind -= dt;
    e.yaw = turnToward(e.yaw, toYaw, dt * 2.2);
    if (e.zWind <= 0 && playerAlive && dist < 2.25 * scale) {
      applyPlayerDamage(e.zDmg);
      e.zAtk = 0.5;
    }
    return;
  }
  if (e.zAtk > 0) {
    e.zAtk -= dt;
    e.yaw = turnToward(e.yaw, toYaw, dt * 4);
    if (dist > 1.95 * scale && playerAlive) {
      const sp = e.zSpeed * dt;
      const side = Math.sin(elapsed * 1.3 + e.id) * 0.35;
      const sx = dx / Math.max(0.001, dist) + (-dz / Math.max(0.001, dist)) * side;
      const sz = dz / Math.max(0.001, dist) + (dx / Math.max(0.001, dist)) * side;
      const sl = Math.hypot(sx, sz) || 1;
      const moved = enemyStep(e, (sx / sl) * sp, (sz / sl) * sp, px, pz, 1.55 * scale);
      playEnemyAction(e, moved ? 'Walk' : 'Fight Idle', 0.22);
    } else {
      playEnemyAction(e, 'Fight Idle', 0.2);
    }
    return;
  }
  if (!playerAlive) {
    playEnemyAction(e, 'Idle', 0.25);
    return;
  }
  e.yaw = turnToward(e.yaw, toYaw, dt * 4.2);
  if (dist <= attackDist) {
    e.zWind = 0.38;
    playEnemyAction(e, 'Punch', 0.08, true);
    return;
  }
  const sp = e.zSpeed * dt;
  let vx = dx / Math.max(0.001, dist), vz = dz / Math.max(0.001, dist);
  // Slide around obstacles by trying side steps when blocked.
  e.zSideT -= dt;
  if (e.zSideT <= 0) { e.zSideT = 0.9 + Math.random() * 0.9; e.zSide = Math.random() < 0.5 ? -1 : 1; }
  const side = 0.4 * e.zSide;
  let sx = vx + -vz * side, sz = vz + vx * side;
  const sl = Math.hypot(sx, sz) || 1;
  sx = (sx / sl) * sp; sz = (sz / sl) * sp;
  let moved = e.zStagger <= 0 && enemyStep(e, sx, sz, px, pz, stopDist);
  if (!moved && e.zStagger <= 0) {
    e.zSide *= -1;
    moved = enemyStep(e, (vx + vz * 0.6 * e.zSide) * sp, (vz - vx * 0.6 * e.zSide) * sp, px, pz, stopDist);
  }
  playEnemyAction(e, moved ? 'Walk' : 'Fight Idle', 0.25);
}

// Purple monster explosion: 40 damage in the blast radius, but only 30 if the
// player had under 40 HP before the blast.
function explodeBomber(e) {
  if (!e || e.exploded) return 0;
  e.exploded = true;
  const scale = e.zScale || 1;
  const bx = e.x, bz = e.z, by = e.y + 0.8 * scale;
  let dmg = 0;
  const dist = Math.hypot(player.pos.x - bx, player.pos.z - bz);
  if (started && player.downT <= 0 && dist <= BOMBER_BLAST_RADIUS) {
    dmg = player.hp < 40 ? 30 : 40;
    applyPlayerDamage(dmg, 'explosive');
    if (started) {
      view.shake = Math.min(1, view.shake + 0.5 + 0.3 * (1 - Math.min(1, dist / BOMBER_BLAST_RADIUS)));
      showToast(`PURPLE MONSTER EXPLODED! -${dmg} HP`, 1500);
    }
  }
  spawnExplosionFx(bx, by, bz, BOMBER_BLAST_RADIUS);
  playExplosion(1);
  return dmg;
}

function spawnExplosionFx(x, y, z, radius = BOMBER_BLAST_RADIUS) {
  for (let i = 0; i < 32; i++) {
    if (!sparks.length) break;
    const s = sparks[sparkIdx++ % sparks.length];
    const a = Math.random() * Math.PI * 2;
    const sp = 3.2 + Math.random() * 5.8;
    s.mesh.position.set(x + Math.cos(a) * 0.35, y + (Math.random() - 0.3) * 0.6, z + Math.sin(a) * 0.35);
    s.vel.set(Math.cos(a) * sp, 1.6 + Math.random() * 5.4, Math.sin(a) * sp);
    s.life = s.max = 0.3 + Math.random() * 0.32;
    s.mesh.material.opacity = 1;
    s.mesh.material.color.setHex(i % 4 === 0 ? 0xffffff : i % 3 === 0 ? 0xf0c8ff : 0xb45cff);
    s.mesh.visible = true;
    s.mesh.lookAt(eV1.copy(s.mesh.position).add(s.vel));
  }
  for (let i = 0; i < 12; i++) {
    spawnPuff(eV1.set(x + (Math.random() - 0.5) * 1.8, y + (Math.random() - 0.3) * 0.9, z + (Math.random() - 0.5) * 1.8), 0.85 + Math.random() * 0.8, 0.6 + Math.random() * 0.3, 0.6, i % 3 === 0 ? 0x7a3cd6 : 0x9c5cff);
  }
  // Inner hot core + wide shock sphere.
  for (let n = 0; n < 2; n++) {
    if (!blasts.length) break;
    const b = blasts[blastIdx++ % blasts.length];
    b.mesh.position.set(x, y, z);
    b.mesh.scale.setScalar(0.35);
    b.mesh.material.opacity = 0.62;
    b.mesh.material.color.setHex(n === 0 ? 0xd9a8ff : 0x8a3cff);
    b.mesh.visible = true;
    b.life = b.max = n === 0 ? 0.38 : 0.55;
    b.radius = n === 0 ? radius * 0.62 : radius * 1.12;
  }
}

// Zombie death burst: coloured goo sparks, smoke puffs and an expanding ground shock ring.
function spawnZombieDeathFx(e) {
  const kind = ZOMBIE_KINDS[e.zType] || {};
  const tint = kind.fx || 0xa8e66a;
  const ringCol = kind.ring || tint;
  const sc = e.zScale || 1;
  const x = e.x, z = e.z, y = (e.y || 0) + 0.7 * sc;
  for (let i = 0; i < 16; i++) {
    if (!sparks.length) break;
    const s = sparks[sparkIdx++ % sparks.length];
    const a = Math.random() * Math.PI * 2;
    const sp = 2.0 + Math.random() * 4.0;
    s.mesh.position.set(x + Math.cos(a) * 0.25, y + (Math.random() - 0.35) * 0.8, z + Math.sin(a) * 0.25);
    s.vel.set(Math.cos(a) * sp, 1.7 + Math.random() * 3.8, Math.sin(a) * sp);
    s.life = s.max = 0.34 + Math.random() * 0.32;
    s.mesh.material.opacity = 1;
    s.mesh.material.color.setHex(i % 4 === 0 ? 0xffffff : i % 2 === 0 ? tint : ringCol);
    s.mesh.visible = true;
    s.mesh.lookAt(eV1.copy(s.mesh.position).add(s.vel));
  }
  for (let i = 0; i < 7; i++) {
    spawnPuff(eV1.set(x + (Math.random() - 0.5) * 1.1 * sc, 0.3 + Math.random() * 1.1 * sc, z + (Math.random() - 0.5) * 1.1 * sc), (0.5 + Math.random() * 0.45) * sc, 0.55, 0.42, i % 2 ? tint : ringCol);
  }
  if (blasts.length) {
    const b = blasts[blastIdx++ % blasts.length];
    b.mesh.position.set(x, 0.28, z);
    b.mesh.scale.setScalar(0.35);
    b.mesh.material.opacity = 0.5;
    b.mesh.material.color.setHex(ringCol);
    b.mesh.visible = true;
    b.life = b.max = 0.36;
    b.radius = 1.75 * sc;
  }
}

function applyZombieStats(e, hp, dmg, speed, kindId = null) {
  const kind = ZOMBIE_KINDS[kindId] || ZOMBIE_KINDS[e.zType] || ZOMBIE_KINDS.runner;
  e.zombie = true;
  e.zType = kind.id;
  e.zLabel = kind.label;
  e.zScale = kind.scale;
  e.zAnimMul = kind.animMul;
  e.exploded = false;
  e.maxHp = Math.max(1, Math.round(hp * kind.hpMul));
  e.hp = e.maxHp;
  e.zDmg = +(dmg * kind.dmgMul).toFixed(2);
  e.zSpeed = +Math.min(kind.maxSpeed, speed * kind.speedMul).toFixed(2);
  e.beh = 'rush';
  e.sight = 60;
  e.alerted = true;
  e.sandbox = false;
}

// A zombie spawn point must be inside the map border, away from the player spawn,
// on free ground (not inside a wall, prop or on top of a crate).
function zombieSpawnOk(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const c = getMapClamp();
  if (!c) return false;
  const m = 0.7;
  if (x < c.minX + m || x > c.maxX - m || z < c.minZ + m || z > c.maxZ - m) return false;
  if (Math.hypot(x - spawn.x, z - spawn.z) < 4.5) return false;
  const gy = groundHeight(x, z);
  if (!isFreeAt(x, z, 0.45, gy + 0.05)) return false;
  if (supportHeight(x, z, gy + 0.5) > gy + 0.35) return false;
  return true;
}

function scanZombieSpawns() {
  const c = getMapClamp();
  if (!c) return [];
  const pts = [];
  const step = 3.0;
  const startX = Math.ceil((c.minX + 1.5) / step) * step;
  const startZ = Math.ceil((c.minZ + 1.5) / step) * step;
  for (let z = startZ; z <= c.maxZ - 1.5; z += step) {
    for (let x = startX; x <= c.maxX - 1.5; x += step) {
      if (!zombieSpawnOk(x, z)) continue;
      if (pts.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4)) continue;
      pts.push({ x, z, patrol: [[x, z]] });
      if (pts.length >= 24) return pts;
    }
  }
  return pts;
}

// Build a safe spawn list for a zombie mode on any map. Keep preferred map
// spawns that are valid, then fill with scanned free points if needed.
function buildZombieSpawns(preferred) {
  const list = [];
  const add = (x, z) => {
    if (!zombieSpawnOk(x, z)) return false;
    if (list.some((p) => Math.hypot(p.x - x, p.z - z) < 1.6)) return false;
    list.push({ x, z, patrol: [[x, z]] });
    return true;
  };
  for (const p of preferred || []) {
    if (Array.isArray(p)) add(p[0], p[1]);
    else if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) add(p.x, p.z);
  }
  if (list.length < 6) {
    for (const p of scanZombieSpawns()) {
      if (list.length >= 20) break;
      if (list.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.9)) continue;
      list.push(p);
    }
  }
  if (!list.length) {
    for (let rad = 4.5; rad <= 18; rad += 1.5) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = spawn.x + Math.cos(a) * rad;
        const z = spawn.z + Math.sin(a) * rad;
        if (zombieSpawnOk(x, z)) {
          list.push({ x, z, patrol: [[x, z]] });
          if (list.length >= 6) break;
        }
      }
      if (list.length >= 6) break;
    }
  }
  if (!list.length) {
    const c = getMapClamp();
    if (c) {
      const x = Math.max(c.minX + 1, Math.min(c.maxX - 1, spawn.x + 5));
      const z = Math.max(c.minZ + 1, Math.min(c.maxZ - 1, spawn.z));
      list.push({ x, z, patrol: [[x, z]] });
    } else {
      list.push({ x: 5, z: 0, patrol: [[5, 0]] });
    }
  }
  return list;
}

function pickZombieSpawn(existing) {
  const list = currentMapSpawns.length ? currentMapSpawns : buildZombieSpawns([]);
  for (let tries = 0; tries < list.length; tries++) {
    const s = list[(zombieSerial + tries) % list.length];
    const farFromPlayer = Math.hypot(s.x - player.pos.x, s.z - player.pos.z) > 6.5;
    const farFromExisting = existing.every((e) => e.dead || Math.hypot(e.x - s.x, e.z - s.z) > 1.6);
    if (farFromPlayer && farFromExisting) { zombieSerial += tries + 1; return s; }
  }
  zombieSerial += 1;
  return list[zombieSerial % list.length];
}

function reviveZombie(e, def, stats) {
  e.spawnX = def.x; e.spawnZ = def.z; e.x = def.x; e.z = def.z;
  e.yaw = Math.atan2(player.pos.x - e.x, player.pos.z - e.z);
  e.dead = false;
  e.respawn = 0;
  e.deathT = 0; e.deathFall = 0; e.deathSink = 0;
  e.hitT = 0; e.flash = 0; e.zAtk = 0.7; e.zWind = 0; e.zStagger = 0; e.zSideT = 0;
  e.spawnK = 1;
  e.current = '';
  applyZombieStats(e, stats.hp, stats.dmg, stats.speed, e.zType);
  e.root.visible = true;
  e.root.rotation.set(0, 0, 0);
  e.root.position.set(e.x, 0, e.z);
  e.root.scale.setScalar(1);
  if (e.mixer) e.mixer.stopAllAction();
  setEnemyFlash(e, 0);
  e.bar.group.visible = false;
  playEnemyAction(e, 'Pick Up', 0.05);
  spawnRespawnFx(e.x, e.z, (ZOMBIE_KINDS[e.zType] || {}).ring || 0x8fe6ff);
}

function spawnZombieAtNext(stats) {
  const def = pickZombieSpawn(enemies);
  const dead = enemies.find((e) => e.dead && e.zombie && !e.root.visible) || enemies.find((e) => e.dead && e.zombie);
  if (dead) { reviveZombie(dead, def, stats); return dead; }
  zombieSerial += 1;
  const e = createEnemy(def, 500 + zombieSerial, false, true);
  applyZombieStats(e, stats.hp, stats.dmg, stats.speed, e.zType);
  e.yaw = Math.atan2(player.pos.x - e.x, player.pos.z - e.z);
  e.spawnK = 1;
  e.root.position.set(e.x, -0.9, e.z);
  e.root.scale.setScalar(0.75);
  spawnRespawnFx(e.x, e.z, (ZOMBIE_KINDS[e.zType] || {}).ring || 0x8fe6ff);
  playEnemyAction(e, 'Pick Up', 0.05);
  return e;
}

function setupZombieMode() {
  if (enemyRoot && enemyRoot.parent) enemyRoot.parent.remove(enemyRoot);
  enemyRoot = new THREE.Group();
  enemyRoot.name = 'Enemies';
  scene.add(enemyRoot);
  enemies.length = 0;
  zombieKills = 0; zombieSerial = 0; zombieKindSerial = 0;
  wave = 0; waveTotal = 0; waveSpawned = 0; waveKilled = 0;
  waveActive = false; waveBreak = 1.2; waveSpawnT = 0;
  endlessT = -6; endlessNext = 1.0;
}

function spawnWaveZombie(stats) {
  // Every wave zombie is a new enemy. A dead wave zombie is never brought back.
  const def = pickZombieSpawn(enemies);
  zombieSerial += 1;
  const e = createEnemy(def, 500 + zombieSerial, false, true);
  applyZombieStats(e, stats.hp, stats.dmg, stats.speed, e.zType);
  e.waveMob = true;
  e.yaw = Math.atan2(player.pos.x - e.x, player.pos.z - e.z);
  e.spawnK = 1;
  e.root.position.set(e.x, -0.9, e.z);
  e.root.scale.setScalar(0.75);
  spawnRespawnFx(e.x, e.z, (ZOMBIE_KINDS[e.zType] || {}).ring || 0x8fe6ff);
  playEnemyAction(e, 'Pick Up', 0.05);
  return e;
}

function startWave(n) {
  const p = waveParams(n);
  wave = n; waveTotal = p.count; waveHp = p.hp; waveDmg = p.dmg; waveSpeed = p.speed; waveMaxAlive = p.maxAlive;
  waveSpawned = 0; waveKilled = 0; waveSpawnT = 0; waveBreak = 0; waveActive = true;
  if (started) refreshLiveHighscore();
  const tag = gameMode === 'nightmare' ? 'NIGHTMARE' : 'WAVE';
  showToast(`${tag} ${n} · ${p.count} ZOMBIES INCOMING`, 2400);
  // Spawn the full set of zombies for this wave at the start of the wave.
  for (let i = 0; i < waveTotal; i++) {
    spawnWaveZombie({ hp: waveHp, dmg: waveDmg, speed: waveSpeed });
    waveSpawned += 1;
  }
}

function updateGameModes(dt) {
  if (!started) return;
  if (gameMode === 'multiplayer') { updateMultiplayer(dt); return; }
  if (gameMode === 'battlefield') { updateBattlefield(dt); return; }
  if (!isZombieMode()) return;
  if (gameMode === 'gungame' && gg.won) return;
  if (gameMode === 'endless' || gameMode === 'gungame') {
    endlessT += dt;
    const tier = Math.max(0, Math.floor(endlessT / 45));
    if (started && getHighscore(currentMapId, gameMode).round < tier + 1) refreshLiveHighscore();
    const cap = Math.min(16, 4 + tier);
    const alive = enemies.filter((e) => e.zombie && !e.dead).length;
    endlessNext -= dt;
    if (alive < cap && endlessNext <= 0) {
      spawnZombieAtNext({ hp: 70 + tier * 20, dmg: 7 + tier * 1.6, speed: Math.min(2.3, 1.15 + tier * 0.05) });
      endlessNext = alive < 2 ? 0.8 : 1.7 + Math.random() * 1.1;
    }
    return;
  }
  if (waveBreak > 0) {
    waveBreak -= dt;
    if (waveBreak <= 0) { waveBreak = 0; startWave(wave + 1); }
    return;
  }
  if (!waveActive) return;
  // A wave ends only when every zombie that spawned in it is dead.
  const alive = enemies.filter((e) => e.zombie && !e.dead).length;
  if (waveSpawned >= waveTotal && alive === 0) {
    waveActive = false;
    const bonus = gameMode === 'nightmare' ? 35 : 25;
    player.hp = Math.min(player.maxHp, player.hp + bonus);
    waveBreak = 2.8;
    const tag = gameMode === 'nightmare' ? 'NIGHTMARE' : 'WAVE';
    const wavePts = (gameMode === 'nightmare' ? 350 : 250) * wave;
    addScore(wavePts, `${tag} ${wave} CLEAR`);
    showToast(`${tag} ${wave} CLEAR! +${bonus} HP · +${wavePts} PTS · next wave coming up...`, 2800);
    if (wave % 3 === 0) spawnSupplyDrop();
  }
}

function updateEnemies(dt) {
  if (!enemies.length) return;
  const px = player.pos.x, pz = player.pos.z, py = player.pos.y;
  const playerAlive = player.downT <= 0;
  for (const e of enemies) {
    if (e.flash > 0) {
      e.flash = Math.max(0, e.flash - dt * 5);
      setEnemyFlash(e, e.flash);
    }
    if (e.flashT > 0) {
      e.flashT -= dt;
      if (e.flashT <= 0) e.flashSprite.visible = false;
    }
    if (e.dead) {
      // Death animation: fall over, then sink and hide. Respawn later plays the rise animation.
      if (e.deathT > 0) {
        if (e.mixer) e.mixer.update(dt);
        e.deathT -= dt;
        const isZ = !!e.zombie;
        const k = Math.min(1, e.deathFall + dt / (isZ ? 0.38 : 0.5));
        e.deathFall = k;
        const ease = 1 - Math.pow(1 - k, 3);
        if (isZ) {
          // Zombie death: kick up, spin as it falls, twitch, then sink into the ground.
          e.root.rotation.x = -ease * 1.5;
          e.root.rotation.z = Math.sin(k * Math.PI) * 0.42 * (e.zSide || 1) * (1 - e.deathSink * 0.4);
          let py = Math.sin(k * Math.PI) * 0.34 + ease * 0.24;
          if (e.deathT < 1.35) {
            e.deathSink = Math.min(1, e.deathSink + dt / 0.85);
            const sinkK = e.deathSink * e.deathSink;
            py = ease * 0.24 - sinkK * (1.5 * (e.zScale || 1));
            if (e.deathT <= 0 || e.deathSink >= 1) {
              e.deathT = 0;
              e.root.visible = false;
              e.deathSink = 1;
              e.root.scale.setScalar(1);
              py = 0;
            }
          }
          e.root.position.y = py;
        } else {
          e.root.rotation.x = -ease * 1.42;
          let py = ease * 0.22;
          if (e.deathT < 0.75) {
            e.deathSink = Math.min(1, e.deathSink + dt / 0.7);
            py -= e.deathSink * 1.1;
            if (e.deathT <= 0 || e.deathSink >= 1) {
              e.deathT = 0;
              e.root.visible = false;
              e.deathSink = 1;
              py = 0;
            }
          }
          e.root.position.y = py;
        }
      }
      e.bar.group.visible = false;
      if (e.waveMob && e.deathT <= 0 && !e.root.visible && !e.gone) {
        // Wave zombies stay dead: after the fall, take them out of the scene and the list.
        e.gone = true;
        if (e.root.parent) e.root.parent.remove(e.root);
        if (e.bar.group.parent) e.bar.group.parent.remove(e.bar.group);
        if (e.flashSprite.parent) e.flashSprite.parent.remove(e.flashSprite);
        if (e.mixer) e.mixer.stopAllAction();
      }
      if (e.respawn > 0 && e.respawn < 9000) {
        e.respawn -= dt;
        if (e.respawn <= 0) respawnEnemy(e);
      }
      continue;
    }
    e.mixer.update(dt);
    const dx = px - e.x, dz = pz - e.z;
    const dist = Math.hypot(dx, dz);
    if (e.spawnK > 0) {
      // Respawn animation: rise from the ground and grow back to full size.
      e.spawnK = Math.max(0, e.spawnK - dt / 0.7);
      const k = 1 - e.spawnK;
      e.root.position.set(e.x, -0.9 * (1 - k), e.z);
      e.root.rotation.set(0, e.yaw, 0);
      e.root.scale.setScalar(0.75 + 0.25 * k);
      e.bar.group.visible = false;
      if (e.spawnK <= 0) {
        e.root.position.y = 0;
        e.root.scale.setScalar(1);
        playEnemyAction(e, 'Idle', 0.15);
      }
      continue;
    }
    if (e.zombie) {
      updateZombieAI(e, dt, px, pz, playerAlive, dx, dz, dist);
      e.root.position.set(e.x, 0, e.z);
      e.root.rotation.set(0, e.yaw, 0);
      continue;
    }
    if (e.team) {
      updateBattlefieldBot(e, dt);
      e.root.position.set(e.x, e.y, e.z);
      e.root.rotation.y = e.yaw;
      continue;
    }
    e.bar.group.position.set(e.x, e.y + 2.06, e.z);
    e.bar.group.quaternion.copy(camera.quaternion);
    e.bar.group.visible = dist < 34 && (e.hp < e.maxHp || e.alerted || dist < 18);
    const hpK = Math.max(0, e.hp / e.maxHp);
    e.bar.fill.scale.x = hpK;
    e.bar.fill.material.color.setHex(hpK > 0.5 ? 0xff6a3a : 0xff2a1a);
    eV1.set(e.x, 1.55, e.z);
    eV2.set(px, py + 1.15, pz);
    const dP = eV1.distanceTo(eV2);
    const fwdX = Math.sin(e.yaw), fwdZ = Math.cos(e.yaw);
    const toX = dx / Math.max(0.001, dist), toZ = dz / Math.max(0.001, dist);
    const inFov = fwdX * toX + fwdZ * toZ > 0.35 || dist < 6;
    const passive = e.beh === 'passive';
    const canSee = !passive && playerAlive && dP < (e.sight || 28) && inFov && hasLOS(eV1, eV2, dP);
    const reactMul = e.reactMul || 1;
    if (canSee && !e.alerted) {
      e.alerted = true;
      e.reactT = (0.65 + Math.random() * 0.45) * reactMul;
      e.fireTimer = e.reactT;
      e.burstLeft = 0;
    } else if (!canSee && e.alerted && (passive || dP > 36)) {
      e.alerted = false;
    }
    if (e.hitT > 0) e.hitT -= dt;
    if (e.alerted && canSee) {
      e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 4.5);
      e.strafeT -= dt;
      if (e.strafeT <= 0) { e.strafeT = 1.2 + Math.random() * 2.0; e.strafeDir = Math.random() < 0.5 ? -1 : 1; }
      let mvx = 0, mvz = 0;
      const fwdX = Math.sin(e.yaw), fwdZ = Math.cos(e.yaw);
      const rightX = Math.cos(e.yaw), rightZ = -Math.sin(e.yaw);
      if (e.beh === 'rush') {
        if (dP > 2.6) { mvx += fwdX; mvz += fwdZ; }
        mvx += rightX * e.strafeDir * 0.3;
        mvz += rightZ * e.strafeDir * 0.3;
      } else if (e.beh === 'hold') {
        mvx += rightX * e.strafeDir * 0.65;
        mvz += rightZ * e.strafeDir * 0.65;
      } else {
        if (dP > 20) { mvx += fwdX; mvz += fwdZ; }
        else if (dP < 6) { mvx -= fwdX; mvz -= fwdZ; }
        mvx += rightX * e.strafeDir * 0.7;
        mvz += rightZ * e.strafeDir * 0.7;
      }
      const ml = Math.hypot(mvx, mvz);
      if (ml > 0.01 && e.hitT <= 0) {
        const sp = 1.35 * (e.spdMul || 1) * dt;
        const moved = enemyStep(e, (mvx / ml) * sp, (mvz / ml) * sp, px, pz, e.beh === 'rush' ? 1.3 : 1.4);
        if (!moved) { e.strafeDir *= -1; e.strafeT = 0.8; }
        playEnemyAction(e, 'Walk', 0.2);
      } else {
        playEnemyAction(e, 'Fight Idle', 0.25);
      }
      if (e.reactT > 0) e.reactT -= dt;
      else {
        e.fireTimer -= dt;
        if (e.fireTimer <= 0) {
          if (e.burstLeft <= 0) {
            const br = e.burstRange || [2, 3];
            e.burstLeft = br[0] + Math.floor(Math.random() * (br[1] - br[0] + 1));
          }
          enemyShoot(e, dP);
          e.burstLeft -= 1;
          e.fireTimer = (e.burstLeft > 0 ? 0.15 : 1.5 + Math.random() * 1.3) * (e.fireMul || 1);
        }
      }
    } else if (e.alerted && !passive && playerAlive && dist < 24) {
      // Lost sight: turn toward the player and close in. Hold bots keep their ground.
      e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 4.0);
      if (e.beh === 'hold') {
        playEnemyAction(e, 'Fight Idle', 0.25);
      } else {
        const sp = 1.45 * (e.spdMul || 1) * dt;
        const moved = dist > 2.0 && enemyStep(e, toX * sp, toZ * sp, px, pz, 2.0);
        if (moved) playEnemyAction(e, 'Walk', 0.25);
        else playEnemyAction(e, 'Fight Idle', 0.25);
      }
    } else {
      if (e.beh === 'hold') {
        e.yaw += Math.sin(elapsed * 0.4 + e.id * 1.7) * dt * 0.7;
        playEnemyAction(e, 'Idle', 0.25);
      } else if (e.waitT > 0) {
        e.waitT -= dt;
        playEnemyAction(e, 'Idle', 0.25);
      } else {
        const wp = e.patrol[e.wp];
        const wx = wp.x - e.x, wz = wp.z - e.z;
        const wd = Math.hypot(wx, wz);
        if (wd < 0.45) {
          e.wp = (e.wp + 1) % e.patrol.length;
          e.waitT = 1.0 + Math.random() * 2.2;
        } else {
          const sp = 1.45 * (e.spdMul || 1) * dt;
          if (enemyStep(e, (wx / wd) * sp, (wz / wd) * sp, px, pz, 0)) {
            e.yaw = turnToward(e.yaw, Math.atan2(wx, wz), dt * 3.5);
            playEnemyAction(e, 'Walk', 0.25);
          } else {
            e.wp = (e.wp + 1) % e.patrol.length;
            e.waitT = 0.4;
          }
        }
      }
    }
    e.root.position.set(e.x, e.y, e.z);
    e.root.rotation.y = e.yaw;
  }
  for (let i = enemies.length - 1; i >= 0; i--) {
    if (enemies[i].gone) enemies.splice(i, 1);
  }
}

let lastResultWasLoss = false;

// When the player dies the run is over: no respawn, show YOU LOSE and the saved highscore.
function showGameOver() {
  if (ggWinOpen) return;
  ggWinOpen = true;
  lastResultWasLoss = true;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false; drag = null; dragRight = null;
  releaseTouchControls();
  for (const k of Object.keys(keys)) keys[k] = false;
  if (emoteMenuOpen) closeEmoteMenu(false);
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  const mode = gameMode;
  const mapId = currentMapId;
  const mi = mapInfo(mapId);
  const round = currentRoundReached();
  const recRound = mode === 'battlefield' ? Math.max(1, bf.blue | 0) : round;
  const recScore = mode === 'battlefield' ? Math.max(0, bf.kills | 0) : score;
  const rec = recordHighscore(mapId, mode, recRound, recScore);
  if (vanguard && vanguard.isActive() && vanguard.getMatch()?.mode === 'crossplay') vanguard.finishCrossplayMatch({ won: false, mode, seconds: elapsed, score: recScore });
  const newRecord = (recRound > 0 && recRound >= rec.round) || (recScore > 0 && recScore >= rec.score);
  if (winKickerEl) winKickerEl.textContent = `GAME OVER · ${mi.name.toUpperCase()} · ${modeLabel(mode)}`;
  if (winTitleEl) winTitleEl.textContent = 'YOU LOSE';
  if (winSubEl) winSubEl.textContent = 'You died. There is no respawn — this run is over. Try again to beat your highscore.';
  if (winStatL1El) winStatL1El.textContent = mode === 'battlefield' ? 'BLUE SCORE' : 'ROUND REACHED';
  if (winStatL2El) winStatL2El.textContent = mode === 'battlefield' ? 'YOUR KILLS' : 'FINAL SCORE';
  if (ggWinScoreEl) ggWinScoreEl.textContent = String(mode === 'battlefield' ? bf.blue : round);
  if (ggWinKillsEl) ggWinKillsEl.textContent = String(mode === 'battlefield' ? bf.kills : score);
  if (winRecordsEl) {
    winRecordsEl.innerHTML = `BEST ON ${mi.name.toUpperCase()} · ${modeLabel(mode)}<br>BEST ROUND <b>${rec.round}</b> · BEST SCORE <b>${rec.score}</b>${newRecord ? ' · <span class="new-record">NEW RECORD!</span>' : ''}`;
  }
  if (ggWinAgainBtn) ggWinAgainBtn.textContent = 'TRY AGAIN';
  if (ggWinMenuBtn) ggWinMenuBtn.textContent = 'CHANGE MAP / MODE';
  if (ggWinEl) { ggWinEl.classList.remove('hidden'); ggWinEl.classList.add('lose'); ggWinEl.setAttribute('aria-hidden', 'false'); }
  document.body.classList.add('gg-won');
  updateGunGameHud();
}

function applyPlayerDamage(dmg, kind = 'bullet') {
  if (!started || player.downT > 0 || ggWinOpen || gameMode === 'multiplayer' || (!mapInfo(currentMapId).hostile && !isZombieMode() && !isVanguardMode())) return;
  const vgMult = vanguard ? vanguard.incomingDamageMult(kind) : 1;
  dmg *= vgMult;
  if (dmg <= 0) return;
  player.hp = Math.max(0, player.hp - dmg);
  player.lastDamage = elapsed;
  damageFlash = 1;
  view.shake = Math.min(1, view.shake + 0.45);
  playHurt();
  if (player.hp <= 0) {
    player.hp = 0;
    document.body.classList.add('down');
    releaseTouchControls();
    mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false;
    for (const k of Object.keys(keys)) keys[k] = false;
    if (emoteMenuOpen) closeEmoteMenu(false);
    if (isVanguardMode()) {
      // Vanguard modes respawn the player instead of ending the run.
      player.downT = 2.6;
      if (vanguard) vanguard.onPlayerDeath();
      showToast('YOU ARE DOWN · respawning in 2.6s', 1600);
      return;
    }
    player.downT = 99999;
    if (gameMode === 'battlefield') {
      bf.deaths += 1;
      bf.won = 'red';
      bf.wonOpen = true;
    }
    if (currentMapId === 'sandbox') sandboxDeaths += 1;
    showGameOver();
  }
}

/* ------------------------------------------------------------------ */
/* Battlefield mode: Blue (you + friendly bots) vs Red (enemy bots)    */
/* ------------------------------------------------------------------ */
const BF_GOAL = 30;
const BF_PISTOL = WEAPON_DEFS.length; // Gun Game pistol 1 (index 7)
const BF_TEAM_COLORS = { neutral: 0xcfd3d8, blue: 0x3f8cff, red: 0xff4a3a };
const bf = {
  active: false, blue: 0, red: 0, won: null, wonOpen: false,
  flags: [], pickups: [], root: null, trickleT: 0, kills: 0, deaths: 0,
  carried: [BF_PISTOL, -1], blueSpawns: [], redSpawns: [], promptIdx: -1, markerEls: [],
};
const bfBarEl = $('#bfBar');
const bfBlueScoreEl = $('#bfBlueScore');
const bfRedScoreEl = $('#bfRedScore');
const bfBlueFillEl = $('#bfBlueFill');
const bfRedFillEl = $('#bfRedFill');
const bfGoalEl = $('#bfGoal');
const bfFlagEls = [...document.querySelectorAll('.bf-flag')];
const bfMarkersEl = $('#bfMarkers');
const bfFlagPos = new THREE.Vector3();
const bfFlagDir = new THREE.Vector3();
const bfCamDir = new THREE.Vector3();
const pickupPromptEl = $('#pickupPrompt');
const pickupTextEl = $('#pickupText');
const pickupKeyEl = $('#pickupKey');
const winKickerEl = $('#winKicker');
const winTitleEl = $('#winTitle');
const winSubEl = $('#winSub');
const winStatL1El = $('#winStatL1');
const winStatL2El = $('#winStatL2');
const winRecordsEl = $('#winRecords');

function bfState() {
  return {
    active: bf.active, mode: gameMode, map: currentMapId, blue: bf.blue, red: bf.red, goal: BF_GOAL, won: bf.won, wonOpen: bf.wonOpen,
    kills: bf.kills, deaths: bf.deaths, carried: [...bf.carried], weaponIndex: weapon.index, weaponName: weapon.def.name,
    flags: bf.flags.map((f) => ({ id: f.id, x: f.x, z: f.z, owner: f.owner, progress: +f.progress.toFixed(2), contested: f.contested })),
    pickups: bf.pickups.map((p) => ({ x: p.x, z: p.z, def: p.def, name: p.name, taken: p.taken, respawn: +p.respawn.toFixed(1) })),
    prompt: bf.promptIdx >= 0 ? bf.pickups[bf.promptIdx].name : '',
    bots: enemies.filter((e) => e.team).map((e) => ({ team: e.team, hp: Math.round(e.hp), dead: e.dead, x: +e.x.toFixed(1), z: +e.z.toFixed(1), respawn: +e.respawn.toFixed(1) })),
    playerHp: Math.round(player.hp), downT: +player.downT.toFixed(2), playerX: +player.pos.x.toFixed(1), playerZ: +player.pos.z.toFixed(1),
    hud: {
      barVisible: !!(bfBarEl && !bfBarEl.classList.contains('hidden')),
      blueText: bfBlueScoreEl ? bfBlueScoreEl.textContent : '', redText: bfRedScoreEl ? bfRedScoreEl.textContent : '',
      promptVisible: !!(pickupPromptEl && !pickupPromptEl.classList.contains('hidden')), promptText: pickupTextEl ? pickupTextEl.textContent : '',
      promptKey: pickupKeyEl ? pickupKeyEl.textContent : '',
      markers: bf.markerEls.filter((el) => el.style.display !== 'none').length,
    },
  };
}

function bfPaintFlag(f) {
  const col = BF_TEAM_COLORS[f.owner] || BF_TEAM_COLORS.neutral;
  if (f.clothMat) f.clothMat.color.setHex(col);
  if (f.ringMat) f.ringMat.color.setHex(col);
  if (f.beaconMat) f.beaconMat.color.setHex(col);
}

function bfClear() {
  bf.active = false;
  bf.wonOpen = false;
  if (bf.root) { scene.remove(bf.root); bf.root = null; }
  bf.flags = []; bf.pickups = []; bf.promptIdx = -1; bf.markerEls = [];
  if (bfBarEl) bfBarEl.classList.add('hidden');
  if (bfMarkersEl) { bfMarkersEl.classList.add('hidden'); bfMarkersEl.innerHTML = ''; }
  if (pickupPromptEl) pickupPromptEl.classList.add('hidden');
}

function bfEquip(idx, silent = false) {
  const d = ALL_WEAPON_DEFS[idx];
  if (!d) return;
  weapon.index = idx;
  ammo[idx].mag = d.magSize || 0;
  ammo[idx].reserve = d.reserve || 0;
  weapon.reloading = 0;
  weapon.autoReloadAt = 0;
  weapon.drawT = DRAW_TIME;
  weapon.drawn = true;
  weapon.ads = 0;
  weapon.cooldown = Math.max(weapon.cooldown, 0.2);
  if (emote) { emote = null; updateEmoteButtons(); }
  if (!silent) playDraw();
  updateWeaponModels();
  pulseWeaponPanel();
}

function setupBattlefield(m) {
  bfClear();
  if (currentMapId !== 'battlefield' || gameMode !== 'battlefield') return;
  bf.active = true;
  bf.blue = 0; bf.red = 0; bf.won = null; bf.wonOpen = false; bf.trickleT = 0; bf.kills = 0; bf.deaths = 0;
  bf.carried = [BF_PISTOL, -1];
  bf.blueSpawns = (m.blueSpawns || [[0, 47]]).map((s) => [s[0], s[1]]);
  bf.redSpawns = (m.redSpawns || [[0, -47]]).map((s) => [s[0], s[1]]);
  bf.root = new THREE.Group();
  bf.root.name = 'BattlefieldObjects';
  scene.add(bf.root);
  // Capture flags (the map builds the poles, cloths and rings; the mode recolours them).
  bf.flags = (m.flags || []).map((f) => ({ id: f.id, x: f.x, z: f.z, y: f.y || 0, r: f.r || 6, owner: 'neutral', progress: 0, contested: false, cloth: f.cloth, clothMat: f.clothMat, ringMat: f.ringMat, beaconMat: f.beaconMat }));
  for (const f of bf.flags) bfPaintFlag(f);
  // Gun pickups on crates and tables.
  bf.pickups = (m.pickups || []).map((p, i) => {
    const def = ALL_WEAPON_DEFS[p.def];
    const gy = groundHeight(p.x, p.z);
    const g = new THREE.Group();
    g.position.set(p.x, gy + p.y, p.z);
    const model = buildWeaponModel(def);
    model.scale.setScalar(1.15);
    model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    model.rotation.set(0, Math.PI * 0.5, 0.3);
    g.add(model);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.78, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, gy + 0.07, p.z);
    bf.root.add(g, ring);
    return { x: p.x, z: p.z, y: gy + p.y, def: p.def, name: def.name, group: g, ring, ringMat, taken: false, respawn: 0, idx: i };
  });
  // Teams: 4 friendly blue bots and 6 enemy red bots.
  enemyRoot = new THREE.Group();
  enemyRoot.name = 'Enemies';
  scene.add(enemyRoot);
  for (let i = 0; i < 4; i++) {
    const s = bf.blueSpawns[i % bf.blueSpawns.length];
    const e = createEnemy({ x: s[0], z: s[1], patrol: [[s[0], s[1]]] }, i, false, false, 'blue');
    e.y = groundHeight(e.x, e.z);
    e.root.position.set(e.x, e.y, e.z);
  }
  for (let i = 0; i < 6; i++) {
    const s = bf.redSpawns[i % bf.redSpawns.length];
    const e = createEnemy({ x: s[0], z: s[1], patrol: [[s[0], s[1]]] }, 100 + i, false, false, 'red');
    e.y = groundHeight(e.x, e.z);
    e.root.position.set(e.x, e.y, e.z);
  }
  bfEquip(BF_PISTOL, true);
  updateWeaponLockUi();
  updateBattlefieldHud();
}

function bfTryPickup() {
  if (gameMode !== 'battlefield' || !bf.active || player.downT > 0) return false;
  const i = bf.promptIdx;
  if (i < 0) return false;
  return bfTakePickup(i);
}

function bfTakePickup(i) {
  const p = bf.pickups[i];
  if (!p || p.taken) return false;
  p.taken = true;
  p.respawn = 25;
  p.group.visible = false;
  p.ring.visible = false;
  bf.carried[1] = p.def;
  bfEquip(p.def);
  updateWeaponLockUi();
  playPickup();
  const switchHint = inputMode.current === 'touch' ? 'Tap 2 to switch back to it' : inputMode.current === 'pad' ? 'Press RB to switch back to it' : 'Press 2 to switch back to it';
  showToast(`PICKED UP ${p.name} · ${switchHint}`, 2000);
  bf.promptIdx = -1;
  updateBattlefieldHud();
  return true;
}

function bfAddScore(team, n, why = '') {
  if (gameMode !== 'battlefield' || !bf.active || bf.won) return;
  if (team === 'blue') bf.blue = Math.min(BF_GOAL, bf.blue + n);
  else bf.red = Math.min(BF_GOAL, bf.red + n);
  if (why) showToast(`${team === 'blue' ? 'BLUE' : 'RED'} +${n} · ${why}`, 1100);
  updateBattlefieldHud();
  if (bf.blue >= BF_GOAL) bfWin('blue');
  else if (bf.red >= BF_GOAL) bfWin('red');
}

function bfWin(team) {
  if (bf.won) return;
  bf.won = team;
  bf.wonOpen = true;
  ggWinOpen = true;
  lastResultWasLoss = false;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false; drag = null; dragRight = null;
  for (const k of Object.keys(keys)) keys[k] = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  const win = team === 'blue';
  if (vanguard && vanguard.isActive() && vanguard.getMatch()?.mode === 'crossplay') vanguard.finishCrossplayMatch({ won: win, mode: 'battlefield', seconds: elapsed, score: bf.kills });
  const bfMapId = isMapId(currentMapId) ? currentMapId : 'battlefield';
  const rec = recordHighscore(bfMapId, 'battlefield', Math.max(1, bf.blue), bf.kills);
  if (winKickerEl) winKickerEl.textContent = `BATTLEFIELD · BLUE ${bf.blue} — ${bf.red} RED`;
  if (winTitleEl) winTitleEl.textContent = win ? 'VICTORY!' : 'DEFEAT';
  if (winSubEl) winSubEl.textContent = win ? 'Blue team reached the score goal first. Good fight, soldier.' : 'Red team reached the score goal first. Try again and hold the flags.';
  if (winStatL1El) winStatL1El.textContent = 'BLUE SCORE';
  if (winStatL2El) winStatL2El.textContent = 'YOUR KILLS';
  if (ggWinScoreEl) ggWinScoreEl.textContent = String(bf.blue);
  if (ggWinKillsEl) ggWinKillsEl.textContent = String(bf.kills);
  if (winRecordsEl) winRecordsEl.innerHTML = `BEST ON ${mapInfo(bfMapId).name.toUpperCase()} · BATTLEFIELD<br>BEST ROUND <b>${rec.round}</b> · BEST SCORE <b>${rec.score}</b>`;
  if (ggWinAgainBtn) ggWinAgainBtn.textContent = 'PLAY AGAIN';
  if (ggWinMenuBtn) ggWinMenuBtn.textContent = 'CHANGE MAP / MODE';
  if (ggWinEl) { ggWinEl.classList.remove('hidden'); ggWinEl.classList.remove('lose'); ggWinEl.setAttribute('aria-hidden', 'false'); }
  document.body.classList.add('gg-won');
  playFanfare();
  updateBattlefieldHud();
}

function bfRestart() {
  if (gameMode !== 'battlefield') return;
  hideGunGameWin();
  bf.wonOpen = false;
  resetScore();
  bf.blue = 0; bf.red = 0; bf.won = null; bf.trickleT = 0; bf.kills = 0; bf.deaths = 0;
  bf.carried = [BF_PISTOL, -1];
  for (const f of bf.flags) { f.owner = 'neutral'; f.progress = 0; f.contested = false; bfPaintFlag(f); }
  for (const p of bf.pickups) { p.taken = false; p.respawn = 0; p.group.visible = true; p.ring.visible = true; }
  for (const e of enemies) {
    if (!e.team) continue;
    e.dead = false; e.hp = e.maxHp; e.deathT = 0; e.deathFall = 0; e.deathSink = 0; e.spawnK = 0; e.burstLeft = 0; e.alerted = false; e.reactT = 0; e.fireTimer = 1.2; e.bfTarget = null; e.bfGoal = null;
    const list = e.team === 'blue' ? bf.blueSpawns : bf.redSpawns;
    const s = list[Math.floor(Math.random() * list.length)];
    e.x = s[0]; e.z = s[1]; e.y = groundHeight(e.x, e.z); e.spawnX = e.x; e.spawnZ = e.z;
    e.root.visible = true; e.root.rotation.set(0, 0, 0); e.root.position.set(e.x, e.y, e.z); e.root.scale.setScalar(1);
    if (e.mixer) e.mixer.stopAllAction();
    playEnemyAction(e, 'Idle', 0.05);
  }
  bfEquip(BF_PISTOL, true);
  updateWeaponLockUi();
  lastResultWasLoss = false;
  player.downT = 0; player.hp = player.maxHp; document.body.classList.remove('down'); resetPlayer();
  updateBattlefieldHud();
  showToast('BATTLEFIELD · New match. You start with a pistol. First team to 30 wins!', 3000);
  if (started && !isTouch && !NOLOCK) requestLock();
}

function updateBattlefield(dt) {
  if (!bf.active) return;
  const px = player.pos.x, pz = player.pos.z;
  // Flags: a team captures a flag by standing in its ring while the other team is not there.
  for (const f of bf.flags) {
    let blue = 0, red = 0;
    if (player.downT <= 0 && Math.hypot(px - f.x, pz - f.z) < f.r) blue += 1;
    for (const e of enemies) {
      if (!e.team || e.dead) continue;
      if (Math.hypot(e.x - f.x, e.z - f.z) < f.r) { if (e.team === 'blue') blue += 1; else red += 1; }
    }
    f.contested = blue > 0 && red > 0;
    if (!f.contested && (blue > 0 || red > 0)) {
      const dir = blue > 0 ? 1 : -1;
      const rate = 0.25 + 0.05 * Math.min(3, (blue > 0 ? blue : red) - 1);
      f.progress = THREE.MathUtils.clamp(f.progress + dir * rate * dt, -1, 1);
      const newOwner = f.progress >= 1 ? 'blue' : f.progress <= -1 ? 'red' : 'neutral';
      if (newOwner !== f.owner) {
        const was = f.owner;
        f.owner = newOwner;
        bfPaintFlag(f);
        if (newOwner === 'blue' || newOwner === 'red') bfAddScore(newOwner, 2, `FLAG ${f.id} CAPTURED`);
        else if (was !== 'neutral') showToast(`FLAG ${f.id} NEUTRALISED`, 1000);
      }
    }
    if (f.cloth) f.cloth.rotation.y = Math.sin(elapsed * 1.6 + f.x) * 0.18;
  }
  // Each flag a team holds gives 1 point every 6 seconds.
  bf.trickleT += dt;
  if (bf.trickleT >= 6) {
    bf.trickleT -= 6;
    const b = bf.flags.filter((f) => f.owner === 'blue').length;
    const r = bf.flags.filter((f) => f.owner === 'red').length;
    if (b > 0) bfAddScore('blue', b);
    if (r > 0) bfAddScore('red', r);
  }
  // Pickups: respawn timers, bob animation and the pickup prompt.
  let best = -1, bestD = 2.7;
  for (const p of bf.pickups) {
    if (p.taken) {
      p.respawn -= dt;
      if (p.respawn <= 0) { p.taken = false; p.group.visible = true; p.ring.visible = true; }
      continue;
    }
    p.group.rotation.y += dt * 0.9;
    p.group.position.y = p.y + Math.sin(elapsed * 2.2 + p.idx) * 0.06;
    const d = Math.hypot(px - p.x, pz - p.z);
    if (d < bestD && player.downT <= 0) { bestD = d; best = p.idx; }
  }
  bf.promptIdx = best;
  if (pickupPromptEl) {
    const show = best >= 0 && !bf.won;
    pickupPromptEl.classList.toggle('hidden', !show);
    if (show) {
      const txt = `PICK UP ${bf.pickups[best].name}`;
      if (pickupTextEl.textContent !== txt) pickupTextEl.textContent = txt;
      const key = inputMode.current === 'touch' ? 'TAP' : inputMode.current === 'pad' ? 'A' : 'E';
      if (pickupKeyEl && pickupKeyEl.textContent !== key) pickupKeyEl.textContent = key;
    }
  }
  updateBattlefieldHud();
}

function updateBattlefieldHud() {
  const on = gameMode === 'battlefield' && bf.active;
  if (bfBarEl) {
    bfBarEl.classList.toggle('hidden', !on);
    bfBarEl.setAttribute('aria-hidden', on ? 'false' : 'true');
  }
  if (bfMarkersEl) bfMarkersEl.classList.toggle('hidden', !on);
  if (!on) {
    if (pickupPromptEl) pickupPromptEl.classList.add('hidden');
    return;
  }
  if (bfBlueScoreEl && bfBlueScoreEl.textContent !== String(bf.blue)) bfBlueScoreEl.textContent = String(bf.blue);
  if (bfRedScoreEl && bfRedScoreEl.textContent !== String(bf.red)) bfRedScoreEl.textContent = String(bf.red);
  if (bfBlueFillEl) bfBlueFillEl.style.width = `${Math.round((bf.blue / BF_GOAL) * 100)}%`;
  if (bfRedFillEl) bfRedFillEl.style.width = `${Math.round((bf.red / BF_GOAL) * 100)}%`;
  if (bfGoalEl) bfGoalEl.textContent = `FIRST TO ${BF_GOAL}`;
  for (const el of bfFlagEls) {
    const f = bf.flags.find((x) => x.id === el.dataset.flag);
    const owner = f ? f.owner : 'neutral';
    el.classList.toggle('blue', owner === 'blue');
    el.classList.toggle('red', owner === 'red');
  }
  // Objective markers: each letter sits on its flag pole, just above the pole with the
  // flag. Hide it when the flag is off-screen, behind the camera, or off the map; never
  // clamp it to the screen edge (that left A/B/C floating in the void).
  if (bfMarkersEl) {
    if (bf.markerEls.length !== bf.flags.length) {
      bfMarkersEl.innerHTML = '';
      bf.markerEls = bf.flags.map((f) => {
        const el = document.createElement('div');
        el.className = 'bf-marker';
        el.innerHTML = `<span class="bf-m-letter">${f.id}</span><span class="bf-m-dist"></span>`;
        bfMarkersEl.appendChild(el);
        return el;
      });
    }
    const w = window.innerWidth, h = window.innerHeight;
    const mapClamp = getMapClamp();
    camera.getWorldDirection(bfCamDir);
    for (let i = 0; i < bf.flags.length; i++) {
      const f = bf.flags[i];
      const el = bf.markerEls[i];
      const inMap = !mapClamp || (f.x >= mapClamp.minX && f.x <= mapClamp.maxX && f.z >= mapClamp.minZ && f.z <= mapClamp.maxZ);
      const poleTop = (f.y || 0) + 6.6;
      bfFlagPos.set(f.x, poleTop + 0.75, f.z);
      bfFlagDir.copy(bfFlagPos).sub(camera.position);
      const inFront = bfFlagDir.dot(bfCamDir) > 0.1;
      tmpV1.copy(bfFlagPos).project(camera);
      const sx = (tmpV1.x * 0.5 + 0.5) * w;
      const sy = (-tmpV1.y * 0.5 + 0.5) * h;
      const visible = inMap && inFront && tmpV1.z >= -1 && tmpV1.z <= 1 && sx >= 0 && sx <= w && sy >= 0 && sy <= h;
      el.style.display = visible ? '' : 'none';
      if (!visible) continue;
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
      el.style.opacity = '1';
      el.classList.toggle('blue', f.owner === 'blue');
      el.classList.toggle('red', f.owner === 'red');
      const dEl = el.lastChild;
      const dtxt = `${Math.round(Math.hypot(player.pos.x - f.x, player.pos.z - f.z))}m`;
      if (dEl.textContent !== dtxt) dEl.textContent = dtxt;
    }
  }
}

function bfNearestEnemy(e) {
  let best = null, bestD = 1e9;
  if (e.team === 'red') {
    if (player.downT <= 0) {
      const d = Math.hypot(player.pos.x - e.x, player.pos.z - e.z);
      if (d < bestD) { bestD = d; best = { isPlayer: true, x: player.pos.x, y: player.pos.y, z: player.pos.z }; }
    }
    for (const o of enemies) {
      if (o.team !== 'blue' || o.dead) continue;
      const d = Math.hypot(o.x - e.x, o.z - e.z);
      if (d < bestD) { bestD = d; best = { isPlayer: false, bot: o, x: o.x, y: o.y, z: o.z }; }
    }
  } else {
    for (const o of enemies) {
      if (o.team !== 'red' || o.dead) continue;
      const d = Math.hypot(o.x - e.x, o.z - e.z);
      if (d < bestD) { bestD = d; best = { isPlayer: false, bot: o, x: o.x, y: o.y, z: o.z }; }
    }
  }
  if (best) best.dist = bestD;
  return best;
}

function bfDamageBot(bot, dmg) {
  if (bot.dead) return;
  bot.hp -= dmg;
  bot.flash = 1;
  bot.hitT = 0.2;
  if (bot.hp <= 0) {
    bot.hp = 0;
    bot.dead = true;
    bot.deathT = 2.2; bot.deathFall = 0; bot.deathSink = 0;
    bot.respawn = 5;
    bot.bar.group.visible = false;
    bot.flashSprite.visible = false;
    playEnemyAction(bot, 'Death', 0.1, true);
    spawnDeathBurst(bot.x, bot.y, bot.z, bot.team === 'blue' ? 0x7fb6ff : 0xff8a4a);
    bfAddScore(bot.team === 'blue' ? 'red' : 'blue', 1);
  }
}

function bfBotShoot(e, tgt) {
  const eye = new THREE.Vector3(e.x, e.y + 1.42, e.z);
  const target = new THREE.Vector3(tgt.x, tgt.y + 1.15, tgt.z);
  const dir = target.clone().sub(eye).normalize();
  const muzzle = eye.clone().addScaledVector(dir, 0.55);
  const dist = tgt.dist;
  let acc = (dist < 10 ? 0.3 : dist < 20 ? 0.2 : 0.12) * (e.accMul || 1);
  if (tgt.isPlayer) {
    const pspeed = Math.hypot(player.vel.x, player.vel.z);
    if (pspeed > 4) acc *= 0.72;
  } else acc *= 1.6;
  const hit = Math.random() < acc;
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, dir).normalize();
  let aim;
  if (hit) aim = target.clone().addScaledVector(right, (Math.random() - 0.5) * 0.25).addScaledVector(up, (Math.random() - 0.5) * 0.25);
  else {
    const off = 0.6 + Math.random() * 1.3;
    const a = Math.random() * Math.PI * 2;
    aim = target.clone().addScaledVector(right, Math.cos(a) * off).addScaledVector(up, Math.sin(a) * off * 0.7);
  }
  const shotDir = aim.clone().sub(muzzle).normalize();
  const wh = raycastWorld(muzzle, shotDir, 80);
  const end = wh.hit ? new THREE.Vector3(wh.x, wh.y, wh.z) : muzzle.clone().addScaledVector(shotDir, 60);
  const blocked = wh.hit && wh.dist < dist - 0.5;
  if (hit && !blocked) {
    const dmg = (7 + Math.random() * 4) * (e.dmgMul || 1);
    if (tgt.isPlayer) applyPlayerDamage(dmg);
    else if (tgt.bot && !tgt.bot.dead) bfDamageBot(tgt.bot, dmg * 5);
    end.copy(aim);
  }
  spawnTracer(muzzle, end);
  if (wh.hit && (!hit || blocked)) spawnImpact(end, new THREE.Vector3(wh.nx, wh.ny, wh.nz), wh.ny > 0.7 ? 'ground' : 'wall');
  e.flashSprite.position.copy(muzzle);
  e.flashSprite.material.rotation = Math.random() * 6.28;
  e.flashSprite.visible = true;
  e.flashT = 0.05;
  playShot(e.botSound || 'ak', 0.3);
}

function updateBattlefieldBot(e, dt) {
  const px = player.pos.x, pz = player.pos.z;
  const dPlayer = Math.hypot(px - e.x, pz - e.z);
  // HP bar: blue for friendly bots, red for enemy bots.
  e.bar.group.position.set(e.x, e.y + 2.06, e.z);
  e.bar.group.quaternion.copy(camera.quaternion);
  e.bar.group.visible = dPlayer < 30 && (e.hp < e.maxHp || e.alerted);
  const hpK = Math.max(0, e.hp / e.maxHp);
  e.bar.fill.scale.x = hpK;
  e.bar.fill.material.color.setHex(e.team === 'blue' ? 0x4f8cff : 0xff4a3a);
  if (e.hitT > 0) e.hitT -= dt;
  // Pick a target every 0.4 s.
  e.bfScanT = (e.bfScanT || 0) - dt;
  if (e.bfScanT <= 0) {
    e.bfScanT = 0.4;
    const t = bfNearestEnemy(e);
    e.bfTarget = null;
    if (t && t.dist < 42) {
      const eye = eV1.set(e.x, e.y + 1.5, e.z);
      const tp = eV2.set(t.x, t.y + 1.2, t.z);
      if (hasLOS(eye, tp, t.dist)) e.bfTarget = t;
    }
  }
  let tgt = e.bfTarget;
  if (tgt && !tgt.isPlayer && tgt.bot && tgt.bot.dead) { tgt = null; e.bfTarget = null; }
  if (tgt) {
    const dx = tgt.x - e.x, dz = tgt.z - e.z;
    const dist = Math.hypot(dx, dz);
    e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 4.2);
    if (!e.alerted) { e.alerted = true; e.reactT = (0.7 + Math.random() * 0.5) * (e.reactMul || 1); e.fireTimer = e.reactT; e.burstLeft = 0; }
    e.strafeT -= dt;
    if (e.strafeT <= 0) { e.strafeT = 1.2 + Math.random() * 1.8; e.strafeDir = Math.random() < 0.5 ? -1 : 1; }
    const fwdX = Math.sin(e.yaw), fwdZ = Math.cos(e.yaw);
    const rightX = Math.cos(e.yaw), rightZ = -Math.sin(e.yaw);
    let mvx = rightX * e.strafeDir * 0.6, mvz = rightZ * e.strafeDir * 0.6;
    if (dist > 16) { mvx += fwdX; mvz += fwdZ; }
    else if (dist < 5) { mvx -= fwdX * 0.8; mvz -= fwdZ * 0.8; }
    const ml = Math.hypot(mvx, mvz);
    if (ml > 0.01 && e.hitT <= 0) {
      const sp = 1.35 * (e.spdMul || 1) * dt;
      const moved = enemyStep(e, (mvx / ml) * sp, (mvz / ml) * sp, px, pz, 0);
      if (!moved) { e.strafeDir *= -1; e.strafeT = 0.8; }
      playEnemyAction(e, 'Walk', 0.2);
    } else playEnemyAction(e, 'Fight Idle', 0.25);
    if (e.reactT > 0) e.reactT -= dt;
    else {
      e.fireTimer -= dt;
      if (e.fireTimer <= 0) {
        if (e.burstLeft <= 0) e.burstLeft = 2 + Math.floor(Math.random() * 2);
        tgt.dist = dist;
        bfBotShoot(e, tgt);
        e.burstLeft -= 1;
        e.fireTimer = (e.burstLeft > 0 ? 0.2 : 1.3 + Math.random() * 1.1) * (e.fireMul || 1);
      }
    }
  } else {
    e.alerted = false;
    // Walk to the nearest flag not owned by this team.
    e.bfGoalT = (e.bfGoalT || 0) - dt;
    if (!e.bfGoal || e.bfGoalT <= 0) {
      e.bfGoalT = 3.0;
      let best = null, bestD = 1e9;
      for (const f of bf.flags) {
        if (f.owner === e.team) continue;
        const d = Math.hypot(f.x - e.x, f.z - e.z);
        if (d < bestD) { bestD = d; best = f; }
      }
      e.bfGoal = best || bf.flags[Math.floor(Math.random() * bf.flags.length)] || null;
    }
    const g = e.bfGoal;
    // Stuck check: if the bot has not moved for a second, walk around the obstacle.
    e.bfStuckT = (e.bfStuckT || 0) + dt;
    if (e.bfStuckT >= 1.0) {
      const movedD = Math.hypot(e.x - (e.bfLastX ?? e.x), e.z - (e.bfLastZ ?? e.z));
      e.bfLastX = e.x; e.bfLastZ = e.z; e.bfStuckT = 0;
      if (movedD < 0.25 && !e.bfDetour && g) {
        const base = Math.atan2(g.x - e.x, g.z - e.z);
        const side = e.strafeDir || 1;
        for (const off of [1.57 * side, -1.57 * side, 2.2 * side, -2.2 * side, 2.8 * side, -2.8 * side]) {
          const a = base + off;
          const tx = e.x + Math.sin(a) * 4.5, tz = e.z + Math.cos(a) * 4.5;
          if (isFreeAt(tx, tz, 0.35, 0) && isFreeAt((e.x + tx) / 2, (e.z + tz) / 2, 0.35, 0)) { e.bfDetour = { x: tx, z: tz, t: 2.6 }; break; }
        }
        if (!e.bfDetour) e.strafeDir = -side;
      }
    }
    let gx = 0, gz = 0, hasGoal = false;
    if (e.bfDetour) {
      e.bfDetour.t -= dt;
      gx = e.bfDetour.x; gz = e.bfDetour.z; hasGoal = true;
      if (e.bfDetour.t <= 0 || Math.hypot(gx - e.x, gz - e.z) < 0.6) { e.bfDetour = null; hasGoal = false; }
    }
    if (!hasGoal && g) {
      gx = g.x + Math.sin(e.id * 2.1) * 2.2; gz = g.z + Math.cos(e.id * 1.7) * 2.2; hasGoal = true;
    }
    if (hasGoal) {
      const dx = gx - e.x, dz = gz - e.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.9) {
        e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 3.6);
        const sp = 1.6 * (e.spdMul || 1) * dt;
        let moved = enemyStep(e, (dx / d) * sp, (dz / d) * sp, px, pz, 0);
        if (!moved) {
          const base = Math.atan2(dx, dz);
          const side = e.strafeDir || 1;
          for (const off of [0.9 * side, -0.9 * side, 1.6 * side, -1.6 * side]) {
            const a = base + off;
            if (enemyStep(e, Math.sin(a) * sp, Math.cos(a) * sp, px, pz, 0)) { moved = true; break; }
          }
        }
        playEnemyAction(e, moved ? 'Walk' : 'Idle', 0.25);
      } else {
        e.yaw += Math.sin(elapsed * 0.7 + e.id) * dt * 0.8;
        playEnemyAction(e, 'Idle', 0.25);
      }
    }
  }
  e.y = groundHeight(e.x, e.z);
}

/* ------------------------------------------------------------------ */
/* Multiplayer 1v1: rooms, sync, hit feedback, rematch, reconnect      */
/* ------------------------------------------------------------------ */
const MP_GOAL = 1;
const MP_DEFAULT_STATUS = 'Create a room and share the 5-letter code. Your friend types the code and joins. No bots, first person only. One life each, no respawn — the first kill wins.';
const mp = {
  net: null, role: null, method: 'cloud', code: '', active: false, linked: false, linkLost: false, weak: false,
  myScore: 0, theirScore: 0, won: null, wonOpen: false, rematchAsked: false, rematchGot: false,
  pellets: [], lastStateT: 0, lastRecvT: 0, rtt: 0, pingT: 0, feedT: 0,
  remote: null, myChar: 'man', theirChar: 'man', spawns: null, waitAct: 'cancel', manualOffer: '', manualReply: '',
};
const mpEls = {
  panel: $('#mpPanel'), mapName: $('#mpMapName'), create: $('#mpCreate'), codeInput: $('#mpCodeInput'), join: $('#mpJoin'),
  status: $('#mpStatus'), manualToggle: $('#mpManualToggle'), manualBox: $('#mpManualBox'), manualInput: $('#mpManualInput'), manualJoin: $('#mpManualJoin'),
  bar: $('#mpBar'), myScore: $('#mpMyScore'), theirScore: $('#mpTheirScore'), myFill: $('#mpMyFill'), theirFill: $('#mpTheirFill'),
  goal: $('#mpGoal'), meta: $('#mpMeta'), feed: $('#mpFeed'),
  wait: $('#mpWait'), waitTitle: $('#mpWaitTitle'), waitText: $('#mpWaitText'), waitRoomRow: $('#mpWaitRoomRow'), waitRoomCode: $('#mpWaitRoomCode'),
  waitCopy: $('#mpWaitCopy'), waitCodeBox: $('#mpWaitCodeBox'), waitCodeLabel: $('#mpWaitCodeLabel'), waitCode: $('#mpWaitCode'), waitCopyBox: $('#mpWaitCopyBox'),
  waitInputRow: $('#mpWaitInputRow'), waitInputLabel: $('#mpWaitInputLabel'), waitInput: $('#mpWaitInput'), waitConnect: $('#mpWaitConnect'),
  waitMsg: $('#mpWaitMsg'), waitCancel: $('#mpWaitCancel'),
  lost: $('#mpLost'), lostText: $('#mpLostText'), retry: $('#mpRetry'), leave: $('#mpLeave'),
};

function mpSetStatus(text, cls = '') {
  if (!mpEls.status) return;
  mpEls.status.textContent = text;
  mpEls.status.className = 'mp-status' + (cls ? ' ' + cls : '');
}

function mpWaitShow(title, text, opts = {}) {
  if (!mpEls.wait) return;
  mpEls.waitTitle.textContent = title;
  mpEls.waitText.textContent = text;
  mpEls.wait.classList.remove('hidden');
  mpEls.wait.setAttribute('aria-hidden', 'false');
  mpEls.waitRoomRow.classList.toggle('hidden', !opts.room);
  mpEls.waitCodeBox.classList.toggle('hidden', !opts.codeBox);
  mpEls.waitInputRow.classList.toggle('hidden', !opts.inputRow);
  mpEls.waitMsg.textContent = '';
  mpEls.waitMsg.classList.remove('good');
  mpEls.waitCancel.textContent = opts.cancel || 'CANCEL';
  mp.waitAct = opts.act || 'cancel';
  if (opts.codeLabel) mpEls.waitCodeLabel.textContent = opts.codeLabel;
  if (opts.inputLabel) mpEls.waitInputLabel.textContent = opts.inputLabel;
  if (opts.copyLabel) mpEls.waitCopyBox.textContent = opts.copyLabel;
  if (opts.connectLabel) mpEls.waitConnect.textContent = opts.connectLabel;
  if (opts.codeValue !== undefined) mpEls.waitCode.value = opts.codeValue;
  else if (!opts.codeBox) mpEls.waitCode.value = '';
  if (opts.inputValue !== undefined) mpEls.waitInput.value = opts.inputValue;
  else if (!opts.inputRow) mpEls.waitInput.value = '';
}

function mpHideWait() {
  if (!mpEls.wait) return;
  mpEls.wait.classList.add('hidden');
  mpEls.wait.setAttribute('aria-hidden', 'true');
}

function mpWaitMsg(text, good = false) {
  if (!mpEls.waitMsg) return;
  mpEls.waitMsg.textContent = text || '';
  mpEls.waitMsg.classList.toggle('good', !!good);
}

function mpHideLost() {
  if (!mpEls.lost) return;
  mpEls.lost.classList.add('hidden');
  mpEls.lost.setAttribute('aria-hidden', 'true');
}

function mpCopyText(text, btn) {
  if (!text) return;
  const done = () => {
    if (!btn) return;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = 'COPIED!';
    clearTimeout(btn._copyT);
    btn._copyT = setTimeout(() => { btn.textContent = btn.dataset.label || 'COPY'; }, 1500);
  };
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) done();
    } catch (e) { /* ignore */ }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(fallback);
  else fallback();
}

function mpNewNet() {
  if (mp.net) { try { mp.net.dispose(false); } catch (e) { /* ignore */ } }
  mp.net = new Net({ onOpen: mpOnOpen, onMessage: mpOnMessage, onClosed: mpOnClosed, onStatus: mpOnNetStatus });
  return mp.net;
}

function mpResetMatchState() {
  mp.active = false; mp.linked = false; mp.linkLost = false; mp.weak = false;
  mp.myScore = 0; mp.theirScore = 0; mp.won = null; mp.wonOpen = false; mp.rematchAsked = false; mp.rematchGot = false;
  mp.pellets.length = 0; mp.lastStateT = 0; mp.lastRecvT = performance.now(); mp.rtt = 0; mp.pingT = 0; mp.feedT = 0;
  mp.spawns = null; mp.manualOffer = ''; mp.manualReply = '';
  mpClearRemote();
  if (mpEls.feed) mpEls.feed.classList.add('hidden');
}

function mpCreateRoom() {
  if (!assetsReady || gameMode !== 'multiplayer') return;
  mpResetMatchState();
  mp.role = 'host'; mp.method = 'cloud'; mp.myChar = charChoice;
  const net = mpNewNet();
  net.host(makeRoomCode());
  mp.code = net.code;
  mpEls.waitRoomCode.textContent = mp.code;
  mpWaitShow('WAITING FOR PLAYER 2', 'Share this room code with your friend. The match starts when they join.', { room: true, cancel: 'CANCEL', act: 'cancel' });
  mpWaitMsg('Opening room…');
  mpSetStatus(`OPENING ROOM ${mp.code}…`);
  mpEls.manualBox.classList.add('hidden');
}

function mpJoinRoom() {
  if (!assetsReady || gameMode !== 'multiplayer') return;
  const code = normalizeCode(mpEls.codeInput.value);
  if (code.length !== 5) { mpSetStatus('Type the 5-letter room code first.', 'bad'); mpEls.codeInput.focus(); return; }
  mpResetMatchState();
  mp.role = 'guest'; mp.method = 'cloud'; mp.myChar = charChoice; mp.code = code;
  const net = mpNewNet();
  net.join(code);
  mpWaitShow('JOINING ROOM', `Looking for room ${code}…`, { cancel: 'CANCEL', act: 'cancel' });
  mpWaitMsg('Connecting to the room service…');
  mpSetStatus(`JOINING ROOM ${code}…`);
}

async function mpManualStart(keep = false) {
  if (!assetsReady || gameMode !== 'multiplayer') return;
  if (keep) { mp.linkLost = false; mp.linked = false; mp.pellets.length = 0; mp.manualOffer = ''; mp.manualReply = ''; }
  else mpResetMatchState();
  mp.role = 'host'; mp.method = 'manual'; mp.myChar = charChoice;
  const net = mpNewNet();
  mpWaitShow('INVITE CODE', 'Copy this invite code and send it to your friend. Then paste their reply code below.', {
    codeBox: true, codeLabel: 'YOUR INVITE CODE', codeValue: '', copyLabel: 'COPY INVITE CODE',
    inputRow: true, inputLabel: 'PASTE THE REPLY CODE FROM YOUR FRIEND', connectLabel: 'CONNECT', cancel: 'CANCEL', act: 'cancel',
  });
  mpWaitMsg('Making your invite code…');
  mpSetStatus('MAKING INVITE CODE…');
  let offer = null;
  try { offer = await net.manualHost(); } catch (e) { offer = null; }
  if (mp.net !== net) return;
  if (!offer) { mpWaitMsg('Could not make an invite code. Try again.'); return; }
  mp.manualOffer = offer;
  mpEls.waitCode.value = offer;
  mpWaitMsg('Invite code ready. Copy it and send it to your friend.', true);
  mpSetStatus('WAITING FOR YOUR FRIEND TO SEND THE REPLY CODE…');
}

async function mpManualHostConnect() {
  if (!mp.net || mp.role !== 'host' || mp.method !== 'manual') return;
  const code = mpEls.waitInput.value.trim();
  if (!code) { mpWaitMsg('Paste the reply code from your friend first.'); return; }
  mpWaitMsg('Connecting…');
  try { await mp.net.manualHostAccept(code); } catch (e) { mpWaitMsg('That reply code is not valid. Paste the full code from your friend.'); }
}

async function mpManualJoin() {
  if (!assetsReady || gameMode !== 'multiplayer') return;
  const src = (mpEls.waitInput.value || mpEls.manualInput.value || '').trim();
  if (!src) { mpSetStatus('Paste the invite code from the host first.', 'bad'); mpEls.manualInput.focus(); return; }
  mpResetMatchState();
  mp.role = 'guest'; mp.method = 'manual'; mp.myChar = charChoice;
  const net = mpNewNet();
  mpWaitShow('MAKING REPLY CODE', 'Reading the invite code from the host…', { cancel: 'CANCEL', act: 'cancel' });
  mpWaitMsg('Reading the invite code…');
  mpSetStatus('MAKING REPLY CODE…');
  let reply = null;
  try { reply = await net.manualGuestAnswer(src); } catch (e) { reply = null; }
  if (mp.net !== net) return;
  if (!reply) { mpWaitMsg('That is not a valid invite code. Ask the host to copy it again.'); mpSetStatus('That is not a valid invite code.', 'bad'); return; }
  mp.manualReply = reply;
  mpWaitShow('SEND THIS REPLY CODE', 'Send this reply code back to the host. The match starts when they connect.', {
    codeBox: true, codeLabel: 'YOUR REPLY CODE', codeValue: reply, copyLabel: 'COPY REPLY CODE', cancel: 'CANCEL', act: 'cancel',
  });
  mpWaitMsg('Reply code ready. Copy it and send it to the host.', true);
  mpSetStatus('WAITING FOR THE HOST TO CONNECT…');
}

function mpOnNetStatus(state, text) {
  if (state === 'hosting') {
    mp.code = text || mp.code;
    if (mp.active) { mpWaitMsg('Room is open again. Waiting for the other player…', true); return; }
    if (mpEls.waitRoomCode) mpEls.waitRoomCode.textContent = mp.code;
    mpWaitMsg('Room is open. Waiting for player 2…', true);
    mpSetStatus(`ROOM ${mp.code} IS OPEN · WAITING FOR PLAYER 2`, 'good');
  } else if (state === 'joining') {
    mpWaitMsg(`Looking for room ${mp.code}…`);
    mpSetStatus(`LOOKING FOR ROOM ${mp.code}…`);
  } else if (state === 'notfound') {
    if (mp.active) { mpWaitMsg('The host is not back yet. Press RECONNECT again in a moment.'); return; }
    mpHideWait();
    mpSetStatus(`Room ${mp.code} was not found. Check the code and try again.`, 'bad');
    if (mp.net) { mp.net.dispose(false); mp.net = null; }
    mp.role = null;
  } else if (state === 'blocked') {
    if (mp.role === 'host' && !mp.active) { mpManualStart(); return; }
    if (mp.role === 'guest' && !mp.active) {
      mpHideWait();
      mpSetStatus('Room service is blocked on this network. Paste the host\'s invite code below.', 'bad');
      mpEls.manualBox.classList.remove('hidden');
      mpEls.manualInput.focus();
      return;
    }
    mpWaitMsg('Room service is blocked. Use the invite code method.');
  } else if (state === 'error') {
    mpWaitMsg(text ? `Connection error: ${text}` : 'Connection error. Try again.');
  } else if (state === 'failed') {
    mpWaitMsg(mp.active ? 'Could not connect. Ask the host for a new invite code and try again.' : 'Could not connect. Check both codes and try again.');
  } else if (state === 'linked') {
    mpWaitMsg('Linked. Starting…', true);
  } else if (state === 'connecting') {
    mpWaitMsg('Connecting…');
  } else if (state === 'reconnecting') {
    mpSetStatus('Room service reconnecting…');
  } else if (state === 'weak') {
    mp.weak = true;
  }
}

function mpOnOpen() {
  mp.linked = true; mp.weak = false;
  if (mp.active) {
    mpHideLost();
    mpWaitShow('RECONNECTING', 'Linked again. Syncing the match…', { cancel: 'LEAVE MATCH', act: 'leave' });
    mpWaitMsg('Connected. Syncing…', true);
    if (mp.role === 'host') mpSend({ t: 'hello', map: currentMapId, char: mp.myChar, resume: true });
    return;
  }
  if (mp.role === 'host') {
    mpSend({ t: 'hello', map: currentMapId, char: mp.myChar, resume: false });
    mpWaitMsg('Player 2 joined! Starting the match…', true);
    mpSetStatus('PLAYER 2 JOINED · STARTING…', 'good');
  } else {
    mpWaitMsg('Connected! Waiting for the host to start…', true);
    mpSetStatus('CONNECTED · WAITING FOR THE HOST…', 'good');
  }
}

function mpOnClosed(info) {
  const reason = (info && info.reason) || 'closed';
  if (!mp.active) {
    mp.linked = false;
    if (mp.role === 'host' && mp.method === 'cloud' && mp.net) {
      mpWaitMsg('Player 2 left. Share the room code again.', false);
      mpSetStatus(`ROOM ${mp.code} IS OPEN · WAITING FOR PLAYER 2`, '');
    } else if (mp.role === 'guest') {
      mpHideWait();
      mpSetStatus('The connection closed. Try to join again.', 'bad');
    }
    return;
  }
  mpLinkLost(reason);
}

function mpLinkLost(reason) {
  if (mp.linkLost) return;
  mp.linkLost = true; mp.linked = false;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false; drag = null; dragRight = null;
  for (const k of Object.keys(keys)) keys[k] = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  const msg = reason === 'left' || reason === 'closed' ? 'The other player left the match.' : reason === 'failed' ? 'The connection failed.' : reason === 'timeout' ? 'The connection timed out.' : 'The link to the other player dropped.';
  if (mpEls.lostText) mpEls.lostText.textContent = `${msg} You can reconnect or leave.`;
  if (mpEls.lost) { mpEls.lost.classList.remove('hidden'); mpEls.lost.setAttribute('aria-hidden', 'false'); }
  mpHideWait();
  updateMpHud();
}

function mpReconnect() {
  if (!mp.net || !mp.role) { mpLeaveToMenu(); return; }
  mpHideLost();
  if (mp.method === 'cloud') {
    mpWaitShow('RECONNECTING', 'Trying to reach the other player…', { cancel: 'LEAVE MATCH', act: 'leave' });
    if (mp.role === 'host') {
      // The host room stays open after a drop, so the other player can join the same code again.
      if (mp.net.peer && !mp.net.peer.destroyed) mpWaitMsg('Room is still open. Waiting for the other player to join…', true);
      else mp.net.host(mp.code);
    } else {
      mp.net.join(mp.code);
    }
  } else if (mp.role === 'host') {
    mpManualStart(true);
  } else {
    mpWaitShow('RECONNECT', 'Ask the host for a new invite code, then paste it below.', {
      inputRow: true, inputLabel: 'PASTE THE NEW INVITE CODE FROM THE HOST', connectLabel: 'CONNECT', cancel: 'LEAVE MATCH', act: 'leave', inputValue: '',
    });
  }
}

function mpOnMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  mp.lastRecvT = performance.now();
  switch (msg.t) {
    case 'hello': {
      if (mp.role !== 'guest') return;
      mp.theirChar = parseCharId(msg.char);
      if (msg.map && msg.map !== currentMapId && isMapId(msg.map)) { loadMap(msg.map); updateMapUi(); }
      mpSend({ t: 'ready', char: mp.myChar, resume: !!msg.resume });
      if (msg.resume) mpWaitMsg('Syncing the match…', true);
      break;
    }
    case 'ready': {
      if (mp.role !== 'host') return;
      mp.theirChar = parseCharId(msg.char);
      if (msg.resume && mp.active) {
        const sp = mp.spawns || { host: { x: spawn.x, y: groundHeight(spawn.x, spawn.z), z: spawn.z }, guest: { x: spawn.x, y: groundHeight(spawn.x, spawn.z), z: spawn.z }, hostYaw: 0, guestYaw: 0 };
        mpSend({ t: 'start', map: currentMapId, host: sp.host, guest: sp.guest, hostYaw: sp.hostYaw, guestYaw: sp.guestYaw, hostChar: mp.myChar, guestChar: mp.theirChar, resume: true, hs: mp.myScore, gs: mp.theirScore });
        mpResumeMatch();
      } else {
        mpHostStart();
      }
      break;
    }
    case 'start': mpApplyStart(msg); break;
    case 's': mpOnState(msg); break;
    case 'shot': mpOnShot(msg); break;
    case 'knife': mpOnKnife(msg); break;
    case 'hit': mpOnHitAck(msg); break;
    case 'win': if (mp.active && !mp.wonOpen) mpWin(false); break;
    case 'rematchReq':
      mp.rematchGot = true;
      if (mp.rematchAsked) mpRematch();
      else if (mp.wonOpen && winSubEl) winSubEl.textContent = 'Your rival wants a rematch. Press PLAY AGAIN.';
      break;
    case 'rematch':
      if (mp.rematchAsked) mpRematch();
      else mp.rematchGot = true;
      break;
    case 'bye': mpOnClosed({ reason: 'left' }); break;
    case 'p': mpSend({ t: 'q', ts: msg.ts }); break;
    case 'q': if (typeof msg.ts === 'number') { mp.rtt = Math.max(0, Math.round(performance.now() - msg.ts)); updateMpHud(); } break;
    default: break;
  }
}

function mpHostStart() {
  if (mp.role !== 'host' || !mp.net || !mp.net.open) return;
  const sp = mpPickSpawns();
  mp.spawns = sp;
  const msg = { t: 'start', map: currentMapId, host: sp.host, guest: sp.guest, hostYaw: sp.hostYaw, guestYaw: sp.guestYaw, hostChar: mp.myChar, guestChar: mp.theirChar, resume: false, hs: 0, gs: 0 };
  mpSend(msg);
  mpApplyStart(msg);
}

function mpPickSpawns() {
  const hx = spawn.x, hz = spawn.z;
  let best = null, bestD = -1;
  for (let dx = -72; dx <= 72; dx += 2.5) {
    for (let dz = -72; dz <= 72; dz += 2.5) {
      const x = hx + dx, z = hz + dz;
      const d = Math.hypot(dx, dz);
      if (d <= bestD || d < 8) continue;
      if (!isFreeAt(x, z, 0.7, 0)) continue;
      if (!isFreeAt(x + 0.6, z, 0.3, 0) || !isFreeAt(x - 0.6, z, 0.3, 0) || !isFreeAt(x, z + 0.6, 0.3, 0) || !isFreeAt(x, z - 0.6, 0.3, 0)) continue;
      best = { x, z }; bestD = d;
    }
  }
  if (!best) {
    for (const [ox, oz] of [[10, 0], [0, 10], [-10, 0], [0, -10], [14, 14], [-14, 14], [14, -14], [-14, -14]]) {
      if (isFreeAt(hx + ox, hz + oz, 0.7, 0)) { best = { x: hx + ox, z: hz + oz }; break; }
    }
  }
  if (!best) best = { x: hx + 6, z: hz + 6 };
  const host = { x: hx, y: groundHeight(hx, hz), z: hz };
  const guest = { x: best.x, y: groundHeight(best.x, best.z), z: best.z };
  return { host, guest, hostYaw: Math.atan2(guest.x - host.x, guest.z - host.z), guestYaw: Math.atan2(host.x - guest.x, host.z - guest.z) };
}

function mpApplyStart(msg) {
  if (!msg) return;
  if (msg.map && msg.map !== currentMapId && isMapId(msg.map)) { loadMap(msg.map); updateMapUi(); }
  mp.active = true; mp.linked = true; mp.linkLost = false; mp.weak = false;
  mp.won = null; mp.wonOpen = false; mp.rematchAsked = false; mp.rematchGot = false;
  mp.myChar = charChoice;
  const hostChar = parseCharId(msg.hostChar);
  const guestChar = parseCharId(msg.guestChar);
  mp.theirChar = mp.role === 'host' ? guestChar : hostChar;
  const hs = Math.max(0, msg.hs | 0), gs = Math.max(0, msg.gs | 0);
  mp.myScore = mp.role === 'host' ? hs : gs;
  mp.theirScore = mp.role === 'host' ? gs : hs;
  if (msg.host && msg.guest) mp.spawns = { host: msg.host, guest: msg.guest, hostYaw: msg.hostYaw || 0, guestYaw: msg.guestYaw || 0 };
  if (msg.resume) { mpResumeMatch(); return; }
  mpBeginMatch();
}

function mpEnsureStarted() {
  if (started) return;
  started = true;
  window.__nightfall.started = true;
  initAudio();
  overlay.classList.add('gone');
  hud.classList.remove('hidden');
  hud.setAttribute('aria-hidden', 'false');
  if (isTouch) { lockLandscape(); touchUI.classList.remove('hidden'); touchUI.setAttribute('aria-hidden', 'false'); }
}

function mpBeginMatch() {
  mpHideWait(); mpHideLost();
  hideGunGameWin(); ggWinOpen = false;
  mpEnsureStarted();
  setFirstPerson(true, true);
  const sp = mp.spawns || { host: { x: spawn.x, z: spawn.z }, guest: { x: spawn.x, z: spawn.z }, hostYaw: 0, guestYaw: 0 };
  const mine = mp.role === 'host' ? sp.host : sp.guest;
  const myYaw = mp.role === 'host' ? sp.hostYaw : sp.guestYaw;
  player.pos.set(mine.x, typeof mine.y === 'number' ? mine.y : groundHeight(mine.x, mine.z), mine.z);
  player.vel.set(0, 0, 0); player.vy = 0; player.grounded = true;
  player.maxHp = 100; player.hp = 100; player.downT = 0; player.lastDamage = -10;
  damageFlash = 0; view.shake = 0;
  document.body.classList.remove('down');
  player.yaw = myYaw; cam.yaw = myYaw - Math.PI; cam.pitch = 0.05; view.fpPitch = 0;
  cam.target.set(player.pos.x, player.pos.y + 1.42, player.pos.z);
  if (playerRoot) { playerRoot.position.copy(player.pos); playerRoot.rotation.y = player.yaw; }
  weapon.index = 0; weapon.drawn = true; weapon.drawT = DRAW_TIME; weapon.reloading = 0; weapon.cooldown = 0; weapon.ads = 0; weapon.autoReloadAt = 0; weapon.swing = 0;
  mpRefillAmmo();
  updateWeaponModels();
  if (mixer) playAction('Idle', { fade: 0.1 });
  mp.pellets.length = 0; mp.lastStateT = 0; mp.lastRecvT = performance.now(); mp.rtt = 0; mp.pingT = 0;
  mpSetupRemote();
  mpUpdateRemote(0, true);
  mpPushFeed('MATCH STARTED · ONE LIFE · FIRST KILL WINS', false);
  updateMpHud();
  showToast('MULTIPLAYER 1 VS 1 · One life each, no respawn. First kill wins. No bots. Good luck!', 4000);
  requestLock();
  canvas.focus({ preventScroll: true });
}

function mpResumeMatch() {
  mp.active = true; mp.linked = true; mp.linkLost = false; mp.weak = false;
  mpHideLost(); mpHideWait();
  hideGunGameWin(); ggWinOpen = false;
  mpEnsureStarted();
  setFirstPerson(true, true);
  player.downT = 0; document.body.classList.remove('down'); player.hp = player.maxHp; player.lastDamage = -10; damageFlash = 0;
  mpRefillAmmo();
  weapon.drawn = true; weapon.drawT = DRAW_TIME; weapon.reloading = 0;
  updateWeaponModels();
  mp.lastRecvT = performance.now(); mp.lastStateT = 0;
  mpSetupRemote();
  mpSendState(true);
  updateMpHud();
  showToast('Reconnected. Fight on!', 2200);
  requestLock();
}

function mpRefillAmmo() {
  for (let i = 0; i < WEAPON_DEFS.length; i++) {
    const d = WEAPON_DEFS[i];
    ammo[i].mag = d.magSize || 0;
    ammo[i].reserve = d.reserve || 0;
  }
  weapon.reloading = 0;
  weapon.autoReloadAt = 0;
}

function mpOnLocalRespawn() {
  if (!mp.active) return;
  const sp = mp.spawns;
  if (sp) {
    const mine = mp.role === 'host' ? sp.host : sp.guest;
    if (mine) {
      player.pos.set(mine.x, typeof mine.y === 'number' ? mine.y : groundHeight(mine.x, mine.z), mine.z);
      player.vel.set(0, 0, 0); player.vy = 0; player.grounded = true;
      cam.target.set(player.pos.x, player.pos.y + 1.42, player.pos.z);
      if (playerRoot) playerRoot.position.copy(player.pos);
    }
  }
  mpRefillAmmo();
  weapon.drawn = true; weapon.drawT = DRAW_TIME; weapon.reloading = 0; weapon.autoReloadAt = 0;
  updateWeaponModels();
  mpFaceOpponent();
  mpSendState();
  updateMpHud();
}

function mpFaceOpponent() {
  const r = mp.remote;
  if (!r || !r.hasState) return;
  const dx = r.x - player.pos.x, dz = r.z - player.pos.z;
  if (Math.hypot(dx, dz) < 0.05) return;
  player.yaw = Math.atan2(dx, dz);
  cam.yaw = player.yaw - Math.PI;
  cam.pitch = 0.05;
  view.fpPitch = 0;
  if (playerRoot) playerRoot.rotation.y = player.yaw;
}

function mpRematchRequest() {
  if (!mp.wonOpen) return;
  mp.rematchAsked = true;
  if (mp.rematchGot) { mpRematch(); return; }
  mpSend({ t: 'rematchReq' });
  if (winSubEl) winSubEl.textContent = 'Rematch request sent. Waiting for your rival…';
}

function mpRematch() {
  hideGunGameWin(); ggWinOpen = false;
  mp.wonOpen = false; mp.won = null; mp.rematchAsked = false; mp.rematchGot = false;
  mp.myScore = 0; mp.theirScore = 0;
  mp.pellets.length = 0;
  if (mp.role === 'host') mpHostStart();
  else { mpSend({ t: 'rematch' }); showToast('Rematch starting…', 1500); }
  updateMpHud();
}

function mpLeaveToMenu() {
  mpCloseAll();
  hideGunGameWin(); ggWinOpen = false;
  if (started) openMapMenu();
  else showMenuScreen('mp');
  mpSetStatus(MP_DEFAULT_STATUS);
}

function mpCloseAll() {
  if (mp.net) { try { mp.net.dispose(true); } catch (e) { /* ignore */ } mp.net = null; }
  mp.active = false; mp.linked = false; mp.linkLost = false; mp.weak = false; mp.wonOpen = false; mp.won = null;
  mp.role = null; mp.code = ''; mp.pellets.length = 0; mp.rematchAsked = false; mp.rematchGot = false;
  mpClearRemote();
  mpHideWait(); mpHideLost();
  if (ggWinOpen) { ggWinOpen = false; hideGunGameWin(); }
  if (ggWinAgainBtn) ggWinAgainBtn.textContent = 'PLAY AGAIN';
  if (ggWinMenuBtn) ggWinMenuBtn.textContent = 'CHANGE MODE / MAP';
  updateMpHud();
}

function mpCancelRoom() {
  mpCloseAll();
  mpSetStatus(MP_DEFAULT_STATUS);
}

function updateMpHud() {
  const on = gameMode === 'multiplayer' && mp.active;
  if (mpEls.bar) {
    mpEls.bar.classList.toggle('hidden', !on);
    mpEls.bar.setAttribute('aria-hidden', on ? 'false' : 'true');
  }
  if (!on) {
    if (mpEls.feed) mpEls.feed.classList.add('hidden');
    return;
  }
  if (mpEls.myScore && mpEls.myScore.textContent !== String(mp.myScore)) mpEls.myScore.textContent = String(mp.myScore);
  if (mpEls.theirScore && mpEls.theirScore.textContent !== String(mp.theirScore)) mpEls.theirScore.textContent = String(mp.theirScore);
  if (mpEls.myFill) mpEls.myFill.style.width = `${Math.min(100, Math.round((mp.myScore / MP_GOAL) * 100))}%`;
  if (mpEls.theirFill) mpEls.theirFill.style.width = `${Math.min(100, Math.round((mp.theirScore / MP_GOAL) * 100))}%`;
  if (mpEls.goal) mpEls.goal.textContent = 'ONE LIFE · FIRST KILL WINS · 1 VS 1';
  if (mpEls.meta) {
    const role = mp.role === 'host' ? 'HOST' : 'GUEST';
    let link;
    if (mp.linkLost) link = 'LINK LOST';
    else if (!mp.linked) link = 'CONNECTING…';
    else if (mp.weak) link = 'LINK WEAK';
    else link = mp.rtt > 0 ? `LINK OK · ${mp.rtt} MS` : 'LINK OK';
    const meta = `${role} · ${link}`;
    if (mpEls.meta.textContent !== meta) mpEls.meta.textContent = meta;
  }
}

function mpPushFeed(text, bad) {
  if (!mpEls.feed) return;
  mpEls.feed.textContent = text;
  mpEls.feed.classList.toggle('bad', !!bad);
  mpEls.feed.classList.remove('hidden');
  mp.feedT = 2.6;
}

function updateMultiplayer(dt) {
  if (!mp.active) return;
  if (mp.feedT > 0) {
    mp.feedT -= dt;
    if (mp.feedT <= 0 && mpEls.feed) mpEls.feed.classList.add('hidden');
  }
  if (mp.linkLost) return;
  mpUpdateRemote(dt);
  mp.lastStateT += dt;
  if (mp.lastStateT >= 0.05) mpSendState();
  mp.pingT += dt;
  if (mp.pingT >= 1.5) { mp.pingT = 0; mpSend({ t: 'p', ts: performance.now() }); }
  if (mp.linked && performance.now() - mp.lastRecvT > 8000) mpLinkLost('timeout');
  updateMpHud();
}

function mpSend(msg) {
  if (!mp.net || !mp.net.open) return false;
  return mp.net.send(msg);
}

function mpSendState() {
  mp.lastStateT = 0;
  mpSend({
    t: 's', x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2),
    yw: +player.yaw.toFixed(2), w: weapon.index, hp: Math.round(player.hp), d: player.downT > 0 ? 1 : 0, sc: mp.myScore,
  });
}

function mpOnState(msg) {
  if (!mp.active) return;
  const r = mp.remote;
  if (!r) return;
  r.tx = +msg.x || 0; r.ty = +msg.y || 0; r.tz = +msg.z || 0; r.tyaw = +msg.yw || 0;
  r.hp = Math.max(0, Math.min(100, +msg.hp || 0));
  const down = !!msg.d;
  if (!r.hasState) {
    r.hasState = true;
    r.x = r.tx; r.y = r.ty; r.z = r.tz; r.yaw = r.tyaw;
    r.root.position.set(r.x, r.y, r.z);
    r.root.rotation.y = r.yaw;
  }
  if (typeof msg.w === 'number') mpSetRemoteGun(msg.w);
  if (typeof msg.sc === 'number' && msg.sc !== mp.theirScore) { mp.theirScore = Math.max(0, Math.min(MP_GOAL, msg.sc | 0)); updateMpHud(); }
  if (down && !r.dead) {
    r.dead = true; r.deathT = 0;
    playRemoteAction('Death', 0.1, true);
    if (r.bar) r.bar.group.visible = false;
    spawnDeathBurst(r.x, r.y, r.z, 0xff6a5a);
    mpPushFeed('RIVAL IS DOWN', false);
  } else if (!down && r.dead) {
    r.dead = false;
    playRemoteAction('Idle', 0.15);
    spawnRespawnFx(r.x, r.z, 0xff8a6a);
    mpPushFeed('RIVAL IS BACK', true);
  }
}

function mpSetRemoteGun(idx) {
  const r = mp.remote;
  if (!r || !r.gunHolder) return;
  const i = Math.max(0, Math.min(WEAPON_DEFS.length - 1, idx | 0));
  if (r.gunIdx === i) return;
  r.gunIdx = i;
  while (r.gunHolder.children.length) r.gunHolder.remove(r.gunHolder.children[0]);
  const gun = buildWeaponModel(WEAPON_DEFS[i]);
  gun.traverse((o) => { if (o.isMesh) { o.castShadow = !isTouch; o.receiveShadow = true; o.frustumCulled = false; } });
  r.gunHolder.add(gun);
}

function mpSetupRemote() {
  mpClearRemote();
  const gltf = charGltfs[mp.theirChar] || charGltfs.man;
  if (!gltf) return;
  const root = new THREE.Group();
  root.name = 'MP_Rival';
  const model = skeletonClone(gltf.scene);
  const mats = [];
  const tint = new THREE.Color(0.95, 0.62, 0.55);
  model.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = !isTouch;
      o.receiveShadow = true;
      o.frustumCulled = false;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = list.map((m) => {
        const c = m.clone();
        if (c.color) c.color.multiply(tint);
        c.envMapIntensity = 0.8;
        mats.push({ m: c, em: c.emissive ? c.emissive.getHex() : 0, ei: c.emissiveIntensity || 0 });
        return c;
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
    }
  });
  root.add(model);
  const hand = findRigBones(model).rHand;
  let gunHolder = null;
  if (hand) {
    let gunLocal = gunLocalCache.get(gltf);
    if (!gunLocal) { gunLocal = computeGunLocalMatrix(root, model, hand, gltf.animations, null); gunLocalCache.set(gltf, gunLocal); }
    if (gunLocal) {
      gunHolder = new THREE.Group();
      gunHolder.matrixAutoUpdate = false;
      gunHolder.matrix.copy(gunLocal);
      const gun = buildWeaponModel(WEAPON_DEFS[0]);
      gun.traverse((o) => { if (o.isMesh) { o.castShadow = !isTouch; o.receiveShadow = true; o.frustumCulled = false; } });
      gunHolder.add(gun);
      hand.add(gunHolder);
    }
  }
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 20), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  root.add(ring);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  const bar = makeEnemyBar();
  if (bar.fill && bar.fill.material) bar.fill.material.color.setHex(0xff4a3a);
  scene.add(bar.group);
  scene.add(root);
  root.position.set(0, -60, 0);
  mp.remote = { root, model, mixer, actions, current: '', mats, bar, gunHolder, gunIdx: 0, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, yaw: 0, tyaw: 0, hp: 100, dead: false, flash: 0, deathT: 0, hasState: false };
  playRemoteAction('Idle', 0.01);
}

function mpClearRemote() {
  const r = mp.remote;
  if (!r) return;
  if (r.mixer) { try { r.mixer.stopAllAction(); } catch (e) { /* ignore */ } }
  if (r.root && r.root.parent) r.root.parent.remove(r.root);
  if (r.bar && r.bar.group && r.bar.group.parent) r.bar.group.parent.remove(r.bar.group);
  mp.remote = null;
}

function playRemoteAction(name, fade = 0.2, once = false) {
  const r = mp.remote;
  if (!r) return;
  const next = r.actions[name];
  if (!next) return;
  if (r.current === name && !once) return;
  const prev = r.actions[r.current];
  next.reset();
  next.enabled = true;
  next.setEffectiveTimeScale(1);
  next.setEffectiveWeight(1);
  if (once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
  else next.setLoop(THREE.LoopRepeat, Infinity);
  next.play();
  if (prev && prev !== next && prev.isRunning()) next.crossFadeFrom(prev, fade, false);
  r.current = name;
}

function mpUpdateRemote(dt, snap = false) {
  const r = mp.remote;
  if (!r || !r.hasState) return;
  const dx = r.tx - r.x, dy = r.ty - r.y, dz = r.tz - r.z;
  const d = Math.hypot(dx, dy, dz);
  if (snap || d > 8) {
    r.x = r.tx; r.y = r.ty; r.z = r.tz; r.yaw = r.tyaw;
  } else if (dt > 0) {
    const k = 1 - Math.exp(-14 * dt);
    r.x += dx * k; r.y += dy * k; r.z += dz * k;
    let dyaw = r.tyaw - r.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    r.yaw += dyaw * Math.min(1, k * 1.4);
  }
  r.root.position.set(r.x, r.y, r.z);
  r.root.rotation.y = r.yaw;
  if (r.mixer) r.mixer.update(dt);
  if (!r.dead && dt > 0) {
    const sp = Math.hypot(dx, dz) / dt;
    if (sp > 4.2) playRemoteAction('Run', 0.16);
    else if (sp > 0.5) playRemoteAction('Walk', 0.2);
    else playRemoteAction('Idle', 0.22);
  }
  if (r.flash > 0) r.flash = Math.max(0, r.flash - dt * 5);
  for (const m of r.mats) {
    if (!m.m.emissive) continue;
    if (r.flash > 0) { m.m.emissive.setHex(0xff2010); m.m.emissiveIntensity = r.flash * 1.8; }
    else { m.m.emissive.setHex(m.em); m.m.emissiveIntensity = m.ei; }
  }
  if (r.bar) {
    const show = !r.dead && r.hp > 0;
    r.bar.group.visible = show;
    if (show) {
      r.bar.group.position.set(r.x, r.y + 2.08, r.z);
      r.bar.group.quaternion.copy(camera.quaternion);
      r.bar.fill.scale.x = Math.max(0.001, r.hp / 100);
    }
  }
}

function mpFlushShot(def) {
  if (!mp.active || !mp.pellets.length) { mp.pellets.length = 0; return; }
  const rays = mp.pellets.slice(0, 16);
  mp.pellets.length = 0;
  mpSend({ t: 'shot', w: def.id, r: def.range || 120, rays });
}

function mpOnShot(msg) {
  if (!mp.active || !mp.remote) return;
  const def = WEAPON_DEFS.find((d) => d.id === msg.w);
  if (!def) return;
  const rays = Array.isArray(msg.rays) ? msg.rays.slice(0, 16) : [];
  const maxR = Math.max(1, +msg.r || def.range || 120);
  playShot(def.sound, 0.45);
  const r = mp.remote;
  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const end = new THREE.Vector3();
  const start = new THREE.Vector3();
  let tracers = 0;
  for (const ray of rays) {
    if (!Array.isArray(ray) || ray.length < 6) continue;
    origin.set(+ray[0] || 0, +ray[1] || 0, +ray[2] || 0);
    dir.set(+ray[3] || 0, +ray[4] || 0, +ray[5] || 0);
    if (dir.lengthSq() < 1e-6) continue;
    dir.normalize();
    const wall = raycastWorld(origin, dir, maxR);
    const maxD = wall.hit ? wall.dist : maxR;
    const hit = mpRayVsLocal(origin, dir, maxD);
    if (hit) {
      end.copy(origin).addScaledVector(dir, hit.dist);
      const dmg = def.damage * damageFalloff(def, hit.dist) * (hit.head ? 1.8 : 1);
      mpApplyLocalDamage(dmg, hit.head, def);
      spawnImpact(end, tmpN.copy(dir).negate(), 'enemy');
    } else if (wall.hit) {
      end.set(wall.x, wall.y, wall.z);
      spawnImpact(end, tmpN.set(wall.nx, wall.ny, wall.nz), wall.ny > 0.7 ? 'ground' : 'wall');
    } else {
      end.copy(origin).addScaledVector(dir, maxR);
    }
    if (tracers < 2) {
      start.set(r.x, r.y + 1.38, r.z).addScaledVector(dir, 0.55);
      spawnTracer(start, end);
      tracers += 1;
    }
  }
  spawnPuff(tmpV1.set(r.x, r.y + 1.38, r.z), 0.24, 0.1, 0.3);
}

function mpRayVsLocal(origin, dir, maxDist) {
  if (!mp.active || player.downT > 0 || mp.wonOpen || mp.linkLost) return null;
  const parts = [
    { y: player.pos.y + 1.62, r: 0.24, head: true },
    { y: player.pos.y + 1.15, r: 0.42, head: false },
    { y: player.pos.y + 0.55, r: 0.36, head: false },
  ];
  let best = null;
  for (const p of parts) {
    eV1.set(player.pos.x - origin.x, p.y - origin.y, player.pos.z - origin.z);
    const proj = eV1.dot(dir);
    if (proj < 0 || proj > maxDist) continue;
    const d2 = eV1.lengthSq() - proj * proj;
    if (d2 > p.r * p.r) continue;
    const dist = proj - Math.sqrt(p.r * p.r - d2);
    if (dist < 0 || dist > maxDist) continue;
    if (!best || dist < best.dist) best = { dist, head: p.head };
  }
  return best;
}

function mpApplyLocalDamage(dmg, head, def) {
  if (!mp.active || player.downT > 0 || mp.wonOpen || mp.linkLost) return;
  player.hp = Math.max(0, player.hp - dmg);
  player.lastDamage = elapsed;
  damageFlash = 1;
  view.shake = Math.min(1, view.shake + 0.45);
  playHurt();
  if (player.hp <= 0) {
    player.hp = 0;
    player.downT = 99999;
    document.body.classList.add('down');
    releaseTouchControls();
    mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false;
    for (const k of Object.keys(keys)) keys[k] = false;
    if (emoteMenuOpen) closeEmoteMenu(false);
    mpSend({ t: 'hit', head: !!head, kill: true });
    mpPushFeed(head ? 'YOU WERE KILLED · HEADSHOT' : 'YOU WERE KILLED', true);
    mpSendState();
    // No respawn in multiplayer: the first death loses the match.
    if (!mp.wonOpen) mpWin(false);
  } else {
    mpSend({ t: 'hit', head: !!head, kill: false });
  }
  updateMpHud();
}

function mpOnHitAck(msg) {
  if (!mp.active || mp.wonOpen) return;
  hits += 1;
  hitMarkerT = 0.22;
  hitMarkerEl.classList.toggle('head', !!msg.head);
  hitMarkerEl.classList.remove('kill');
  playHit();
  if (mp.remote) mp.remote.flash = 1;
  if (msg.kill) {
    hitMarkerT = 0.3;
    hitMarkerEl.classList.add('kill');
    view.shake = Math.min(1, view.shake + 0.12);
    mp.myScore = Math.min(MP_GOAL, mp.myScore + 1);
    mpPushFeed(msg.head ? 'HEADSHOT KILL · +1' : 'KILL · +1', false);
    mpSendState();
    updateMpHud();
    if (!mp.wonOpen) mpWin(true);
  }
}

function mpOnKnife(msg) {
  if (!mp.active || player.downT > 0 || mp.wonOpen || mp.linkLost) return;
  const def = WEAPON_DEFS.find((d) => d.id === msg.w);
  if (!def) return;
  playKnife();
  const origin = new THREE.Vector3(+msg.o?.[0] || 0, +msg.o?.[1] || 0, +msg.o?.[2] || 0);
  const dir = new THREE.Vector3(+msg.d?.[0] || 0, +msg.d?.[1] || 0, +msg.d?.[2] || 0);
  if (dir.lengthSq() < 1e-6) return;
  dir.normalize();
  const range = Math.max(0.5, +msg.r || def.range || 1.9);
  const wall = raycastWorld(origin, dir, range);
  const maxD = wall.hit ? wall.dist : range;
  const hit = mpRayVsLocal(origin, dir, maxD);
  if (hit) {
    const end = origin.clone().addScaledVector(dir, hit.dist);
    mpApplyLocalDamage(def.damage * (hit.head ? 1.8 : 1), hit.head, def);
    spawnImpact(end, dir.clone().negate(), 'enemy');
  }
}

function mpWin(iWon) {
  if (mp.wonOpen) return;
  mp.won = iWon ? 'me' : 'them';
  mp.wonOpen = true;
  lastResultWasLoss = !iWon;
  ggWinOpen = true;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false; drag = null; dragRight = null;
  for (const k of Object.keys(keys)) keys[k] = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  if (iWon) mpSend({ t: 'win', sc: mp.myScore });
  mpRefreshWinText();
  if (ggWinEl) { ggWinEl.classList.remove('hidden'); ggWinEl.setAttribute('aria-hidden', 'false'); }
  document.body.classList.add('gg-won');
  playFanfare();
  updateMpHud();
}

function mpRefreshWinText() {
  const iWon = mp.won === 'me';
  const mapName = (MAP_INFO[currentMapId] || MAP_INFO.compound).name.toUpperCase();
  if (winKickerEl) winKickerEl.textContent = `MULTIPLAYER 1 VS 1 · ${mapName} · NO RESPAWN`;
  if (winTitleEl) winTitleEl.textContent = iWon ? 'YOU WIN!' : 'YOU LOSE';
  if (winSubEl) winSubEl.textContent = iWon ? `You got the first kill. One life each, no respawn. Final score ${mp.myScore} — ${mp.theirScore}.` : `Your rival got the first kill. One life each, no respawn. Final score ${mp.myScore} — ${mp.theirScore}.`;
  if (winStatL1El) winStatL1El.textContent = 'YOUR KILLS';
  if (winStatL2El) winStatL2El.textContent = 'RIVAL KILLS';
  if (ggWinScoreEl) ggWinScoreEl.textContent = String(mp.myScore);
  if (ggWinKillsEl) ggWinKillsEl.textContent = String(mp.theirScore);
  if (winRecordsEl) winRecordsEl.innerHTML = '';
  if (ggWinAgainBtn) ggWinAgainBtn.textContent = 'PLAY AGAIN';
  if (ggWinMenuBtn) ggWinMenuBtn.textContent = 'BACK TO MENU';
}

mpEls.create?.addEventListener('click', () => { mpCreateRoom(); mpEls.create.blur(); });
mpEls.join?.addEventListener('click', () => { mpJoinRoom(); mpEls.join.blur(); });
mpEls.codeInput?.addEventListener('input', () => { const v = normalizeCode(mpEls.codeInput.value); if (mpEls.codeInput.value !== v) mpEls.codeInput.value = v; });
mpEls.codeInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); mpJoinRoom(); } });
mpEls.manualToggle?.addEventListener('click', () => { mpEls.manualBox.classList.toggle('hidden'); if (!mpEls.manualBox.classList.contains('hidden')) mpEls.manualInput.focus(); });
mpEls.manualJoin?.addEventListener('click', () => { mpManualJoin(); });
mpEls.waitCancel?.addEventListener('click', () => { if (mp.waitAct === 'leave') mpLeaveToMenu(); else mpCancelRoom(); });
mpEls.waitCopy?.addEventListener('click', () => mpCopyText(mp.code, mpEls.waitCopy));
mpEls.waitCopyBox?.addEventListener('click', () => mpCopyText(mpEls.waitCode.value, mpEls.waitCopyBox));
mpEls.waitConnect?.addEventListener('click', () => { if (mp.role === 'host' && mp.method === 'manual') mpManualHostConnect(); else mpManualJoin(); });
mpEls.retry?.addEventListener('click', () => mpReconnect());
mpEls.leave?.addEventListener('click', () => mpLeaveToMenu());

function openMapMenu() {
  if (!started || settingsOpen || uiEditMode) return;
  started = false;
  window.__nightfall.started = false;
  releaseTouchControls();
  for (const k of Object.keys(keys)) keys[k] = false;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false;
  if (emoteMenuOpen) closeEmoteMenu(false);
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  hud.classList.add('hidden');
  hud.setAttribute('aria-hidden', 'true');
  touchUI.classList.add('hidden');
  touchUI.setAttribute('aria-hidden', 'true');
  overlay.classList.remove('gone');
  selectedMapId = currentMapId;
  const mpMenu = gameMode === 'multiplayer';
  if (!mpMenu) spStep = 'maps';
  showMenuScreen(mpMenu ? 'mp' : 'game');
  updateMapUi();
  loadText.textContent = mpMenu ? 'Pick a map, then create or join a room.' : 'Pick a map first, then pick a game mode.';
  updateEnterLabel();
}

function updateEffects(dt) {
  if (flashT > 0) {
    flashT -= dt;
    if (flashT <= 0) {
      if (activeFlash) activeFlash.visible = false;
      activeFlash = null;
    }
  }
  if (muzzleLight) {
    muzzleLight.intensity = THREE.MathUtils.damp(muzzleLight.intensity, 0, 30, dt);
    if (muzzleLight.intensity < 0.05) muzzleLight.intensity = 0;
  }
  for (const tr of tracers) {
    if (tr.t > 0) {
      tr.t -= dt;
      if (tr.t <= 0) {
        tr.mesh.visible = false;
      } else {
        tr.mesh.material.opacity = (tr.t / tr.life) * 0.9;
      }
    }
  }
  for (const s of sparks) {
    if (s.life > 0) {
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
      } else {
        s.vel.y -= 9.0 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.material.opacity = Math.max(0, s.life / s.max);
      }
    }
  }
  for (const p of puffs) {
    if (p.life > 0) {
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
      } else {
        p.sprite.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(Math.exp(-2.2 * dt));
        const k = p.life / p.max;
        p.sprite.material.opacity = p.opacity * k;
        p.sprite.scale.setScalar(p.size * (1 + (1 - k) * 1.8));
      }
    }
  }
  for (const b of blasts) {
    if (b.life > 0) {
      b.life -= dt;
      if (b.life <= 0) {
        b.mesh.visible = false;
      } else {
        const k = 1 - b.life / b.max;
        const q = 1 - Math.pow(1 - k, 2);
        b.mesh.scale.setScalar(0.35 + (b.radius - 0.35) * q);
        b.mesh.material.opacity = 0.62 * (1 - k) * (1 - k);
      }
    }
  }
  for (const s of shells) {
    if (s.life > 0) {
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 9.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
      const gh = groundHeight(s.mesh.position.x, s.mesh.position.z) + 0.015;
      if (s.mesh.position.y < gh) {
        s.mesh.position.y = gh;
        if (!s.bounced) {
          s.vel.y = Math.abs(s.vel.y) * 0.32;
          s.vel.x *= 0.55;
          s.vel.z *= 0.55;
          s.spin.multiplyScalar(0.5);
          s.bounced = true;
        } else {
          s.vel.set(0, 0, 0);
          s.spin.set(0, 0, 0);
        }
      }
    }
  }
  for (const t of targets) {
    if (t.flash > 0) {
      t.flash = Math.max(0, t.flash - dt * 5);
      t.faceMat.emissiveIntensity = t.flash * 1.5;
    }
    if (t.down) {
      t.fall = THREE.MathUtils.damp(t.fall, 1, 9, dt);
      t.pivot.rotation.x = -t.fall * Math.PI * 0.48;
      t.respawn -= dt;
      if (t.respawn <= 0) {
        t.down = false;
        t.hp = t.maxHp;
      }
    } else if (t.fall > 0) {
      t.fall = THREE.MathUtils.damp(t.fall, 0, 10, dt);
      if (t.fall < 0.01) t.fall = 0;
      t.pivot.rotation.x = -t.fall * Math.PI * 0.48;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Gamepad                                                             */
/* ------------------------------------------------------------------ */
let toastTimer = 0;

function showToast(text, ms = 8000) {
  hintToast.textContent = text;
  hintToast.classList.remove('gone');
  clearTimeout(toastTimer);
  if (ms > 0) toastTimer = setTimeout(() => hintToast.classList.add('gone'), ms);
}

function isPortraitPhone() {
  return isTouchDevice && window.innerHeight > window.innerWidth;
}

function updateOrientationGate() {
  const blocked = isPortraitPhone();
  document.body.classList.toggle('portrait-lock', blocked);
  if (rotateGate) rotateGate.setAttribute('aria-hidden', blocked ? 'false' : 'true');
  if (blocked) {
    releaseTouchControls();
    touchJoy.nx = 0;
    touchJoy.ny = 0;
  }
}

function lockLandscape() {
  if (!isTouchDevice) return;
  try {
    const el = document.documentElement;
    const req = el.requestFullscreen?.();
    const lock = () => {
      try {
        const p = screen.orientation?.lock?.('landscape');
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* orientation lock is optional */ }
    };
    if (req && typeof req.then === 'function') req.then(lock).catch(() => {});
    else lock();
  } catch { /* fullscreen is optional */ }
}

function updateEnterLabel() {
  if (!assetsReady) return;
  const name = (MAP_INFO[selectedMapId] || MAP_INFO.compound).name;
  if (gameMode === 'battlefield') {
    enterLabel.textContent = pad.active ? 'Press A or tap to enter' : (isTouch ? 'Tap to enter' : 'Start Battlefield');
    return;
  }
  if (isZombieMode()) {
    const tag = gameMode === 'nightmare' ? 'Start Nightmare on' : gameMode === 'endless' ? 'Start Zombie Endless on' : gameMode === 'gungame' ? 'Start Gun Game on' : 'Start Zombie Waves on';
    enterLabel.textContent = pad.active ? 'Press A or tap to enter' : (isTouch ? 'Tap to enter' : `${tag} ${name}`);
    return;
  }
  if (isVanguardMode()) {
    const tag = gameMode === 'ffa' ? 'Start Free-for-All on' : gameMode === 'domination' ? 'Start Domination on' : 'Start Hardpoint on';
    enterLabel.textContent = pad.active ? 'Press A or tap to enter' : (isTouch ? 'Tap to enter' : `${tag} ${name}`);
    return;
  }
  enterLabel.textContent = pad.active ? 'Press A or tap to enter' : (isTouch ? 'Tap to enter' : `Enter ${name}`);
}

// Singleplayer uses two steps: choose a map first, then choose a mode for that map.
let spStep = 'maps';
function applySpStepUi() {
  const onSp = menuScreen === 'game' && overlay && overlay.classList.contains('on-sp');
  if (overlay) {
    overlay.classList.toggle('sp-step-maps', onSp && spStep === 'maps');
    overlay.classList.toggle('sp-step-modes', onSp && spStep === 'modes');
  }
  const nm = (MAP_INFO[selectedMapId] || MAP_INFO.compound).name.toUpperCase();
  if (spModeMapName) spModeMapName.textContent = nm;
  if (gameTitle && menuScreen === 'game') {
    gameTitle.textContent = spStep === 'modes' ? `SINGLEPLAYER · CHOOSE A MODE ON ${nm}` : 'SINGLEPLAYER · CHOOSE A MAP';
  }
  if (onSp && loadText) {
    loadText.textContent = spStep === 'modes' ? 'Pick a game mode, then press Deploy.' : 'Pick a map first, then pick a game mode.';
  }
}
function setSpStep(step) {
  spStep = step === 'modes' ? 'modes' : 'maps';
  applySpStepUi();
  window.__nightfall.spStep = spStep;
}

// Main menu screens: Main -> Singleplayer (map step -> mode step -> Deploy) or Multiplayer (map + room), Characters, Settings, Credits.
function showMenuScreen(name) {
  const n = (name === 'mp' || menuScreens[name]) ? name : 'main';
  if (n === 'main' && gameMode === 'multiplayer') {
    // Leave the multiplayer lobby: close any open room and go back to the last single-player mode.
    mpCloseAll();
    gameMode = lastSpMode;
    updateModeUi();
  }
  menuScreen = n;
  const shown = n === 'mp' ? menuScreens.game : menuScreens[n];
  for (const k of Object.keys(menuScreens)) {
    const el = menuScreens[k];
    if (!el) continue;
    const on = el === shown;
    el.classList.toggle('hidden', !on);
    el.classList.toggle('active', on);
  }
  if (overlay) {
    overlay.scrollTop = 0;
    overlay.classList.toggle('on-hub', n === 'hub');
    overlay.classList.toggle('on-game', n === 'game' || n === 'mp');
    overlay.classList.toggle('on-sp', n === 'game');
    overlay.classList.toggle('on-mp', n === 'mp');
    overlay.classList.toggle('on-chars', n === 'chars');
    overlay.classList.toggle('on-menu', n === 'main' || n === 'hub');
  }
  if (n === 'hub') refreshVanguardHub();
  if (gameTitle) {
    gameTitle.textContent = n === 'mp' ? 'MULTIPLAYER · 1 VS 1 · CHOOSE MAP' : 'SINGLEPLAYER · CHOOSE A MAP';
  }
  applySpStepUi();
  if (n === 'game' || n === 'mp') updateMapUi();
  if (n === 'chars') updateCharUi();
  window.__nightfall.menuScreen = n;
  return n;
}

// Singleplayer screen: always start on the map step with a valid map, then pick the mode.
function normalLastSpMode() {
  return (lastSpMode && lastSpMode !== 'gungame' && lastSpMode !== 'battlefield' && lastSpMode !== 'multiplayer') ? lastSpMode : 'classic';
}
function prepareSingleplayerMenu() {
  let mode = gameMode;
  if (mode === 'multiplayer' || !GAME_MODES[mode]) mode = lastSpMode || 'classic';
  if (mode === 'multiplayer' || !GAME_MODES[mode]) mode = 'classic';
  gameMode = mode;
  updateMikuMapUi();
  if (!isMapId(selectedMapId)) selectedMapId = 'compound';
  if (gameMode === 'gungame') selectedMapId = 'gungame';
  // Battlefield mode is valid only on the Battlefield map. An old saved state or deep
  // link with Battlefield on another map falls back to Classic on that map.
  if (gameMode === 'battlefield' && selectedMapId !== 'battlefield') {
    gameMode = 'classic';
    lastSpMode = 'classic';
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  if (isVanguardMode() && !isVanguardMapAllowed(selectedMapId)) {
    gameMode = 'classic';
    lastSpMode = 'classic';
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  if (selectedMapId === 'gungame') gameMode = 'gungame';
  spStep = 'maps';
  if (assetsReady) loadMap(selectedMapId);
  updateMapUi();
}

// Multiplayer screen: pick a map, then create or join a room. No bots and no mode picker.
function prepareMultiplayerMenu() {
  gameMode = 'multiplayer';
  updateMikuMapUi();
  if (selectedMapId === 'gungame' || selectedMapId === 'battlefield' || !isMapId(selectedMapId)) selectedMapId = 'compound';
  if (assetsReady) loadMap(selectedMapId);
  updateMapUi();
}

function updateCharUi() {
  const mapFellBack = updateMikuMapUi();
  for (const c of charCards) {
    const on = c.dataset.char === charChoice;
    c.classList.toggle('active', on);
    c.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const mikuCard = $('#mikuCard');
  if (mikuCard) {
    mikuCard.classList.toggle('locked', !mikuUnlocked);
    mikuCard.classList.toggle('unlocked', mikuUnlocked);
    if (mikuUnlocked) {
      mikuCard.setAttribute('role', 'button');
      mikuCard.setAttribute('aria-label', 'Hatsune Miku, fan character');
      mikuCard.tabIndex = 0;
    } else {
      mikuCard.removeAttribute('role');
      mikuCard.setAttribute('aria-label', 'Hatsune Miku, locked secret character');
      mikuCard.tabIndex = -1;
    }
  }
  const mikuForm = $('#mikuCodeForm');
  if (mikuForm) mikuForm.classList.toggle('hidden', mikuUnlocked);
  const mikuLock = $('#mikuLockBadge');
  if (mikuLock) mikuLock.classList.toggle('hidden', mikuUnlocked);
  const mikuSecret = $('#mikuSecretNote');
  if (mikuSecret) mikuSecret.classList.toggle('hidden', mikuUnlocked);
  const mikuDesc = $('#mikuDesc');
  if (mikuDesc) mikuDesc.textContent = !mikuUnlocked
    ? 'Locked. Enter the secret promo code to unlock her.'
    : charChoice === 'miku'
      ? 'Selected. Teal twin-tails, grey top with teal tie, black skirt, thigh-highs, boots and headset.'
      : 'Unlocked. Click her card to play as her.';
  const note = $('#charPickNote');
  if (note) note.textContent = charChoice === 'miku'
    ? 'Selected: Hatsune Miku (fan character). Your choice is saved on this device. In third person she is your body; armed enemies and bots use the Forest soldier model.'
    : charChoice === 'chunli'
      ? 'Selected: Chun-Li. Your choice is saved on this device. In third person she is your body; armed enemies and bots use the Forest soldier model.'
      : charChoice === 'military'
        ? 'Selected: Military Man. Your choice is saved on this device. In third person he is your body; armed enemies and bots use the Forest soldier model.'
      : charChoice === 'woman'
        ? 'Selected: woman soldier. Your choice is saved on this device. In third person she is your body; armed enemies and bots use the Forest soldier model.'
        : 'Selected: man soldier. Your choice is saved on this device. In third person he is your body; armed enemies and bots use the Forest soldier model.';
  if (mapFellBack) {
    updateMapUi();
    if (assetsReady) loadMap(selectedMapId);
  }
}

function shortPadName(id) {
  const name = String(id || '').split('(')[0].trim();
  return name || 'Controller';
}

function setPadConnected(on, id = '') {
  pad.active = on;
  pad.id = on ? String(id || '') : '';
  pad.name = on ? shortPadName(id) : '';
  pad.sprintLatch = false;
  pad.down.length = 0;
  pad.just.length = 0;
  pad.axes[0] = pad.axes[1] = pad.axes[2] = pad.axes[3] = 0;
  document.body.classList.toggle('pad-connected', on);
  if (padChip) {
    padChip.dataset.state = on ? 'on' : 'off';
    padChipText.textContent = on
      ? `${pad.name} connected. L stick move · R stick look · RT fire · LT aim · A jump / pick up · L3 sprint · LB/RB weapon · Y holster · X reload · Back view · B emote menu.`
      : PAD_CHIP_OFF;
  }
  if (padHintName) padHintName.textContent = on ? pad.name : 'Controller';
  updateEnterLabel();
  if (on) {
    releaseTouchControls();
    if (started) {
      showToast(`Controller connected: ${pad.name} — RT fire · LT aim · A jump / pick up · L3 sprint · LB/RB weapon · Y holster · X reload · Back view · B emote menu`);
    }
  }
}

function readPadButton(b) {
  return !!(b && (b.pressed || b.value > 0.5));
}

function pollGamepad() {
  let live = null;
  try {
    const list = navigator.getGamepads ? navigator.getGamepads() : null;
    if (list) {
      if (pad.index >= 0 && list[pad.index] && list[pad.index].connected !== false) {
        live = list[pad.index];
      } else {
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (p && p.connected !== false) { live = p; break; }
        }
      }
    }
  } catch {
    live = null;
  }

  if (!live) {
    if (pad.active) {
      pad.index = -1;
      setPadConnected(false);
      if (inputMode.current === 'pad') setInputMode(isTouchDevice ? 'touch' : 'kbm');
    }
    return;
  }

  const liveId = String(live.id || '');
  if (!pad.active || pad.index !== live.index || pad.id !== liveId) {
    setPadConnected(true, liveId);
    pad.index = live.index;
  }

  const src = live.buttons || [];
  pad.just.length = src.length;
  for (let i = 0; i < src.length; i++) {
    const down = readPadButton(src[i]);
    pad.just[i] = down && !pad.down[i];
    pad.down[i] = down;
  }
  const a = live.axes || [];
  pad.axes[0] = a[0] || 0;
  pad.axes[1] = a[1] || 0;
  pad.axes[2] = a[2] || 0;
  pad.axes[3] = a[3] || 0;

  // A controller button or stick movement switches the hints to controller.
  const padBusy = pad.down.some(Boolean)
    || Math.hypot(pad.axes[0], pad.axes[1]) > 0.35
    || Math.hypot(pad.axes[2], pad.axes[3]) > 0.35;
  if (padBusy) setInputMode('pad');
}

function padStick(x, y, dead = PAD_DEADZONE) {
  const mag = Math.hypot(x, y);
  if (mag <= dead) return [0, 0];
  const k = Math.min(1, (mag - dead) / (0.9 - dead)) / mag;
  return [x * k, y * k];
}

function handlePadInput() {
  if (!pad.active || !pad.just.length) return;
  const just = pad.just;

  if (!started) {
    if (assetsReady && !enterBtn.disabled && (just[0] || just[9])) enterBtn.click();
    return;
  }

  if (emoteMenuOpen) {
    if (just[1] || just[9]) closeEmoteMenu();
    else if (just[0]) chooseEmote(document.activeElement?.classList.contains('emote-item') ? document.activeElement : emoteItems[0]);
    else if (just[12]) moveEmoteFocus('ArrowUp');
    else if (just[13]) moveEmoteFocus('ArrowDown');
    else if (just[14]) moveEmoteFocus('ArrowLeft');
    else if (just[15]) moveEmoteFocus('ArrowRight');
    return;
  }

  if (just[0] && gameMode === 'battlefield' && bfTryPickup()) return;
  if (just[0]) queueJump();
  if (just[1]) {
    if (emote) { emote = null; updateEmoteButtons(); }
    else openEmoteMenu();
  }
  if (just[2]) startReload();
  if (just[3]) toggleHolster();
  if (just[4]) cycleWeapon(-1);
  if (just[5]) cycleWeapon(1);
  if (just[8]) setFirstPerson(!view.first);
  if (just[10]) pad.sprintLatch = !pad.sprintLatch;
  if (just[12]) triggerEmote('Wave', false);
  if (just[15]) triggerEmote('Salute', false);
  if (just[13]) triggerEmote('Dance', true);
  if (just[14]) triggerEmote('Look Around', true);
}

/* ------------------------------------------------------------------ */
/* Animation                                                           */
/* ------------------------------------------------------------------ */
function playAction(name, opts = {}) {
  const next = actions[name];
  if (!next) return;
  const { fade = 0.2, once = false, timeScale = 1 } = opts;
  if (currentAction === next) {
    next.setEffectiveTimeScale(timeScale);
    return;
  }
  next.reset();
  next.enabled = true;
  next.setEffectiveTimeScale(timeScale);
  next.setEffectiveWeight(1);
  next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
  next.clampWhenFinished = once;
  next.play();
  if (currentAction) currentAction.crossFadeTo(next, fade, false);
  currentAction = next;
  currentClipName = name;
}

function triggerEmote(name, loop = false) {
  if (!started || !player.grounded) return;
  if (emoteMenuOpen) closeEmoteMenu(false);
  if (view.first) setFirstPerson(false, true);
  if (weapon.drawn) {
    weapon.drawn = false;
    weapon.reloading = 0;
    weapon.drawT = 0;
    updateWeaponModels();
  }
  if (medkitT > 0) stopMedkit();
  if (emote && emote.name === name) {
    emote = null;
  } else {
    emote = { name, loop: !!loop };
  }
  updateEmoteButtons();
}

function updateEmoteButtons() {
  for (const btn of emoteItems) {
    const on = !!emote && emote.name === btn.dataset.emote;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  if (btnEmotes) btnEmotes.classList.toggle('active', !!emote || emoteMenuOpen);
}

/* Medkit: limited uses per life, heals over about a second with a kneel + green heal effect. */
function ensureMedkitFx() {
  if (medkitFx) return medkitFx;
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.022, 6, 26),
    new THREE.MeshBasicMaterial({ color: 0x7dffa8, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  ring.rotation.x = -Math.PI / 2;
  g.add(ring);
  const mat = new THREE.MeshBasicMaterial({ color: 0x8dffb0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const cross = new THREE.Group();
  cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.055, 0.02), mat));
  cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.17, 0.02), mat));
  cross.position.y = 2.0;
  g.add(cross);
  g.visible = false;
  scene.add(g);
  medkitFx = g;
  return g;
}
let medkitUiKey = '';
function updateMedkitButton() {
  const active = medkitT > 0;
  const empty = medkitUses <= 0;
  const key = `${medkitUses}|${active ? 1 : 0}|${empty ? 1 : 0}`;
  if (key === medkitUiKey) return;
  medkitUiKey = key;
  if (btnMedkit) {
    const label = btnMedkit.querySelector('span');
    if (label) label.textContent = `Medkit ×${medkitUses}`;
    btnMedkit.classList.toggle('active', active);
    btnMedkit.classList.toggle('empty', empty);
  }
  if (touchMedkitBtn) {
    const count = touchMedkitBtn.querySelector('.tk-count');
    if (count) count.textContent = String(medkitUses);
    const label = touchMedkitBtn.querySelector('.tk-label');
    if (label) label.textContent = active ? 'HEALING' : 'MEDKIT';
    touchMedkitBtn.classList.toggle('active', active);
    touchMedkitBtn.classList.toggle('empty', empty);
    touchMedkitBtn.setAttribute('aria-label', active ? 'Healing with medkit' : empty ? 'Medkit: none left' : `Use medkit (${medkitUses} left)`);
  }
}
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const lerp = THREE.MathUtils.lerp;
const MEDKIT_MOUTH_FP = new THREE.Vector3(-0.03, 0.13, 0.32);
const MEDKIT_MOUTH_TP = new THREE.Vector3(0.0, 0.45, 0.21);

function hideMedkitModels() {
  if (medkitFpRoot) medkitFpRoot.visible = false;
  if (medkitTpRoot) medkitTpRoot.visible = false;
}

function resetMedkitModels() {
  for (const root of [medkitFpRoot, medkitTpRoot]) {
    if (!root) continue;
    const { home, parts } = root.userData;
    parts.lid.rotation.set(0, 0, 0);
    parts.blister.position.copy(home.blister);
    parts.bottle.position.copy(home.bottle);
    parts.bottle.rotation.set(0, 0, 0);
    parts.pill.position.copy(home.pill);
    parts.pill.rotation.set(0, 0, 0);
    parts.pill.visible = true;
    parts.bandage.position.copy(home.bandage);
    if (parts.handL) { parts.handL.position.copy(home.handL); parts.handL.rotation.set(0.25, 0.5, 0.15); }
    if (parts.handR) { parts.handR.position.copy(home.handR); parts.handR.rotation.set(0.25, -0.5, -0.15); }
  }
}

function stopMedkit() {
  medkitT = 0;
  medkitPhase = '';
  if (medkitFx) medkitFx.visible = false;
  hideMedkitModels();
  updateMedkitButton();
}
function useMedkit() {
  if (!started || player.downT > 0 || !player.grounded) return;
  if (medkitT > 0) return;
  if (medkitUses <= 0) { showToast('No medkits left. Find a supply drop or start a new match.', 1800); return; }
  if (medkitCd > 0) { showToast('Medkit is not ready yet.', 1200); return; }
  if (player.hp >= player.maxHp) { showToast('Health is already full.', 1400); return; }
  if (emoteMenuOpen) closeEmoteMenu(false);
  if (emote) { emote = null; updateEmoteButtons(); }
  resetMedkitModels();
  medkitSfx = { open: false, pill: false, gulp: false, gulp2: false, close: false };
  medkitUses -= 1;
  medkitUsed += 1;
  medkitT = MEDKIT_TIME;
  medkitCd = MEDKIT_TIME + MEDKIT_COOLDOWN;
  medkitHealLeft = Math.min(MEDKIT_HEAL, player.maxHp - player.hp);
  medkitHealed = 0;
  medkitPhase = 'open';
  updateMedkitButton();
  showToast('Opening medkit...', 1100);
}

/* Move the pill, bottle and hands for a medkit progress p (0..1). */
function poseMedkit(root, p, mouthLocal, isFirst) {
  const { home, parts } = root.userData;
  const lidK = ss(0.02, 0.11, p) * (1 - ss(0.86, 0.96, p));
  parts.lid.rotation.x = -lidK * 1.95;
  // Eat: pill from the blister to the mouth and back.
  const qEat = THREE.MathUtils.clamp((p - 0.12) / 0.34, 0, 1);
  const eatK = qEat < 0.22 ? ss(0, 0.22, qEat) : qEat < 0.72 ? 1 : 1 - ss(0.72, 1, qEat);
  const pillPos = parts.pill.position;
  pillPos.copy(home.pill).lerp(mouthLocal, eatK);
  pillPos.y += Math.sin(eatK * Math.PI) * 0.05;
  parts.pill.visible = qEat < 0.42 || qEat > 0.86;
  parts.pill.rotation.set(eatK * 0.6, 0, eatK * 0.4);
  // Drink: bottle to the mouth, tilt, two gulps, then back.
  const qDrink = THREE.MathUtils.clamp((p - 0.46) / 0.38, 0, 1);
  const drinkK = qDrink < 0.26 ? ss(0, 0.26, qDrink) : qDrink < 0.76 ? 1 : 1 - ss(0.76, 1, qDrink);
  const gulp = qDrink > 0.28 && qDrink < 0.74 ? 1 : 0;
  const bottlePos = parts.bottle.position;
  bottlePos.copy(home.bottle).lerp(mouthLocal, drinkK);
  bottlePos.y += Math.sin(drinkK * Math.PI) * 0.07;
  bottlePos.x += 0.045 * drinkK;
  parts.bottle.rotation.set(-drinkK * 1.15 + Math.sin(p * 70) * 0.05 * gulp, 0, drinkK * 0.12);
  if (parts.handR) {
    const hr = parts.handR;
    const rest = home.handR;
    if (eatK > 0.01 && drinkK < 0.01) {
      tmpV1.copy(pillPos); tmpV1.x += 0.035; tmpV1.y -= 0.035; tmpV1.z += 0.025;
      hr.position.copy(rest).lerp(tmpV1, eatK);
      hr.position.y += Math.sin(eatK * Math.PI) * 0.05;
      hr.rotation.set(0.25 + eatK * 0.65, -0.5 + eatK * 0.35, -0.15);
    } else if (drinkK > 0.01) {
      tmpV1.copy(bottlePos); tmpV1.x += 0.055; tmpV1.y += 0.005; tmpV1.z += 0.025;
      hr.position.copy(rest).lerp(tmpV1, drinkK);
      hr.position.y += Math.sin(drinkK * Math.PI) * 0.07;
      hr.rotation.set(0.25 + drinkK * 0.7, -0.5 + drinkK * 0.4, -0.15 - drinkK * 0.2);
    } else {
      hr.position.copy(rest);
      hr.rotation.set(0.25, -0.5, -0.15);
    }
  }
  if (parts.handL) {
    const hl = parts.handL;
    hl.position.copy(home.handL);
    hl.position.y += Math.sin(p * Math.PI) * 0.012;
    hl.rotation.set(0.25, 0.5, 0.15);
  }
  return { eatK, drinkK, lidK, qEat, qDrink };
}

function updateMedkit(dt) {
  if (medkitCd > 0) medkitCd = Math.max(0, medkitCd - dt);
  if (medkitT <= 0) {
    hideMedkitModels();
    updateMedkitButton();
    return;
  }
  if (player.downT > 0) { stopMedkit(); return; }
  medkitT = Math.max(0, medkitT - dt);
  const p = 1 - medkitT / MEDKIT_TIME;
  const heal = Math.min(medkitHealLeft, (MEDKIT_HEAL / MEDKIT_TIME) * dt);
  if (heal > 0) {
    player.hp = Math.min(player.maxHp, player.hp + heal);
    medkitHealLeft -= heal;
    medkitHealed += heal;
  }
  // Stage sounds: box opens, pills rattle, two gulps, lid closes.
  if (p >= 0.012 && !medkitSfx.open) { medkitSfx.open = true; playMedkitOpen(); }
  if (p >= 0.16 && !medkitSfx.pill) { medkitSfx.pill = true; playPillRattle(); }
  if (p >= 0.55 && !medkitSfx.gulp) { medkitSfx.gulp = true; playGulp(); }
  if (p >= 0.67 && !medkitSfx.gulp2) { medkitSfx.gulp2 = true; playGulp(); }
  if (p >= 0.86 && !medkitSfx.close) { medkitSfx.close = true; playMedkitClose(); }
  medkitPhase = p < 0.12 ? 'open' : p < 0.46 ? 'eat' : p < 0.84 ? 'drink' : 'close';

  const rise = ss(0.0, 0.07, p) * (1 - ss(0.93, 1.0, p));
  // First person: box in front of the camera; hands bring the pill and bottle up.
  if (medkitFpRoot) {
    const showFp = view.first && rise > 0.01;
    medkitFpRoot.visible = showFp;
    if (showFp) {
      const bobX = Math.sin(elapsed * 1.5) * 0.004, bobY = Math.sin(elapsed * 2.1) * 0.004;
      medkitFpRoot.position.set(0.06 + bobX, -0.33 - (1 - rise) * 0.42 + bobY, -0.6);
      medkitFpRoot.rotation.set(-0.4 + Math.sin(p * Math.PI) * 0.02, -0.12, 0.05);
      poseMedkit(medkitFpRoot, p, MEDKIT_MOUTH_FP, true);
    }
  }
  // Third person: the operator holds the box in front of the chest and raises items to the face.
  if (medkitTpRoot) {
    const showTp = !view.first && rise > 0.01;
    medkitTpRoot.visible = showTp;
    if (showTp) {
      const lift = Math.sin(p * Math.PI) * 0.03;
      medkitTpRoot.position.set(-0.03, 1.08 + lift - (1 - rise) * 0.4, 0.26);
      medkitTpRoot.rotation.set(-0.78, 0.06, 0.04);
      medkitTpRoot.scale.setScalar(1.12);
      poseMedkit(medkitTpRoot, p, MEDKIT_MOUTH_TP, false);
    }
  }

  // Green heal ring + cross
  const fx = ensureMedkitFx();
  fx.visible = true;
  fx.position.set(player.pos.x, player.pos.y, player.pos.z);
  const ring = fx.children[0], cross = fx.children[1];
  ring.scale.setScalar(1 + Math.sin(elapsed * 9) * 0.08);
  ring.material.opacity = 0.55 + Math.sin(elapsed * 9) * 0.2;
  cross.position.y = 1.95 + Math.sin(elapsed * 5) * 0.06;
  cross.quaternion.copy(camera.quaternion);

  if (medkitT <= 0) {
    const healed = Math.round(medkitHealed);
    stopMedkit();
    showToast(`Medkit used: +${healed} HP · ${medkitUses} left`, 1800);
  }
  updateMedkitButton();
}

/* ------------------------------------------------------------------ */
/* Score: points for kills, headshots and wave clears                  */
/* ------------------------------------------------------------------ */
function addScore(points, label = '') {
  if (!points) return;
  score += points;
  if (scorePopEl) {
    scorePopEl.textContent = label ? `${label} +${points}` : `+${points}`;
    scorePopEl.classList.remove('show');
    void scorePopEl.offsetWidth;
    scorePopEl.classList.add('show');
  }
  if (scoreChip) {
    scoreChip.classList.remove('pop');
    void scoreChip.offsetWidth;
    scoreChip.classList.add('pop');
  }
  scorePopT = 1.5;
  if (started) refreshLiveHighscore();
}
function resetScore() {
  score = 0;
  scorePopT = 0;
  scoreShown = -1;
  if (scoreValEl) scoreValEl.textContent = '0';
  if (scorePopEl) scorePopEl.classList.remove('show');
  if (scoreChip) scoreChip.classList.remove('pop');
}

/* ------------------------------------------------------------------ */
/* Gun Game: every kill gives the next gun, 40 guns, win on the last   */
/* ------------------------------------------------------------------ */
function ggEquip(i) {
  gg.idx = Math.max(0, Math.min(GG_DEFS.length - 1, i | 0));
  const gi = WEAPON_DEFS.length + gg.idx;
  const d = ALL_WEAPON_DEFS[gi];
  weapon.index = gi;
  ammo[gi].mag = d.magSize;
  ammo[gi].reserve = d.reserve;
  weapon.reloading = 0;
  weapon.autoReloadAt = 0;
  weapon.drawT = DRAW_TIME;
  weapon.drawn = true;
  weapon.ads = 0;
  weapon.cooldown = Math.max(weapon.cooldown, 0.2);
  if (emote) {
    emote = null;
    updateEmoteButtons();
  }
  playDraw();
  updateWeaponModels();
  pulseWeaponPanel();
  updateGunGameHud();
}

function resetGunGameRun() {
  gg.idx = 0;
  gg.kills = 0;
  gg.won = false;
  hideGunGameWin();
}

function setupGunGame(m) {
  resetGunGameRun();
  setupZombieMode();
  // Sandbox bots (set in the setup panel) count for the ladder as well as zombies.
  const spawns = (m && m.enemySpawns) || [];
  const botCount = Math.min(sandbox.bots, spawns.length);
  for (let i = 0; i < botCount; i++) createEnemy(spawns[i], enemies.length, true);
  ggEquip(0);
  showToast(`GUN GAME · ${GG_DEFS.length} guns. Kill to earn the next gun!`, 3000);
}

function gunGameOnKill() {
  if (gameMode !== 'gungame' || !started || gg.won) return;
  gg.kills += 1;
  if (gg.idx >= GG_DEFS.length - 1) { gunGameWin(); return; }
  ggEquip(gg.idx + 1);
  refreshLiveHighscore();
  const d = ALL_WEAPON_DEFS[weapon.index];
  const last = gg.idx === GG_DEFS.length - 1;
  showToast(last ? `GUN ${gg.idx + 1}/${GG_DEFS.length} · ${d.name} · LAST GUN — one more kill wins!` : `GUN ${gg.idx + 1}/${GG_DEFS.length} · ${d.name}`, 1700);
  updateGunGameHud();
}

function gunGameWin() {
  gg.won = true;
  lastResultWasLoss = false;
  addScore(1000, 'GUN GAME WIN');
  if (vanguard && vanguard.isActive() && vanguard.getMatch()?.mode === 'crossplay') vanguard.finishCrossplayMatch({ won: true, mode: 'gungame', seconds: elapsed, score: gg.kills });
  ggWinOpen = true;
  const rec = refreshLiveHighscore();
  if (winKickerEl) winKickerEl.textContent = 'GUN GAME COMPLETE · ALL 40 GUNS';
  if (winTitleEl) winTitleEl.textContent = 'YOU WIN!';
  if (winSubEl) winSubEl.textContent = 'You worked through every gun, from the first pistol to the last sniper rifle.';
  if (winStatL1El) winStatL1El.textContent = 'FINAL SCORE';
  if (winStatL2El) winStatL2El.textContent = 'KILLS';
  mouseFire = false;
  mouseAds = false;
  touchFire = false;
  adsTouch = false;
  drag = null;
  dragRight = null;
  for (const k of Object.keys(keys)) keys[k] = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  if (ggWinScoreEl) ggWinScoreEl.textContent = String(score);
  if (ggWinKillsEl) ggWinKillsEl.textContent = String(gg.kills);
  if (winRecordsEl) winRecordsEl.innerHTML = `BEST ON GUN GAME ARENA · GUN GAME<br>BEST ROUND <b>${rec.round}</b> · BEST SCORE <b>${rec.score}</b>`;
  if (ggWinAgainBtn) ggWinAgainBtn.textContent = 'PLAY AGAIN';
  if (ggWinMenuBtn) ggWinMenuBtn.textContent = 'CHANGE MAP / MODE';
  if (ggWinEl) {
    ggWinEl.classList.remove('hidden');
    ggWinEl.classList.remove('lose');
    ggWinEl.setAttribute('aria-hidden', 'false');
  }
  document.body.classList.add('gg-won');
  playFanfare();
  updateGunGameHud();
}

function hideGunGameWin() {
  ggWinOpen = false;
  if (ggWinEl) {
    ggWinEl.classList.add('hidden');
    ggWinEl.classList.remove('lose');
    ggWinEl.setAttribute('aria-hidden', 'true');
  }
  if (winRecordsEl) winRecordsEl.innerHTML = '';
  document.body.classList.remove('gg-won');
}

function gunGameRestart() {
  if (gameMode !== 'gungame') return;
  hideGunGameWin();
  resetScore();
  gg.kills = 0;
  gg.won = false;
  endlessT = -6;
  endlessNext = 1.0;
  ggEquip(0);
  showToast('GUN GAME · New run. Kill to earn the next gun!', 2200);
  if (started && !isTouch && !NOLOCK) requestLock();
}

function gunGameMenu() {
  hideGunGameWin();
  openMapMenu();
}

function updateGunGameHud() {
  const on = gameMode === 'gungame';
  if (ggStripEl) ggStripEl.classList.toggle('hidden', !on);
  if (!on) return;
  const cur = weapon.def;
  const next = GG_DEFS[gg.idx + 1] || null;
  const stepTxt = `${gg.idx + 1} / ${GG_DEFS.length}`;
  if (ggStepEl && ggStepEl.textContent !== stepTxt) ggStepEl.textContent = stepTxt;
  if (ggCurNameEl) ggCurNameEl.textContent = gg.won ? 'ALL CLEAR' : (cur.short || cur.name);
  const cSrc = cur.icon || '';
  if (ggCurIconEl) {
    if (cSrc) {
      if (ggCurIconEl.getAttribute('src') !== cSrc) ggCurIconEl.src = cSrc;
      if (ggCurIconEl.style.visibility) ggCurIconEl.style.visibility = '';
    } else if (ggCurIconEl.style.visibility !== 'hidden') ggCurIconEl.style.visibility = 'hidden';
  }
  const nSrc = !gg.won && next ? next.icon || '' : '';
  if (ggNextIconEl) {
    if (nSrc) {
      if (ggNextIconEl.getAttribute('src') !== nSrc) ggNextIconEl.src = nSrc;
      if (ggNextIconEl.style.visibility) ggNextIconEl.style.visibility = '';
    } else if (ggNextIconEl.style.visibility !== 'hidden') ggNextIconEl.style.visibility = 'hidden';
  }
  if (ggNextNameEl) ggNextNameEl.textContent = gg.won ? 'COMPLETE' : next ? (next.short || next.name) : 'WIN!';
  if (ggKillsEl) ggKillsEl.textContent = gg.won ? '' : next ? '· 1 KILL' : '· LAST GUN';
  if (ggBarEl) ggBarEl.style.width = `${Math.round(((gg.idx + (gg.won ? 1 : 0)) / GG_DEFS.length) * 100)}%`;
}

/* ------------------------------------------------------------------ */
/* Supply drops: every third wave clear, a crate falls with a parachute */
/* ------------------------------------------------------------------ */
function addMedkits(n) {
  medkitUses = Math.max(0, Math.min(MEDKIT_MAX, medkitUses + n));
  updateMedkitButton();
}

function findSupplySpot() {
  const px = player.pos.x, pz = player.pos.z;
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 3.2 + Math.random() * 2.6;
    const x = THREE.MathUtils.clamp(px + Math.cos(a) * r, -24, 24);
    const z = THREE.MathUtils.clamp(pz + Math.sin(a) * r, -24, 24);
    if (isFreeAt(x, z, 0.8, 0)) {
      const g = supportHeight(x, z, 2);
      if (g < 0.35) return { x, z, y: g };
    }
  }
  const x = THREE.MathUtils.clamp(px + 2, -24, 24), z = pz;
  return { x, z, y: supportHeight(x, z, player.pos.y) };
}

function removeSupplyDrop() {
  if (supply.root && supply.root.parent) supply.root.parent.remove(supply.root);
  supply.root = null;
  supply.active = false;
  supply.phase = 'idle';
  supply.opened = false;
  supply.landed = false;
}

function spawnSupplyDrop(opts = {}) {
  if (!started) return false;
  if (supply.root) removeSupplyDrop();
  if (!supply.model) supply.model = buildSupplyCrate();
  const root = supply.model;
  const spot = (typeof opts.x === 'number' && typeof opts.z === 'number')
    ? { x: opts.x, z: opts.z, y: supportHeight(opts.x, opts.z, 2) }
    : findSupplySpot();
  supply.root = root;
  supply.x = spot.x;
  supply.z = spot.z;
  supply.groundY = spot.y;
  supply.y = spot.y + (typeof opts.height === 'number' ? opts.height : 26);
  supply.t = 0;
  supply.landT = 0;
  supply.openT = 0;
  supply.removeT = 0;
  supply.phase = 'fall';
  supply.active = true;
  supply.opened = false;
  supply.landed = false;
  const parts = root.userData.parts;
  root.position.set(spot.x, supply.y, spot.z);
  root.rotation.set(0, Math.random() * Math.PI * 2, 0);
  root.visible = true;
  parts.lid.rotation.set(0, 0, 0);
  parts.loot.visible = false;
  parts.loot.position.set(0, 0, 0);
  parts.chute.visible = true;
  parts.chute.scale.setScalar(1);
  parts.chute.position.set(0, 0, 0);
  parts.beam.visible = false;
  parts.ring.visible = false;
  parts.marker.visible = false;
  parts.beaconGlow.visible = false;
  parts.beacon.visible = true;
  scene.add(root);
  showToast('SUPPLY DROP INBOUND — watch for the crate!', 2400);
  playDropFall();
  return true;
}

function applySupplyLoot() {
  let ammoTotal = 0;
  for (let i = 0; i < WEAPON_DEFS.length; i++) {
    const d = WEAPON_DEFS[i];
    if (d.type !== 'gun') continue;
    const a = ammo[i];
    const give = Math.max(d.magSize * 2, Math.round(d.reserve * 0.3));
    const before = a.reserve;
    a.reserve = Math.min(d.reserve * 3, a.reserve + give);
    ammoTotal += a.reserve - before;
  }
  const medGain = medkitUsed > 0 ? Math.min(MEDKIT_MAX - medkitUses, 2) : 0;
  if (medGain > 0) addMedkits(medGain);
  return { ammoTotal, medGain };
}

function updateSupply(dt) {
  if (!supply.active || !supply.root) return;
  const parts = supply.root.userData.parts;
  supply.t += dt;
  if (supply.phase === 'fall') {
    const speed = 6.4;
    supply.y -= speed * dt;
    const hK = THREE.MathUtils.clamp((supply.y - supply.groundY) / 12, 0.25, 1);
    const sx = Math.sin(supply.t * 1.7) * 0.3 * hK;
    const sz = Math.cos(supply.t * 1.3) * 0.22 * hK;
    supply.root.position.set(supply.x + sx, supply.y, supply.z + sz);
    supply.root.rotation.z = Math.sin(supply.t * 1.7 + 0.6) * 0.09;
    supply.root.rotation.x = Math.cos(supply.t * 1.3) * 0.07;
    if (supply.y <= supply.groundY) {
      supply.y = supply.groundY;
      supply.phase = 'landed';
      supply.landed = true;
      supply.landT = 0;
      supply.root.position.set(supply.x, supply.groundY, supply.z);
      supply.root.rotation.set(0, supply.root.rotation.y, 0);
      parts.beam.visible = true;
      parts.ring.visible = true;
      parts.marker.visible = true;
      parts.beaconGlow.visible = true;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        spawnPuff(tmpV1.set(supply.x + Math.cos(a) * 0.72, supply.groundY + 0.25, supply.z + Math.sin(a) * 0.72), 0.72, 0.75, 0.42);
      }
      view.shake = Math.min(1, view.shake + 0.22);
      playDropLand();
      showToast('SUPPLY DROP LANDED — walk to the crate for ammo.', 2600);
    }
    return;
  }
  // Parachute folds up after landing.
  if (parts.chute.visible) {
    supply.landT += dt;
    const k = THREE.MathUtils.clamp(1 - supply.landT / 1.1, 0.001, 1);
    parts.chute.scale.set(k, k * (1 - (1 - k) * 0.5), k);
    parts.chute.position.y = (1 - k) * 0.55;
    parts.chute.rotation.z = (1 - k) * 0.5;
    if (k <= 0.002) {
      parts.chute.visible = false;
      parts.chute.scale.setScalar(1);
      parts.chute.position.set(0, 0, 0);
      parts.chute.rotation.set(0, 0, 0);
    }
  }
  const pulse = 0.5 + 0.5 * Math.sin(supply.t * 5.0);
  if (parts.ring.visible) {
    parts.ring.scale.setScalar(1 + pulse * 0.18);
    parts.ring.material.opacity = 0.32 + pulse * 0.36;
  }
  if (parts.beam.visible) parts.beam.material.opacity = 0.09 + pulse * 0.1;
  if (parts.marker.visible) parts.marker.position.y = 3.0 + Math.sin(supply.t * 2.2) * 0.16;
  if (parts.beaconGlow.visible) parts.beaconGlow.scale.setScalar(1.1 + pulse * 0.5);
  const dist = Math.hypot(player.pos.x - supply.x, player.pos.z - supply.z);
  if (supply.phase === 'landed' && dist < 2.1 && player.grounded && player.downT <= 0 && medkitT <= 0) {
    supply.phase = 'opening';
    supply.openT = 0;
    parts.marker.visible = false;
    playSupplyOpen();
    showToast('Opening supply drop...', 1100);
  }
  if (supply.phase === 'opening') {
    supply.openT += dt;
    const k = THREE.MathUtils.smoothstep(Math.min(1, supply.openT / 0.55), 0, 1);
    parts.lid.rotation.x = -k * 1.95;
    parts.loot.visible = k > 0.12;
    parts.loot.position.y = -(1 - k) * 0.16;
    if (supply.openT >= 0.55) {
      supply.phase = 'open';
      supply.opened = true;
      supply.removeT = 0;
      const res = applySupplyLoot();
      parts.ring.visible = false;
      parts.beam.visible = false;
      parts.beaconGlow.visible = false;
      for (let i = 0; i < 5; i++) {
        spawnPuff(tmpV1.set(supply.x + (Math.random() - 0.5) * 0.7, supply.groundY + 0.85 + Math.random() * 0.3, supply.z + (Math.random() - 0.5) * 0.5), 0.46, 0.7, 0.3);
      }
      playPickup();
      let msg = `SUPPLY: +${res.ammoTotal} AMMO`;
      if (res.medGain > 0) msg += ` · MEDKIT +${res.medGain} (×${medkitUses})`;
      else if (medkitUsed === 0) msg += ' · NO MEDKIT (use one first)';
      else msg += ' · MEDKITS FULL';
      showToast(msg, 3200);
    }
  } else if (supply.phase === 'open') {
    supply.removeT += dt;
    parts.loot.position.y = Math.sin(supply.t * 1.6) * 0.006;
    if (supply.removeT > 14) {
      supply.root.position.y -= dt * 0.45;
      if (supply.removeT > 16.8) removeSupplyDrop();
    }
  }
}

/* Emote chooser (B): works with keyboard, mouse, touch and controller. */
function openEmoteMenu() {
  if (!started || emoteMenuOpen) return;
  emoteMenuOpen = true;
  for (const k of Object.keys(keys)) keys[k] = false;
  mouseFire = false;
  mouseAds = false;
  touchFire = false;
  adsTouch = false;
  if (isTouch) releaseTouchControls();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  emoteMenuEl.classList.remove('hidden');
  emoteMenuEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('emote-menu-open');
  updateEmoteButtons();
  const first = emoteItems.find((b) => emote && b.dataset.emote === emote.name) || emoteItems[0];
  if (first) first.focus({ preventScroll: true });
}

function closeEmoteMenu(relock = true) {
  if (!emoteMenuOpen) return;
  emoteMenuOpen = false;
  emoteMenuEl.classList.add('hidden');
  emoteMenuEl.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('emote-menu-open');
  if (relock && started && !isTouch && !NOLOCK) requestLock();
  try { canvas.focus({ preventScroll: true }); } catch { /* ignore */ }
  updateEmoteButtons();
}

function toggleEmoteMenu() {
  if (emoteMenuOpen) closeEmoteMenu();
  else openEmoteMenu();
}

function chooseEmote(btn) {
  if (!btn) return;
  const name = btn.dataset.emote;
  const loop = btn.dataset.loop === '1';
  closeEmoteMenu();
  triggerEmote(name, loop);
}

function moveEmoteFocus(dir) {
  if (!emoteItems.length) return;
  const cols = 2;
  const n = emoteItems.length;
  let cur = emoteItems.indexOf(document.activeElement);
  if (cur < 0) cur = 0;
  let next = cur;
  if (dir === 'ArrowRight') next = (cur % cols === cols - 1 || cur + 1 >= n) ? cur - (cur % cols) : cur + 1;
  else if (dir === 'ArrowLeft') next = (cur % cols === 0) ? Math.min(n - 1, cur + cols - 1) : cur - 1;
  else if (dir === 'ArrowDown') next = (cur + cols) % n;
  else if (dir === 'ArrowUp') next = (cur - cols + n) % n;
  emoteItems[next].focus({ preventScroll: true });
}

function updateAnimation(dt, moving, sprinting) {
  if (!currentAction) return;
  if (!player.grounded) {
    if (currentClipName !== 'Jump') playAction('Jump', { once: true, fade: 0.08, timeScale: 1.12 });
    return;
  }
  if (emote) {
    if (currentClipName !== emote.name) {
      playAction(emote.name, { once: !emote.loop, fade: 0.18, timeScale: 1 });
    }
    return;
  }
  if (medkitT > 0) {
    if (currentClipName !== 'Idle') playAction('Idle', { fade: 0.2 });
    return;
  }
  if (!moving) {
    playAction('Idle', { fade: 0.22 });
  } else if (sprinting) {
    playAction('Run', { fade: 0.16, timeScale: 1.0 });
  } else {
    playAction('Walk', { fade: 0.2, timeScale: 1.0 });
  }
}

/* ------------------------------------------------------------------ */
/* Settings, keybinds, HUD layout                                      */
/* ------------------------------------------------------------------ */
const LAYOUT_IDS = ['brand', 'topRight', 'chip', 'weapon', 'emotes', 'touch'];
const KEY_ACTIONS = [
  { id: 'forward', label: 'Move forward', key: 'KeyW' },
  { id: 'back', label: 'Move back', key: 'KeyS' },
  { id: 'left', label: 'Move left', key: 'KeyA' },
  { id: 'right', label: 'Move right', key: 'KeyD' },
  { id: 'jump', label: 'Jump', key: 'Space' },
  { id: 'sprint', label: 'Sprint', key: 'ShiftLeft' },
  { id: 'fire', label: 'Fire (keyboard)', key: 'KeyF' },
  { id: 'reload', label: 'Reload', key: 'KeyR' },
  { id: 'holster', label: 'Draw / holster', key: 'KeyG' },
  { id: 'view', label: 'First / third person', key: 'KeyV' },
  { id: 'inspect', label: 'Inspect weapon', key: 'KeyI' },
  { id: 'nextWeapon', label: 'Next weapon', key: 'KeyE' },
  { id: 'prevWeapon', label: 'Previous weapon', key: 'KeyQ' },
  { id: 'emotes', label: 'Emote menu', key: 'KeyB' },
  { id: 'medkit', label: 'Medkit', key: 'KeyK' },
  { id: 'maps', label: 'Map menu', key: 'KeyP' },
  { id: 'hud', label: 'Show / hide HUD', key: 'KeyH' },
  { id: 'mute', label: 'Mute sound', key: 'KeyM' },
  { id: 'settings', label: 'Settings', key: 'KeyO' },
  { id: 'slot1', label: 'Weapon 1: M4A1', key: 'Digit1' },
  { id: 'slot2', label: 'Weapon 2: AK-47', key: 'Digit2' },
  { id: 'slot3', label: 'Weapon 3: MP5', key: 'Digit3' },
  { id: 'slot4', label: 'Weapon 4: SPAS-12', key: 'Digit4' },
  { id: 'slot5', label: 'Weapon 5: Sniper', key: 'Digit5' },
  { id: 'slot6', label: 'Weapon 6: Knife', key: 'Digit6' },
  { id: 'slot7', label: 'Weapon 7: Karambit', key: 'Digit7' },
  { id: 'emote1', label: 'Quick emote: Wave', key: 'KeyZ' },
  { id: 'emote2', label: 'Quick emote: Salute', key: 'KeyX' },
  { id: 'emote3', label: 'Quick emote: Dance', key: 'KeyC' },
  { id: 'emote4', label: 'Quick emote: Cheer', key: 'KeyN' },
];
const DEFAULT_KEYS = Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, a.key]));
const QUICK_EMOTES = [0, 1, 2, 4];
const SETTINGS_KEY = 'nightfall_settings_v2';
const DEFAULT_SETTINGS = {
  mouseSens: 1.0,
  touchSens: 2.4,
  invertY: false,
  stickSide: 'left',
  stickSize: 1.0,
  fov: 60,
  volume: 70,
  muted: false,
  uiScale: 1.0,
  showFps: true,
  crosshair: true,
  highFx: !LOWFX,
  randomize: false,
  keybinds: { ...DEFAULT_KEYS },
  layout: {},
};
function clampNumber(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
}
function loadStoredSettings() {
  const s = { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYS }, layout: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      s.mouseSens = clampNumber(raw.mouseSens, 0.4, 2.5, s.mouseSens);
      s.touchSens = clampNumber(raw.touchSens, 1, 5, s.touchSens);
      s.invertY = !!raw.invertY;
      s.stickSide = raw.stickSide === 'right' ? 'right' : 'left';
      s.stickSize = clampNumber(raw.stickSize, 0.8, 1.4, s.stickSize);
      s.fov = clampNumber(raw.fov, 55, 80, s.fov);
      s.volume = clampNumber(raw.volume, 0, 100, s.volume);
      s.muted = !!raw.muted;
      s.uiScale = clampNumber(raw.uiScale, 0.6, 1.2, s.uiScale);
      s.showFps = raw.showFps !== false;
      s.crosshair = raw.crosshair !== false;
      s.highFx = raw.highFx !== false && !LOWFX;
      s.randomize = !!raw.randomize;
      if (raw.keybinds && typeof raw.keybinds === 'object') {
        for (const a of KEY_ACTIONS) if (typeof raw.keybinds[a.id] === 'string' && raw.keybinds[a.id]) s.keybinds[a.id] = raw.keybinds[a.id];
      }
      if (raw.layout && typeof raw.layout === 'object') {
        for (const k of LAYOUT_IDS) {
          const pos = raw.layout[k];
          if (pos && Number.isFinite(Number(pos.l)) && Number.isFinite(Number(pos.t))) {
            s.layout[k] = { l: clampNumber(pos.l, 0, 100, 0), t: clampNumber(pos.t, 0, 100, 0) };
          }
        }
      }
    }
  } catch { /* storage can be blocked; keep defaults */ }
  return s;
}
const settings = loadStoredSettings();
let settingsOpen = false;
let uiEditMode = false;
let capturingBind = null;
let dragUi = null;

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}
function fmtKey(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  const names = {
    Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl',
    AltLeft: 'L Alt', AltRight: 'R Alt', MetaLeft: 'L Meta', MetaRight: 'R Meta',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Enter: 'Enter', NumpadEnter: 'Num Enter', Escape: 'Esc', Tab: 'Tab', Backspace: 'Backspace', CapsLock: 'Caps',
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Insert: 'Ins', Delete: 'Del',
    Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  };
  return names[code] || code;
}
function isMoveKey(code) {
  const kb = settings.keybinds;
  return code === kb.forward || code === kb.back || code === kb.left || code === kb.right || code === kb.jump || code === kb.sprint
    || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Space';
}
function applyBindLabels() {
  const kb = settings.keybinds;
  for (const el of document.querySelectorAll('[data-bind]')) {
    const k = kb[el.dataset.bind];
    if (k) el.textContent = fmtKey(k);
  }
  updateShortHint();
}

// One hint line for the device the player is using right now.
function updateShortHint() {
  if (!shortHintEl) return;
  const kb = settings.keybinds;
  if (inputMode.current === 'touch') {
    shortHintEl.textContent = 'Drag the left side to move · drag the right side to look · FIRE shoots · AIM zooms · JUMP jumps · tap TAP near a gun to pick it up';
  } else if (inputMode.current === 'pad') {
    shortHintEl.textContent = 'L stick move · R stick look · RT fire · LT aim · A jump / pick up · L3 sprint · LB/RB weapon · Y holster · X reload · Back view · B emote menu';
  } else {
    shortHintEl.textContent = `${fmtKey(kb.forward)}${fmtKey(kb.left)}${fmtKey(kb.back)}${fmtKey(kb.right)} move · LMB fire · RMB aim · ${fmtKey(kb.slot1)}–${fmtKey(kb.slot5)} guns · ${fmtKey(kb.emotes)} emotes · ${fmtKey(kb.holster)} draw · ${fmtKey(kb.view)} view · ${fmtKey(kb.inspect)} inspect · ${fmtKey(kb.settings)} settings`;
  }
}

function setInputMode(mode) {
  if (mode !== 'kbm' && mode !== 'touch' && mode !== 'pad') return;
  const changed = inputMode.current !== mode;
  inputMode.current = mode;
  document.body.classList.remove('input-kbm', 'input-touch', 'input-pad');
  document.body.classList.add(`input-${mode}`);
  updateShortHint();
  if (mode === 'pad' && typeof releaseTouchControls === 'function') releaseTouchControls();
  if (mode === 'touch' && started && !isPortraitPhone()) {
    touchUI.classList.remove('hidden');
    touchUI.setAttribute('aria-hidden', 'false');
  }
  void changed;
}
function applyUiScale() {
  document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale));
}
function applyFxSettings() {
  const on = settings.highFx && !LOWFX;
  if (gtaoPass) gtaoPass.enabled = on;
  if (bloomPass) bloomPass.enabled = on;
}
function applyBodySettings() {
  document.body.classList.toggle('hide-fps', !settings.showFps);
  document.body.classList.toggle('hide-cross', !settings.crosshair);
}
function applyLayout() {
  const els = {};
  for (const el of document.querySelectorAll('[data-ui-el]')) els[el.dataset.uiEl] = el;
  for (const id of LAYOUT_IDS) {
    const el = els[id];
    if (!el) continue;
    const pos = settings.layout[id];
    if (pos) {
      el.classList.add('ui-moved');
      el.style.left = `${pos.l}%`;
      el.style.top = `${pos.t}%`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
    } else {
      el.classList.remove('ui-moved');
      el.style.left = '';
      el.style.top = '';
      el.style.right = '';
      el.style.bottom = '';
    }
  }
}
function resetLayout() {
  settings.layout = {};
  saveSettings();
  applyLayout();
  showToast('HUD layout reset.', 1400);
}
function syncSettingsUi() {
  const set = (id, prop, val) => { const el = document.getElementById(id); if (el && el[prop] !== val) el[prop] = val; };
  set('setMouseSens', 'value', settings.mouseSens);
  set('setTouchSens', 'value', settings.touchSens);
  set('setInvertY', 'checked', settings.invertY);
  set('setStickSize', 'value', settings.stickSize);
  set('setFov', 'value', settings.fov);
  set('setVolume', 'value', settings.volume);
  set('setMuted', 'checked', settings.muted);
  set('setUiScale', 'value', settings.uiScale);
  set('setShowFps', 'checked', settings.showFps);
  set('setCrosshair', 'checked', settings.crosshair);
  set('setHighFx', 'checked', settings.highFx);
  set('setRandomize', 'checked', settings.randomize);
  const txt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  txt('setMouseSensVal', settings.mouseSens.toFixed(2));
  txt('setTouchSensVal', settings.touchSens.toFixed(1));
  txt('setStickSizeVal', `${Math.round(settings.stickSize * 100)}%`);
  txt('setFovVal', `${Math.round(settings.fov)}°`);
  txt('setVolumeVal', `${Math.round(settings.volume)}%`);
  txt('setUiScaleVal', `${Math.round(settings.uiScale * 100)}%`);
  for (const b of document.querySelectorAll('.seg-btn[data-stickside]')) b.classList.toggle('active', b.dataset.stickside === settings.stickSide);
}
function applySettings() {
  applyUiScale();
  applyBodySettings();
  applyBindLabels();
  applyLayout();
  applyFxSettings();
  setVolume(settings.volume);
  setMuted(settings.muted);
  applyMapRandomUi();
  syncSettingsUi();
}
function renderKeybinds() {
  if (!kbList) return;
  kbList.innerHTML = '';
  for (const a of KEY_ACTIONS) {
    const row = document.createElement('div');
    row.className = 'kb-row';
    const label = document.createElement('span');
    label.className = 'kb-label';
    label.textContent = a.label;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kb-btn';
    btn.dataset.action = a.id;
    btn.textContent = capturingBind === a.id ? 'Press a key…' : fmtKey(settings.keybinds[a.id]);
    if (capturingBind === a.id) btn.classList.add('listening');
    btn.addEventListener('click', () => {
      capturingBind = capturingBind === a.id ? null : a.id;
      renderKeybinds();
    });
    row.append(label, btn);
    kbList.append(row);
  }
}
function finishBindCapture(code) {
  const id = capturingBind;
  capturingBind = null;
  if (!id) return;
  const kb = settings.keybinds;
  const old = kb[id];
  if (!code || code === 'Escape') { renderKeybinds(); return; }
  for (const a of KEY_ACTIONS) {
    if (a.id !== id && kb[a.id] === code) kb[a.id] = old;
  }
  kb[id] = code;
  saveSettings();
  applyBindLabels();
  renderKeybinds();
}
window.addEventListener('keydown', (e) => {
  if (!capturingBind) return;
  e.preventDefault();
  e.stopPropagation();
  finishBindCapture(e.code);
}, true);
function selectSettingsTab(tab) {
  for (const b of settingsTabs) b.classList.toggle('active', b.dataset.tab === tab);
  for (const p of settingsPanes) p.classList.toggle('active', p.dataset.pane === tab);
  if (tab === 'keybinds' && !capturingBind) renderKeybinds();
}
function openSettings(tab = 'controls') {
  if (uiEditMode) stopUiEdit();
  if (settingsOpen) { selectSettingsTab(tab); return; }
  if (emoteMenuOpen) closeEmoteMenu(false);
  settingsOpen = true;
  capturingBind = null;
  for (const k of Object.keys(keys)) keys[k] = false;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false;
  drag = null;
  if (isTouch) releaseTouchControls();
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  settingsMenu.classList.remove('hidden');
  settingsMenu.setAttribute('aria-hidden', 'false');
  document.body.classList.add('settings-open');
  syncSettingsUi();
  renderKeybinds();
  selectSettingsTab(tab);
  try { btnSettingsClose?.focus({ preventScroll: true }); } catch { /* ignore */ }
}
function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  capturingBind = null;
  settingsMenu.classList.add('hidden');
  settingsMenu.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('settings-open');
  renderKeybinds();
  saveSettings();
  if (started && !isTouch && !NOLOCK) requestLock();
  try { canvas.focus({ preventScroll: true }); } catch { /* ignore */ }
}
function toggleSettings() {
  if (settingsOpen) closeSettings();
  else openSettings();
}
function startUiEdit() {
  if (!started) {
    if (!assetsReady || enterBtn.disabled) return;
    enterBtn.click();
  }
  if (settingsOpen) {
    settingsOpen = false;
    settingsMenu.classList.add('hidden');
    settingsMenu.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('settings-open');
  }
  uiEditMode = true;
  for (const k of Object.keys(keys)) keys[k] = false;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false;
  drag = null;
  if (isTouch) releaseTouchControls();
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  document.body.classList.add('ui-edit');
  if (uiEditBar) {
    uiEditBar.classList.remove('hidden');
    uiEditBar.setAttribute('aria-hidden', 'false');
  }
}
function stopUiEdit() {
  if (!uiEditMode) return;
  uiEditMode = false;
  dragUi = null;
  document.body.classList.remove('ui-edit');
  if (uiEditBar) {
    uiEditBar.classList.add('hidden');
    uiEditBar.setAttribute('aria-hidden', 'true');
  }
  saveSettings();
  applyLayout();
  if (started && !isTouch && !NOLOCK) requestLock();
  try { canvas.focus({ preventScroll: true }); } catch { /* ignore */ }
}
function resetControls() {
  settings.mouseSens = DEFAULT_SETTINGS.mouseSens;
  settings.touchSens = DEFAULT_SETTINGS.touchSens;
  settings.invertY = false;
  settings.stickSide = 'left';
  settings.stickSize = DEFAULT_SETTINGS.stickSize;
  settings.fov = DEFAULT_SETTINGS.fov;
  settings.volume = DEFAULT_SETTINGS.volume;
  settings.muted = false;
  settings.randomize = false;
  saveSettings();
  applySettings();
  showToast('Controls reset.', 1400);
}
function resetKeybinds() {
  settings.keybinds = { ...DEFAULT_KEYS };
  capturingBind = null;
  saveSettings();
  applyBindLabels();
  renderKeybinds();
  showToast('Keybinds reset.', 1400);
}

/* HUD move mode: drag panels around, then save their places. */
function inUiEditBar(e) {
  return !!(e.target && e.target.closest && e.target.closest('#uiEditBar'));
}
window.addEventListener('pointerdown', (e) => {
  if (uiEditMode) {
    if (inUiEditBar(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.target && e.target.closest ? e.target.closest('[data-ui-el]') : null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.classList.add('ui-moved');
    dragUi = { id: el.dataset.uiEl, el, pid: e.pointerId, sx: e.clientX, sy: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height, l: null, t: null };
    return;
  }
  if (settingsOpen && capturingBind) {
    if (!(e.target && e.target.closest && e.target.closest('.kb-btn'))) {
      capturingBind = null;
      renderKeybinds();
    }
  }
}, true);
window.addEventListener('pointermove', (e) => {
  if (!dragUi || e.pointerId !== dragUi.pid) return;
  const l = Math.max(0, Math.min(window.innerWidth - dragUi.w, dragUi.left + e.clientX - dragUi.sx));
  const t = Math.max(0, Math.min(window.innerHeight - dragUi.h, dragUi.top + e.clientY - dragUi.sy));
  dragUi.l = l;
  dragUi.t = t;
  dragUi.el.style.left = `${l}px`;
  dragUi.el.style.top = `${t}px`;
  dragUi.el.style.right = 'auto';
  dragUi.el.style.bottom = 'auto';
}, true);
function finishUiDrag(e) {
  if (!dragUi || (e && e.pointerId !== dragUi.pid)) return;
  const d = dragUi;
  dragUi = null;
  if (typeof d.l === 'number') {
    settings.layout[d.id] = {
      l: +((d.l / window.innerWidth) * 100).toFixed(2),
      t: +((d.t / window.innerHeight) * 100).toFixed(2),
    };
    saveSettings();
    applyLayout();
  }
}
window.addEventListener('pointerup', (e) => {
  if (!uiEditMode) return;
  if (inUiEditBar(e)) { finishUiDrag(e); return; }
  e.preventDefault();
  e.stopPropagation();
  finishUiDrag(e);
}, true);
window.addEventListener('pointercancel', (e) => { if (uiEditMode) finishUiDrag(e); }, true);
window.addEventListener('click', (e) => {
  if (!uiEditMode || inUiEditBar(e)) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

/* Settings panel inputs */
function bindRange(id, key) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('input', () => {
    settings[key] = Number(el.value);
    saveSettings();
    applySettings();
  });
}
bindRange('setMouseSens', 'mouseSens');
bindRange('setTouchSens', 'touchSens');
bindRange('setStickSize', 'stickSize');
bindRange('setFov', 'fov');
bindRange('setVolume', 'volume');
bindRange('setUiScale', 'uiScale');
function bindCheck(id, key) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('change', () => {
    settings[key] = el.checked;
    saveSettings();
    applySettings();
  });
}
bindCheck('setInvertY', 'invertY');
bindCheck('setMuted', 'muted');
bindCheck('setShowFps', 'showFps');
bindCheck('setCrosshair', 'crosshair');
bindCheck('setHighFx', 'highFx');
bindCheck('setRandomize', 'randomize');
for (const b of document.querySelectorAll('.seg-btn[data-stickside]')) {
  b.addEventListener('click', () => {
    settings.stickSide = b.dataset.stickside === 'right' ? 'right' : 'left';
    saveSettings();
    syncSettingsUi();
  });
}
for (const b of settingsTabs) b.addEventListener('click', () => selectSettingsTab(b.dataset.tab));
btnSettingsClose?.addEventListener('click', closeSettings);
settingsMenu?.addEventListener('pointerdown', (e) => { if (e.target === settingsMenu) closeSettings(); });
btnSettings?.addEventListener('click', (e) => { e.preventDefault(); openSettings(); btnSettings.blur(); });
for (const b of menuBtns) {
  b.addEventListener('click', () => {
    const target = b.dataset.menu;
    if (target === 'singleplayer') { prepareSingleplayerMenu(); showMenuScreen('game'); }
    else if (target === 'multiplayer') { prepareMultiplayerMenu(); showMenuScreen('mp'); }
    else if (target === 'characters') showMenuScreen('chars');
    else if (target === 'settings') openSettings('controls');
    else if (target === 'credits') openSettings('credits');
    b.blur();
  });
}
for (const b of menuBackBtns) b.addEventListener('click', () => { showMenuScreen('main'); b.blur(); });
for (const c of charCards) {
  c.addEventListener('click', (e) => {
    if (c.dataset.char === 'miku') {
      if (!mikuUnlocked) return;
      if (e.target && e.target.closest && e.target.closest('#mikuCodeForm')) return;
    }
    setCharacter(c.dataset.char, true);
    c.blur();
  });
}
const mikuCardEl = $('#mikuCard');
const mikuCodeForm = $('#mikuCodeForm');
const mikuCodeInput = $('#mikuCodeInput');
const mikuCodeMsg = $('#mikuCodeMsg');
function setMikuMsg(text, ok = false) {
  if (!mikuCodeMsg) return;
  mikuCodeMsg.textContent = text;
  mikuCodeMsg.classList.toggle('ok', ok);
}
if (mikuCardEl) {
  mikuCardEl.addEventListener('keydown', (e) => {
    if (!mikuUnlocked || e.target !== mikuCardEl) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setCharacter('miku', true);
    }
  });
}
if (mikuCodeForm) {
  mikuCodeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (mikuUnlocked) return;
    const code = (mikuCodeInput ? mikuCodeInput.value : '').trim().toLowerCase();
    if (code === MIKU_PROMO_CODE) {
      mikuUnlocked = true;
      writeMikuCookie();
      if (mikuCodeInput) mikuCodeInput.value = '';
      setMikuMsg('Unlocked! Click Miku\u2019s card to play as her.', true);
      updateCharUi();
      updateMikuMapUi();
      updateMapUi();
    } else {
      setMikuMsg('Wrong code. Try again.', false);
    }
  });
}
for (const l of creditsLinks) l.addEventListener('click', (e) => { e.preventDefault(); openSettings('credits'); });
document.getElementById('btnResetControls')?.addEventListener('click', resetControls);
document.getElementById('btnResetKeys')?.addEventListener('click', resetKeybinds);
document.getElementById('btnMoveUi')?.addEventListener('click', startUiEdit);
document.getElementById('btnResetUi')?.addEventListener('click', resetLayout);
document.getElementById('btnUiEditDone')?.addEventListener('click', stopUiEdit);
document.getElementById('btnUiEditReset')?.addEventListener('click', resetLayout);

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */
function resetStickBase() {
  stickBase.classList.remove('active');
  stickBase.style.left = '';
  stickBase.style.top = '';
  stickBase.style.bottom = '';
  stickBase.style.width = '';
  stickBase.style.height = '';
  stickKnob.style.transform = 'translate(0px, 0px)';
}
function releaseTouchControls() {
  if (touchJoy.active) {
    touchJoy.active = false;
    touchJoy.id = null;
    touchJoy.nx = 0;
    touchJoy.ny = 0;
    resetStickBase();
  }
  if (touchLook.active) {
    touchLook.active = false;
    touchLook.id = null;
  }
  if (sprintTouch) {
    sprintTouch = false;
    touchSprint.classList.remove('active');
  }
  if (touchFire) {
    touchFire = false;
    touchFireBtn.classList.remove('active');
  }
  touchFireAim.active = false;
  touchFireAim.id = null;
  touchFireBtn.classList.remove('aiming');
  if (adsTouch) {
    adsTouch = false;
    touchAdsBtn.classList.remove('active');
  }
}

function digitFromEvent(e) {
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || '');
  if (m) return parseInt(m[1], 10);
  return /^[1-9]$/.test(e.key || '') ? parseInt(e.key, 10) : 0;
}

function queueJump() {
  if (isPortraitPhone()) return;
  jumpBuffer = JUMP_BUFFER;
  if (emote) { emote = null; updateEmoteButtons(); }
}

window.addEventListener('keydown', (e) => {
  const b = settings.keybinds;
  setInputMode('kbm');
  if (settingsOpen) {
    if (e.code === 'Escape' || e.code === b.settings) { e.preventDefault(); closeSettings(); }
    return;
  }
  if (uiEditMode) {
    if (e.code === 'Escape') { e.preventDefault(); stopUiEdit(); }
    return;
  }
  if (ggWinOpen) {
    if (e.code === 'Enter') { e.preventDefault(); ggWinAgainBtn?.click(); }
    else if (e.code === 'Escape') { e.preventDefault(); ggWinMenuBtn?.click(); }
    return;
  }
  if (!started) {
    if (e.code === 'Enter' && menuScreen === 'game' && !enterBtn.disabled) enterBtn.click();
    else if (e.code === 'Escape' && menuScreen !== 'main' && overlay.classList.contains('gone') === false) { e.preventDefault(); showMenuScreen('main'); }
    return;
  }
  if (isPortraitPhone()) return;
  if (player.downT > 0) return;
  if (vanguard && vanguard.isActive() && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.code === 'KeyQ' && !e.repeat) { e.preventDefault(); vanguard.useFieldUpgrade(); return; }
    const vgF = ['F1', 'F2', 'F3', 'F4'].indexOf(e.code);
    if (vgF >= 0) { e.preventDefault(); if (!e.repeat) vanguard.useStreak(vgF); return; }
  }
  if (isMoveKey(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === b.maps) { openMapMenu(); return; }
  if (e.code === b.settings) { openSettings(); return; }
  const emoteKey = e.code === b.emotes || ((e.key || '').toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey && !e.altKey);

  if (emoteMenuOpen) {
    if (e.code === 'Tab') {
      e.preventDefault();
      moveEmoteFocus(e.shiftKey ? 'ArrowLeft' : 'ArrowRight');
      return;
    }
    if (e.code === 'Escape' || emoteKey) {
      e.preventDefault();
      closeEmoteMenu();
      return;
    }
    const pick = digitFromEvent(e);
    if (pick >= 1 && pick <= emoteItems.length) {
      e.preventDefault();
      chooseEmote(emoteItems[pick - 1]);
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault();
      moveEmoteFocus(e.code);
      return;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault();
      const el = document.activeElement;
      if (el && el.classList.contains('emote-item')) chooseEmote(el);
      return;
    }
    e.preventDefault();
    return;
  }

  keys[e.code] = true;
  if (e.code === b.jump) queueJump();
  if (e.code === b.medkit) useMedkit();
  if (e.code === b.hud) hud.classList.toggle('hidden');
  if (e.code === b.mute) {
    const m = toggleMute();
    settings.muted = m;
    saveSettings();
    showToast(m ? 'Sound muted.' : 'Sound on.', 1400);
  }
  if (e.code === b.holster) toggleHolster();
  if (e.code === b.reload) startReload();
  if (e.code === b.inspect) startInspect();
  if (e.code === b.view) setFirstPerson(!view.first);
  if (gameMode === 'battlefield' && e.code === 'KeyE' && bfTryPickup()) return;
  if (e.code === b.prevWeapon) cycleWeapon(-1);
  if (e.code === b.nextWeapon) cycleWeapon(1);
  if (emoteKey) toggleEmoteMenu();
  if (e.code === 'Escape' && emote) { emote = null; updateEmoteButtons(); }
  let gunPicked = false;
  for (let i = 0; i < WEAPON_DEFS.length; i++) {
    const k = b['slot' + (i + 1)];
    if (!k) continue;
    if (e.code === k || (k.startsWith('Digit') && e.code === 'Numpad' + k.slice(5))) { selectWeapon(i); gunPicked = true; break; }
  }
  // Number keys always pick guns, even if a saved keybind is missing or was changed.
  if (!gunPicked && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const num = digitFromEvent(e);
    if (num >= 1 && num <= WEAPON_DEFS.length) selectWeapon(num - 1);
    else if ((e.code === 'Digit0' || e.code === 'Numpad0') && WEAPON_DEFS.length > 9) selectWeapon(9);
  }
  for (let i = 0; i < QUICK_EMOTES.length; i++) {
    if (e.code === b['emote' + (i + 1)]) {
      const btn = emoteItems[QUICK_EMOTES[i]];
      if (btn) triggerEmote(btn.dataset.emote, btn.dataset.loop === '1');
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

window.addEventListener('blur', () => {
  for (const k of Object.keys(keys)) keys[k] = false;
  drag = null;
  dragRight = null;
  mouseFire = false;
  mouseAds = false;
  touchFire = false;
  adsTouch = false;
});

// Active input detection: touch, mouse or keyboard, and controller (in pollGamepad).
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') setInputMode('touch');
  else if (e.pointerType === 'mouse') setInputMode('kbm');
}, true);
window.addEventListener('touchstart', () => setInputMode('touch'), { passive: true });
let lastMouseX = null, lastMouseY = null;
window.addEventListener('mousemove', (e) => {
  const moved = lastMouseX === null ? 0 : Math.abs(e.clientX - lastMouseX) + Math.abs(e.clientY - lastMouseY);
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  if (inputMode.current === 'pad' && moved > 3) setInputMode('kbm');
});

function requestLock() {
  if (isTouchDevice || NOLOCK) return;
  try {
    const p = canvas.requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    /* pointer lock is optional: dragging always works */
  }
}

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  document.body.classList.toggle('locked', locked);
  if (!locked) {
    mouseFire = false;
    mouseAds = false;
    dragRight = null;
  }
});

function applyLook(dx, dy, sens = 1) {
  if (settings.invertY) dy = -dy;
  let adsSens = 1;
  if (weapon.ads > 0.5) {
    if (view.first && weapon.def.scope) adsSens = Math.max(0.24, camera.fov / Math.max(1, settings.fov)) * 0.9;
    else if (view.first) adsSens = 0.72;
    else adsSens = 0.62;
  }
  const s = sens * adsSens;
  cam.yaw -= dx * 0.0025 * s;
  if (view.first) {
    view.fpPitch = THREE.MathUtils.clamp(view.fpPitch - dy * 0.0021 * s, FP_MIN_PITCH, FP_MAX_PITCH);
  } else {
    cam.pitch = THREE.MathUtils.clamp(cam.pitch + dy * 0.0021 * s, CAM_MIN_PITCH, CAM_MAX_PITCH);
  }
  lookDelta.x += dx * s;
  lookDelta.y += dy * s;
}

appEl.addEventListener('pointerdown', (e) => {
  if (!started || isPortraitPhone() || player.downT > 0 || emoteMenuOpen || settingsOpen || uiEditMode) return;
  if (e.pointerType === 'touch') {
    // Touch drags work on the scene and on HUD areas, but never on buttons.
    if (e.target && e.target.closest && e.target.closest('button, input, select, textarea, a, label')) return;
    // A touch stick must work even if a mouse pointer lock was active.
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    try { appEl.setPointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
    const vw = window.innerWidth;
    const moveZone = settings.stickSide === 'left' ? e.clientX < vw * 0.45 : e.clientX > vw * 0.58;
    if (moveZone && !touchJoy.active) {
      const r = 62 * settings.stickSize;
      touchJoy.active = true;
      touchJoy.id = e.pointerId;
      touchJoy.ox = e.clientX;
      touchJoy.oy = e.clientY;
      touchJoy.nx = 0;
      touchJoy.ny = 0;
      stickBase.classList.add('active');
      stickBase.style.width = `${r * 2}px`;
      stickBase.style.height = `${r * 2}px`;
      stickBase.style.left = `${e.clientX - r}px`;
      stickBase.style.top = `${e.clientY - r}px`;
      stickBase.style.bottom = 'auto';
      stickKnob.style.transform = 'translate(0px, 0px)';
    } else if (!touchLook.active) {
      touchLook.active = true;
      touchLook.id = e.pointerId;
      touchLook.x = e.clientX;
      touchLook.y = e.clientY;
    }
    if (e.cancelable) e.preventDefault();
    return;
  }
  if (e.target !== canvas) return;
  canvas.focus({ preventScroll: true });
  if (document.pointerLockElement === canvas) {
    if (e.button === 0) mouseFire = true;
    if (e.button === 2) mouseAds = true;
    return;
  }
  if (e.button === 2) {
    mouseAds = true;
    return;
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});

window.addEventListener('pointermove', (e) => {
  // Touch events always come first: pointer lock must never freeze the stick or look drag.
  if (e.pointerType === 'touch') {
    if (touchJoy.active && e.pointerId === touchJoy.id) {
      let dx = e.clientX - touchJoy.ox;
      let dy = e.clientY - touchJoy.oy;
      const len = Math.hypot(dx, dy);
      const max = TOUCH_STICK_RADIUS * settings.stickSize;
      if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
      stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      const mag = Math.min(1, Math.hypot(dx, dy) / max);
      if (len < 0.001 || mag <= TOUCH_STICK_DEAD) {
        touchJoy.nx = 0;
        touchJoy.ny = 0;
      } else {
        const k = (mag - TOUCH_STICK_DEAD) / (1 - TOUCH_STICK_DEAD) / mag;
        touchJoy.nx = (dx / max) * k;
        touchJoy.ny = (-dy / max) * k;
      }
    } else if (touchLook.active && e.pointerId === touchLook.id) {
      const dx = e.clientX - touchLook.x;
      const dy = e.clientY - touchLook.y;
      touchLook.x = e.clientX;
      touchLook.y = e.clientY;
      applyLook(dx, dy, settings.touchSens);
    }
    // FIRE drag-aim: slide the thumb while holding FIRE to turn the aim and the gun.
    if (touchFireAim.active && e.pointerId === touchFireAim.id) {
      const dx = e.clientX - touchFireAim.x;
      const dy = e.clientY - touchFireAim.y;
      touchFireAim.x = e.clientX;
      touchFireAim.y = e.clientY;
      applyLook(dx, dy, settings.touchSens * 1.15);
    }
    return;
  }
  if (document.pointerLockElement === canvas) {
    applyLook(e.movementX, e.movementY, settings.mouseSens);
    return;
  }
  if (drag && e.pointerId === drag.id) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    applyLook(dx, dy, 1.7 * settings.mouseSens);
  }
});

function endPointer(e) {
  if (e.pointerType === 'touch') {
    try { if (appEl.hasPointerCapture?.(e.pointerId)) appEl.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (touchJoy.active && e.pointerId === touchJoy.id) {
      touchJoy.active = false;
      touchJoy.id = null;
      touchJoy.nx = 0;
      touchJoy.ny = 0;
      resetStickBase();
    }
    if (touchLook.active && e.pointerId === touchLook.id) {
      touchLook.active = false;
      touchLook.id = null;
    }
    if (touchFireAim.active && e.pointerId === touchFireAim.id) {
      touchFireAim.active = false;
      touchFireAim.id = null;
      touchFire = false;
      touchFireBtn.classList.remove('active', 'aiming');
    }
    return;
  }
  if (e.type === 'pointercancel') {
    mouseFire = false;
    mouseAds = false;
    drag = null;
    dragRight = null;
    return;
  }
  if (e.button === 0) mouseFire = false;
  if (e.button === 2) mouseAds = false;
  if (drag && e.pointerId === drag.id) {
    const wasClick = drag.moved < 7;
    drag = null;
    if (wasClick && document.pointerLockElement !== canvas) requestLock();
  }
}
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);

canvas.addEventListener('wheel', (e) => {
  if (!started) return;
  e.preventDefault();
  if (view.first) {
    if (Math.abs(e.deltaY) > 0) cycleWeapon(e.deltaY > 0 ? 1 : -1);
  } else {
    cam.dist = THREE.MathUtils.clamp(cam.dist * (1 + e.deltaY * 0.0011), CAM_MIN_DIST, CAM_MAX_DIST);
  }
}, { passive: false });

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Mouse buttons use per-button mouse events: pointer events only fire pointerdown for the
// first button, so holding right mouse (aim) used to block the left mouse (fire) button.
window.addEventListener('mousedown', (e) => {
  if (!started || isPortraitPhone() || player.downT > 0 || emoteMenuOpen || settingsOpen || uiEditMode) return;
  if (e.target !== canvas) return;
  canvas.focus({ preventScroll: true });
  if (e.button === 0) mouseFire = true;
  if (e.button === 2) mouseAds = true;
  if (e.button === 2 && document.pointerLockElement !== canvas) {
    dragRight = { x: e.clientX, y: e.clientY };
  }
});
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) return;
  if (!dragRight || drag) return;
  const dx = e.clientX - dragRight.x;
  const dy = e.clientY - dragRight.y;
  dragRight.x = e.clientX;
  dragRight.y = e.clientY;
  if (e.buttons & 2) applyLook(dx, dy, 1.7 * settings.mouseSens);
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseFire = false;
  if (e.button === 2) { mouseAds = false; dragRight = null; }
});

for (const btn of emoteItems) {
  btn.addEventListener('click', () => chooseEmote(btn));
}
if (btnEmotes) {
  btnEmotes.addEventListener('click', () => {
    toggleEmoteMenu();
    btnEmotes.blur();
  });
}
if (btnMedkit) {
  btnMedkit.addEventListener('click', () => {
    useMedkit();
    btnMedkit.blur();
  });
}
if (touchMedkitBtn) {
  touchMedkitBtn.addEventListener('click', (e) => {
    e.preventDefault();
    useMedkit();
    touchMedkitBtn.blur();
  });
}
if (emoteMenuEl) {
  emoteMenuEl.addEventListener('pointerdown', (e) => {
    if (e.target === emoteMenuEl) closeEmoteMenu();
  });
}

for (const btn of weaponSlotButtons) {
  btn.addEventListener('click', () => {
    selectWeapon(parseInt(btn.dataset.slot, 10));
    btn.blur();
  });
}

btnView.addEventListener('click', () => {
  setFirstPerson(!view.first);
  btnView.blur();
});
btnHolster.addEventListener('click', () => {
  toggleHolster();
  btnHolster.blur();
});
btnReload.addEventListener('click', () => {
  startReload();
  btnReload.blur();
});
if (btnInspect) {
  btnInspect.addEventListener('click', () => {
    startInspect();
    btnInspect.blur();
  });
}
pickupPromptEl?.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  bfTryPickup();
});
pickupPromptEl?.addEventListener('click', (e) => {
  // Keyboard activation (Enter / Space) sends a click with detail 0.
  if (e.detail === 0) bfTryPickup();
  pickupPromptEl.blur();
});

// Bind touch buttons for every device: hybrid laptops and tablets can switch to touch at any time.
touchJump.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  queueJump();
});
touchSprint.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  touchSprint.blur();
  sprintTouch = !sprintTouch;
  touchSprint.classList.toggle('active', sprintTouch);
});

// FIRE / ADS buttons use pointer events, so drag-aim also works on touch laptops and test browsers.
touchFireBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  touchFire = true;
  touchFireBtn.classList.add('active');
  touchFireAim.active = true;
  touchFireAim.id = e.pointerId;
  touchFireAim.x = e.clientX;
  touchFireAim.y = e.clientY;
  touchFireBtn.classList.add('aiming');
  try { touchFireBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  if (!weapon.drawn) toggleHolster();
});
const endFire = (e) => {
  e.preventDefault();
  touchFire = false;
  touchFireBtn.classList.remove('active', 'aiming');
  if (touchFireAim.id === e.pointerId || e.type === 'pointercancel') {
    touchFireAim.active = false;
    touchFireAim.id = null;
  }
};
touchFireBtn.addEventListener('pointerup', endFire);
touchFireBtn.addEventListener('pointercancel', endFire);
touchAdsBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  adsTouch = !adsTouch;
  touchAdsBtn.classList.toggle('active', adsTouch);
});

function showStartToast() {
  if (isVanguardMode()) {
    const tips = {
      ffa: 'FREE-FOR-ALL · First to 30 kills. You respawn, bots respawn. F1-F4 use killstreaks, Q uses your field upgrade.',
      domination: 'DOMINATION · Stand in zones A, B and C to capture them. Hold zones to score. First team to 200 wins. F1-F4 streaks · Q field upgrade.',
      hardpoint: 'HARDPOINT · Hold the active hill. It moves every 45 seconds. First team to 200 wins. F1-F4 streaks · Q field upgrade.',
    };
    showToast(tips[gameMode] || 'Vanguard mode active.', 6500);
  } else if (gameMode === 'battlefield') {
    showToast('BATTLEFIELD · You start with a pistol. Find guns on crates and tables, capture flags A, B and C. First team to 30 wins!', 7000);
  } else if (isZombieMode()) {
    const modeToast = gameMode === 'gungame' ? 'GUN GAME ARENA · Every kill gives you the next gun. Clear all 40 guns to win. One life — no respawn!' : gameMode === 'endless' ? 'ZOMBIE ENDLESS · They keep coming. One life — no respawn. Survive as long as you can.' : gameMode === 'nightmare' ? 'NIGHTMARE · Strong zombies in growing waves. One life — no respawn. Keep moving and aim for the head.' : 'ZOMBIE WAVES · Easy start, then each wave gets bigger and tougher. One life — no respawn.';
    showToast(modeToast, 6000);
  } else {
    showToast(currentMapId === 'sandbox' ? `SANDBOX READY · ${sandboxSummaryText()}. One life — no respawn. Press P for the map menu to change the setup.` : mapInfo(currentMapId).toast, 9000);
  }
}

function startMatchFromMenu() {
  if (!assetsReady || started) return;
  if (gameMode === 'battlefield' && selectedMapId !== 'battlefield') {
    gameMode = 'classic';
    lastSpMode = 'classic';
    try { localStorage.setItem(MODE_KEY, 'classic'); } catch (e) { /* ignore */ }
  }
  if (gameMode === 'gungame') selectedMapId = 'gungame';
  // Always build the match fresh, even when mode and map did not change.
  loadMap(selectedMapId);
  updateMapUi();
  player.downT = 0; player.hp = player.maxHp; document.body.classList.remove('down'); resetPlayer();
  hideGunGameWin();
  started = true;
  window.__nightfall.started = true;
  initAudio();
  enterBtn.blur();
  overlay.classList.add('gone');
  hud.classList.remove('hidden');
  hud.setAttribute('aria-hidden', 'false');
  if (isTouchDevice) {
    lockLandscape();
    touchUI.classList.remove('hidden');
    touchUI.setAttribute('aria-hidden', 'false');
  }
  requestLock();
  canvas.focus({ preventScroll: true });
  if (mixer) playAction('Idle', { fade: 0.1 });
  showStartToast();
}

// Debug shortcut: start Battlefield directly. In the UI it is picked as a map in Singleplayer.
function startBattlefieldFromMenu() {
  if (!assetsReady || started) return;
  if (gameMode === 'multiplayer') mpCloseAll();
  gameMode = 'battlefield';
  selectedMapId = 'battlefield';
  startMatchFromMenu();
}

// Start a fresh match after a loss (new run, not a respawn in the old run).
function restartAfterGameOver() {
  if (!assetsReady) return;
  lastResultWasLoss = false;
  hideGunGameWin();
  resetScore();
  const keepMap = currentMapId === 'battlefield' ? 'battlefield' : (isMapId(selectedMapId) ? selectedMapId : currentMapId);
  if (gameMode === 'gungame') selectedMapId = 'gungame';
  loadMap(keepMap);
  player.downT = 0; player.hp = player.maxHp; document.body.classList.remove('down'); resetPlayer();
  started = true;
  window.__nightfall.started = true;
  initAudio();
  overlay.classList.add('gone');
  hud.classList.remove('hidden');
  hud.setAttribute('aria-hidden', 'false');
  if (isTouchDevice) {
    lockLandscape();
    touchUI.classList.remove('hidden');
    touchUI.setAttribute('aria-hidden', 'false');
  }
  requestLock();
  canvas.focus({ preventScroll: true });
  if (mixer) playAction('Idle', { fade: 0.1 });
  showToast(isVanguardMode() ? `NEW MATCH · ${mapInfo(currentMapId).name.toUpperCase()} · ${modeLabel(gameMode)} · Vanguard rules` : `TRY AGAIN · ${mapInfo(currentMapId).name.toUpperCase()} · ${modeLabel(gameMode)} · one life, no respawn`, 3200);
}

enterBtn.addEventListener('click', () => {
  if (!assetsReady || started || gameMode === 'multiplayer') return;
  if (gameMode === 'gungame') {
    selectedMapId = 'gungame';
  } else if (settings.randomize) {
    const pool = MAP_IDS.filter((m) => m !== currentMapId && m !== 'battlefield' && m !== 'gungame' && isMapId(m));
    const pick = pool[Math.floor(Math.random() * pool.length)] || 'compound';
    selectedMapId = pick;
    if (gameMode === 'battlefield') gameMode = normalLastSpMode();
  }
  startMatchFromMenu();
});

for (const c of mapCards) {
  c.addEventListener('click', () => {
    if (settings.randomize) {
      settings.randomize = false;
      saveSettings();
      applySettings();
    }
    const id = isMapId(c.dataset.map) ? c.dataset.map : 'compound';
    if (gameMode === 'multiplayer') {
      // Multiplayer: pick a map and stay on the room panel; Gun Game Arena is single-player only.
      selectedMapId = id === 'gungame' || id === 'battlefield' ? 'compound' : id;
      loadMap(selectedMapId);
      updateMapUi();
      c.blur();
      return;
    }
    selectedMapId = id;
    if (id === 'gungame') {
      gameMode = 'gungame';
    } else if (id === 'battlefield') {
      gameMode = 'battlefield';
    } else if (gameMode === 'gungame' || gameMode === 'battlefield' || gameMode === 'multiplayer') {
      gameMode = normalLastSpMode();
    }
    saveGameMode();
    loadMap(selectedMapId);
    updateMapUi();
    // Map first, then mode: choosing a map moves to the mode step for that map.
    if (menuScreen === 'game') setSpStep('modes');
    c.blur();
  });
}
for (const c of modeCards) {
  c.addEventListener('click', () => {
    const mode = c.dataset.mode;
    if (!GAME_MODES[mode] || mode === 'multiplayer') return;
    if (selectedMapId === 'gungame' && mode !== 'gungame') return;
    const bfOk = selectedMapId === 'battlefield';
    if (mode === 'gungame' && selectedMapId !== 'gungame') return;
    if (mode === 'battlefield' && !bfOk) return;
    if (gameMode === 'multiplayer') mpCloseAll();
    gameMode = mode;
    saveGameMode();
    loadMap(selectedMapId);
    updateMapUi();
    c.blur();
  });
}
spChangeMap?.addEventListener('click', () => { setSpStep('maps'); spChangeMap.blur(); });
ggWinAgainBtn?.addEventListener('click', () => {
  if (gameMode === 'multiplayer') mpRematchRequest();
  else if (gameMode === 'battlefield') bfRestart();
  else if (isVanguardMode()) { lastResultWasLoss = true; restartAfterGameOver(); }
  else if (lastResultWasLoss) restartAfterGameOver();
  else gunGameRestart();
  ggWinAgainBtn.blur();
});
ggWinMenuBtn?.addEventListener('click', () => {
  if (gameMode === 'multiplayer') mpLeaveToMenu();
  else {
    const wasBf = gameMode === 'battlefield';
    hideGunGameWin();
    lastResultWasLoss = false;
    if (wasBf) bf.wonOpen = false;
    openMapMenu();
  }
  ggWinMenuBtn.blur();
});
if (btnMap) {
  btnMap.addEventListener('click', (e) => {
    e.preventDefault();
    openMapMenu();
    btnMap.blur();
  });
}

/* ------------------------------------------------------------------ */
/* Sandbox setup panel                                                 */
/* ------------------------------------------------------------------ */
const sandboxPanel = document.getElementById('sandboxPanel');
const sbEls = {
  bots: document.getElementById('sbBots'), botsVal: document.getElementById('sbBotsVal'),
  difficulty: document.getElementById('sbDifficulty'), behaviour: document.getElementById('sbBehaviour'),
  botWeapon: document.getElementById('sbBotWeapon'), loadout: document.getElementById('sbLoadout'),
  speed: document.getElementById('sbSpeed'), speedVal: document.getElementById('sbSpeedVal'),
  health: document.getElementById('sbHealth'), healthVal: document.getElementById('sbHealthVal'),
  dummies: document.getElementById('sbDummies'), dummiesVal: document.getElementById('sbDummiesVal'),
  timeOfDay: document.getElementById('sbTime'), weather: document.getElementById('sbWeather'),
  botsRespawn: document.getElementById('sbBotsRespawn'),
  lowGravity: document.getElementById('sbLowGrav'), infiniteAmmo: document.getElementById('sbInfAmmo'),
  reset: document.getElementById('sbReset'), summary: document.getElementById('sbSummary'),
};
function updateSandboxPanel() {
  if (!sbEls.bots) return;
  sbEls.bots.value = sandbox.bots; sbEls.botsVal.textContent = sandbox.bots;
  sbEls.difficulty.value = sandbox.difficulty;
  sbEls.behaviour.value = sandbox.behaviour;
  sbEls.botWeapon.value = sandbox.botWeapon;
  sbEls.loadout.value = sandbox.loadout;
  sbEls.speed.value = sandbox.speed; sbEls.speedVal.textContent = `${sandbox.speed}%`;
  sbEls.health.value = sandbox.health; sbEls.healthVal.textContent = sandbox.health;
  sbEls.dummies.value = sandbox.dummies; sbEls.dummiesVal.textContent = sandbox.dummies;
  sbEls.timeOfDay.value = sandbox.timeOfDay;
  sbEls.weather.value = sandbox.weather;
  sbEls.botsRespawn.checked = sandbox.botsRespawn;
  sbEls.lowGravity.checked = sandbox.lowGravity;
  sbEls.infiniteAmmo.checked = sandbox.infiniteAmmo;
  if (sbEls.summary) sbEls.summary.textContent = sandboxSummaryText();
}
function applySandboxPanel(reload) {
  if (!sbEls.bots) return;
  sandbox = normalizeSandbox({
    bots: sbEls.bots.value, difficulty: sbEls.difficulty.value, behaviour: sbEls.behaviour.value,
    botWeapon: sbEls.botWeapon.value, loadout: sbEls.loadout.value, speed: sbEls.speed.value,
    health: sbEls.health.value, dummies: sbEls.dummies.value, timeOfDay: sbEls.timeOfDay.value,
    weather: sbEls.weather.value, botsRespawn: sbEls.botsRespawn.checked,
    lowGravity: sbEls.lowGravity.checked, infiniteAmmo: sbEls.infiniteAmmo.checked,
  });
  saveSandboxConfig();
  updateSandboxPanel();
  if (reload && currentMapId === 'sandbox') loadMap('sandbox');
  updateEnterLabel();
}
if (sbEls.bots) {
  for (const key of ['bots', 'speed', 'health', 'dummies']) {
    sbEls[key].addEventListener('input', () => applySandboxPanel(false));
    sbEls[key].addEventListener('change', () => applySandboxPanel(true));
  }
  for (const key of ['difficulty', 'behaviour', 'botWeapon', 'loadout', 'timeOfDay', 'weather', 'botsRespawn', 'lowGravity', 'infiniteAmmo']) {
    sbEls[key].addEventListener('change', () => applySandboxPanel(true));
  }
  sbEls.reset.addEventListener('click', () => {
    sandbox = { ...SANDBOX_DEFAULTS };
    saveSandboxConfig();
    updateSandboxPanel();
    if (currentMapId === 'sandbox') loadMap('sandbox');
  });
  updateSandboxPanel();
}

/* ------------------------------------------------------------------ */
/* Update loop                                                         */
/* ------------------------------------------------------------------ */
const tmpF = new THREE.Vector3();
const tmpR = new THREE.Vector3();
const tmpWish = new THREE.Vector3();
const tmpV1 = new THREE.Vector3();
const desiredTarget = new THREE.Vector3();
const camDir = new THREE.Vector3();
let fpsAcc = 0;
let fpsFrames = 0;
let stepDustT = 0;

function updatePlayer(dt, moving, sprinting, firingHeld) {
  const sandboxRules = isSandboxMap() && !isMultiplayer();
  const lowG = sandboxRules && sandbox.lowGravity;
  const speedTarget = (sprinting ? SPRINT_SPEED : WALK_SPEED) * (sandboxRules ? sandbox.speed / 100 : 1) * (vanguard ? vanguard.moveSpeedMult() : 1);
  const accel = player.grounded ? 13 : 6.5;
  player.vel.x = THREE.MathUtils.damp(player.vel.x, tmpWish.x * speedTarget, accel, dt);
  player.vel.z = THREE.MathUtils.damp(player.vel.z, tmpWish.z * speedTarget, accel, dt);
  if (!moving) {
    const damp = Math.exp(-16 * dt);
    player.vel.x *= damp;
    player.vel.z *= damp;
  }

  // Facing: first person follows the camera; a drawn weapon faces the camera
  // while aiming, firing or standing; otherwise face the direction of travel.
  let targetYaw = null;
  if (rig.freezeYaw != null) targetYaw = rig.freezeYaw;
  else if (view.first) targetYaw = cam.yaw + Math.PI;
  else if (weapon.drawn && (weapon.ads > 0.25 || firingHeld || elapsed - weapon.lastShot < 1.2 || !moving)) targetYaw = cam.yaw + Math.PI;
  else if (moving) targetYaw = Math.atan2(tmpWish.x, tmpWish.z);
  if (targetYaw !== null) {
    let diff = targetYaw - player.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    player.yaw += diff * Math.min(1, dt * (view.first ? 22 : 12));
  }

  // Jump buffer + coyote time: a press just before landing or just after
  // walking off a ledge still jumps, so inputs never feel dropped.
  if (jumpBuffer > 0) jumpBuffer = Math.max(0, jumpBuffer - dt);
  if (player.grounded) coyoteT = COYOTE_TIME;
  else coyoteT = Math.max(0, coyoteT - dt);
  if (jumpBuffer > 0 && coyoteT > 0) {
    jumpBuffer = 0;
    coyoteT = 0;
    player.vy = JUMP_VELOCITY * (lowG ? 1.22 : 1);
    player.grounded = false;
  }

  // Move in small sub-steps and slide on whichever axis stays free.
  const dx = player.vel.x * dt;
  const dz = player.vel.z * dt;
  const dist = Math.hypot(dx, dz);
  if (dist > 0.0001) {
    const steps = Math.min(8, Math.max(1, Math.ceil(dist / 0.07)));
    const sx = dx / steps;
    const sz = dz / steps;
    let blockedX = false;
    let blockedZ = false;
    for (let s = 0; s < steps; s++) {
      const px = player.pos.x;
      const pz = player.pos.z;
      if (isFree(px + sx, pz + sz)) {
        player.pos.x = px + sx;
        player.pos.z = pz + sz;
        continue;
      }
      const freeX = !blockedX && isFree(px + sx, pz);
      const freeZ = !blockedZ && isFree(px, pz + sz);
      if (freeX) {
        player.pos.x = px + sx;
        blockedZ = true;
      } else if (freeZ) {
        player.pos.z = pz + sz;
        blockedX = true;
      } else {
        blockedX = true;
        blockedZ = true;
        break;
      }
    }
    // Keep forward speed while airborne against low cover: the jump can carry
    // the player over a barricade as soon as the feet clear its top.
    if (blockedX && player.grounded) player.vel.x = 0;
    if (blockedZ && player.grounded) player.vel.z = 0;
  }
  clampPlayerToMap();

  const prevY = player.pos.y;
  const gh = supportHeight(player.pos.x, player.pos.z, player.pos.y);
  if (player.grounded) {
    if (gh < player.pos.y - 0.35) {
      // Walked off a ledge: fall with gravity instead of sticking to the ground.
      player.grounded = false;
      player.vy = 0;
    } else {
      player.pos.y = THREE.MathUtils.damp(player.pos.y, gh, 22, dt);
    }
  } else {
    player.vy -= GRAVITY * (lowG ? 0.42 : 1) * dt;
    player.pos.y += player.vy * dt;
    // Swept landing: catch a low top crossed during this frame, so a fast fall
    // lands on the barricade instead of dropping through it at low FPS.
    const ghLand = player.vy <= 0
      ? Math.max(gh, supportHeight(player.pos.x, player.pos.z, prevY + 0.05))
      : gh;
    if (player.pos.y <= ghLand && player.vy <= 0) {
      const landV = -player.vy;
      player.pos.y = ghLand;
      player.vy = 0;
      player.grounded = true;
      coyoteT = COYOTE_TIME;
      if (landV > 4.0) spawnPuff(tmpV1.set(player.pos.x, ghLand + 0.12, player.pos.z), 0.5, 0.45, 0.3);
    }
  }

  playerRoot.position.copy(player.pos);
  playerRoot.rotation.y = player.yaw;

  if (contactShadow) {
    const h = Math.max(0, player.pos.y - gh);
    contactShadow.position.set(player.pos.x, gh + 0.025, player.pos.z);
    contactShadow.material.opacity = 0.55 * THREE.MathUtils.clamp(1 - h / 2.2, 0.15, 1);
    contactShadow.scale.setScalar(1 + h * 0.22);
    contactShadow.visible = !view.first;
  }
}

function updateCamera(dt, sprinting) {
  const ads = weapon.ads;
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const scopedNow = weapon.drawn && !!weapon.def.scope && ads > 0.72 && medkitT <= 0;
  if (view.first) {
    const bobAmt = player.grounded ? Math.min(1, speed / SPRINT_SPEED) : 0;
    view.bob += dt * (6.5 + bobAmt * 6.0) * (speed > 0.2 ? 1 : 0);
    const bobScale = (1 - ads * 0.75);
    const bobY = Math.sin(view.bob * 2) * 0.022 * bobAmt * bobScale;
    const bobX = Math.cos(view.bob) * 0.016 * bobAmt * bobScale;
    const rx = Math.cos(cam.yaw);
    const rz = -Math.sin(cam.yaw);
    camera.position.set(player.pos.x + rx * bobX, player.pos.y + FP_EYE + bobY, player.pos.z + rz * bobX);
    camera.rotation.set(view.fpPitch, cam.yaw, 0, 'YXZ');
    if (scopedNow) {
      // Small breathing sway through the scope glass.
      const sk = camera.fov / 58;
      camera.rotation.x += Math.sin(elapsed * 1.9) * 0.0011 * sk;
      camera.rotation.y += Math.sin(elapsed * 1.2 + 1.0) * 0.0008 * sk;
    }
    const base = settings.fov + (sprinting ? 6 : 0);
    const targetFov = weapon.drawn && weapon.def.type === 'gun' ? THREE.MathUtils.lerp(base, weapon.def.adsFov, ads) : base;
    cam.fov = THREE.MathUtils.damp(cam.fov, targetFov, 10, dt);
  } else {
    const useGun = weapon.drawn && weapon.def.type === 'gun';
    const shoulder = weapon.drawn && !emoteMenuOpen ? 0.42 + ads * 0.16 : 0;
    // Aiming zooms the third-person camera in toward the held gun.
    const adsDist = weapon.def.id === 'sniper' ? 1.5 : 2.0;
    const dist = weapon.drawn ? THREE.MathUtils.lerp(cam.dist, Math.min(cam.dist, adsDist), ads) : cam.dist;
    const viewYaw = cam.yaw + dbgOrbit;
    const rx = Math.cos(viewYaw);
    const rz = -Math.sin(viewYaw);
    desiredTarget.set(player.pos.x + rx * shoulder + Math.sin(viewYaw) * ads * 0.22, player.pos.y + 1.42 - ads * 0.04, player.pos.z + rz * shoulder + Math.cos(viewYaw) * ads * 0.22);
    cam.target.lerp(desiredTarget, 1 - Math.exp(-11 * dt));
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    camDir.set(Math.sin(viewYaw) * cp, sp, Math.cos(viewYaw) * cp);
    // Camera collision: shorten the boom to the first wall between player and camera.
    let wantDist = dist;
    if (collisionMeshes.length) {
      raycaster.set(cam.target, camDir);
      raycaster.near = 0.05;
      raycaster.far = dist + 0.3;
      const hits = raycaster.intersectObjects(collisionMeshes, false);
      if (hits.length) wantDist = Math.max(0.55, hits[0].distance - 0.28);
    }
    // Snap in at once when blocked, ease back out when clear.
    cam.arm = wantDist < cam.arm ? wantDist : THREE.MathUtils.damp(cam.arm, wantDist, 5, dt);
    const armDist = Math.min(dist, cam.arm);
    camera.position.set(
      cam.target.x + camDir.x * armDist,
      cam.target.y + camDir.y * armDist,
      cam.target.z + camDir.z * armDist
    );
    const minY = groundHeight(camera.position.x, camera.position.z) + 0.42;
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(cam.target);
    const base = 58 + (settings.fov - 60) + (sprinting ? 6 : 0);
    const adsFov = Math.max(30, (weapon.def.adsFov || 46) + 4);
    const targetFov = useGun ? THREE.MathUtils.lerp(base, adsFov, ads) : base;
    cam.fov = THREE.MathUtils.damp(cam.fov, targetFov, 8, dt);
  }
  if (view.shake > 0.001) {
    const s = view.shake;
    camera.position.x += (Math.random() - 0.5) * 0.03 * s;
    camera.position.y += (Math.random() - 0.5) * 0.03 * s;
    camera.rotation.z += (Math.random() - 0.5) * 0.02 * s;
    view.shake = THREE.MathUtils.damp(view.shake, 0, 9, dt);
  } else {
    view.shake = 0;
  }
  if (Math.abs(camera.fov - cam.fov) > 0.01) {
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
  }
}

function updateSun() {
  skyUniforms.uTime.value = elapsed;
  sun.target.position.set(player.pos.x, player.pos.y, player.pos.z);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 62);
  sun.target.updateMatrixWorld();
  fill.position.set(player.pos.x + 30, 22, player.pos.z - 24);
  fill.target.position.copy(player.pos);
  fill.target.updateMatrixWorld();
}

function updateHud(dt, moving, sprinting) {
  const speed = Math.hypot(player.vel.x, player.vel.z);
  let stance = 'STANDING';
  let cls = '';
  if (player.downT > 0) { stance = 'DOWN'; cls = 'reload'; }
  else if (!player.grounded) { stance = 'AIRBORNE'; cls = 'air'; }
  else if (emoteMenuOpen) { stance = 'CHOOSE EMOTE'; cls = 'emote'; }
  else if (emote) { stance = `EMOTE · ${emote.name.toUpperCase()}`; cls = 'emote'; }
  else if (medkitT > 0) { stance = medkitPhase === 'drink' ? 'DRINKING · MEDKIT' : medkitPhase === 'eat' ? 'TAKING PILLS · MEDKIT' : 'USING MEDKIT'; cls = 'emote'; }
  else if (weapon.reloading > 0) { stance = 'RELOADING'; cls = 'reload'; }
  else if (sprinting && moving) { stance = 'SPRINT'; cls = 'sprint'; }
  else if (moving) { stance = 'WALK'; cls = ''; }
  if (stanceEl.dataset.v !== stance) {
    stanceEl.dataset.v = stance;
    stanceEl.textContent = stance;
    stanceEl.className = `stance ${cls}`;
  }
  speedEl.textContent = `${speed.toFixed(1)} m/s`;
  fpsAcc += dt;
  fpsFrames += 1;
  if (fpsAcc >= 0.5) {
    fpsEl.textContent = `${Math.round(fpsFrames / fpsAcc)} fps`;
    fpsAcc = 0;
    fpsFrames = 0;
  }

  // Score chip + floating score pop
  if (scoreShown !== score) {
    scoreShown = score;
    if (scoreValEl) scoreValEl.textContent = String(score);
  }
  if (scorePopT > 0) {
    scorePopT -= dt;
    if (scorePopT <= 0) {
      if (scorePopEl) scorePopEl.classList.remove('show');
      if (scoreChip) scoreChip.classList.remove('pop');
    }
  }

  // Health, damage vignette, mission chip
  const hpK = Math.max(0, player.hp / player.maxHp);
  if (hpFill) {
    hpFill.style.width = `${(hpK * 100).toFixed(1)}%`;
    hpFill.classList.toggle('low', hpK < 0.35);
  }
  if (hpText) hpText.textContent = `HP ${Math.ceil(player.hp)}`;
  if (brandSub) {
    const sub = `${(MAP_INFO[currentMapId] || MAP_INFO.compound).sub} · HP ${Math.ceil(player.hp)}`;
    if (brandSub.textContent !== sub) brandSub.textContent = sub;
  }
  damageFlash = Math.max(0, damageFlash - dt * 2.2);
  if (damageVignette) {
    const low = hpK < 0.35 && player.downT <= 0 ? 0.18 + Math.sin(elapsed * 4) * 0.06 : 0;
    damageVignette.style.opacity = Math.min(1, damageFlash * 0.85 + low + (player.downT > 0 ? 0.5 : 0)).toFixed(2);
  }
  if (missionText) {
    let txt;
    if (gameMode === 'gungame') {
      const nxt = GG_DEFS[gg.idx + 1];
      txt = gg.won
        ? `GUN GAME WIN · SCORE ${score} · ${gg.kills} KILL${gg.kills === 1 ? '' : 'S'}`
        : `GUN GAME · GUN ${gg.idx + 1}/${GG_DEFS.length} · NEXT ${nxt ? nxt.short : 'WIN'} · ${nxt ? '1 KILL' : 'LAST GUN'}`;
    } else if (gameMode === 'battlefield') {
      txt = `BATTLEFIELD · BLUE ${bf.blue} — ${bf.red} RED · FIRST TO ${BF_GOAL}`;
    } else if (gameMode === 'multiplayer') {
      txt = `MULTIPLAYER 1 VS 1 · YOU ${mp.myScore} — ${mp.theirScore} RIVAL · ONE LIFE · FIRST KILL WINS`;
    } else if (isZombieMode()) {
      const alive = enemies.filter((e) => e.zombie && !e.dead).length;
      if (gameMode === 'endless') {
        const tier = Math.max(0, Math.floor(Math.max(0, endlessT) / 45));
        txt = `ENDLESS · KILLS ${zombieKills} · LEVEL ${tier + 1} · ALIVE ${alive}`;
      } else {
        const tag = gameMode === 'nightmare' ? 'NIGHTMARE' : 'WAVE';
        txt = !waveActive && wave > 0 ? `${tag} ${wave} CLEAR · NEXT IN ${Math.max(0, waveBreak).toFixed(1)}s` : `${tag} ${Math.max(1, wave)} · ALIVE ${alive} · LEFT ${Math.max(0, waveTotal - waveKilled)}`;
        if (supply.active) {
          if (supply.phase === 'fall') txt += ' · DROP INBOUND';
          else if (supply.phase === 'landed') txt += ` · CRATE ${Math.round(Math.hypot(player.pos.x - supply.x, player.pos.z - supply.z))}m`;
          else if (supply.phase === 'opening') txt += ' · OPENING CRATE';
        }
      }
    } else if (currentMapId === 'sandbox') {
      const alive = enemies.filter((e) => !e.dead).length;
      const dAll = targets.filter((t) => t.dummy);
      const dUp = dAll.filter((t) => !t.down).length;
      txt = `KILLS ${sandboxKills} · BOTS ${alive}/${sandboxTotal}${dAll.length ? ` · DUMMIES ${dUp}/${dAll.length}` : ''}`;
    } else if (mapInfo(currentMapId).hostile) {
      const alive = enemies.filter((e) => !e.dead).length;
      txt = `HOSTILES ${alive}/${enemies.length || 6}`;
    } else {
      const acc = rangeShots > 0 ? Math.round(Math.min(1, rangeHits / rangeShots) * 100) : 0;
      txt = `RANGE · ${rangeScore} PTS · ${acc}%`;
    }
    if (missionText.textContent !== txt) missionText.textContent = txt;
  }

  // Weapon HUD
  const def = weapon.def;
  const a = ammo[weapon.index];
  weaponNameEl.textContent = def.name;
  weaponModeEl.textContent = def.mode;
  if (weaponIconEl) {
    const iconSrc = def.icon || '';
    if (iconSrc) {
      if (weaponIconEl.getAttribute('src') !== iconSrc) weaponIconEl.src = iconSrc;
      if (weaponIconEl.style.visibility) weaponIconEl.style.visibility = '';
    } else if (weaponIconEl.style.visibility !== 'hidden') weaponIconEl.style.visibility = 'hidden';
  }
  if (def.type === 'knife') {
    ammoMagEl.textContent = '∞';
    ammoReserveEl.textContent = '';
    ammoSlashEl.style.display = 'none';
  } else {
    ammoMagEl.textContent = a.mag;
    ammoReserveEl.textContent = a.reserve;
    ammoSlashEl.style.display = '';
  }
  let wstate = 'HOLSTERED';
  if (weapon.drawn) {
    if (weapon.reloading > 0) wstate = 'RELOADING';
    else if (def.type === 'knife') wstate = 'READY';
    else if (a.mag === 0) wstate = a.reserve > 0 ? 'RELOAD' : 'EMPTY';
    else wstate = 'READY';
  }
  if (weaponStateEl.dataset.v !== wstate) {
    weaponStateEl.dataset.v = wstate;
    weaponStateEl.textContent = wstate;
    weaponStateEl.className = `wp-state${wstate === 'RELOADING' ? ' warn' : wstate === 'EMPTY' ? ' bad' : ''}`;
  }
  viewModeEl.textContent = view.first ? '1ST PERSON' : '3RD PERSON';
  const holsterLabel = weapon.drawn ? 'HOLSTER' : 'DRAW';
  if (btnHolster.dataset.v !== holsterLabel) {
    btnHolster.dataset.v = holsterLabel;
    btnHolster.querySelector('span').textContent = holsterLabel;
  }
  hitsEl.textContent = `HITS ${hits}`;
  if (btnInspect) btnInspect.classList.toggle('active', weapon.inspectT > 0);
  weaponPanel.classList.toggle('holstered', !weapon.drawn);
  const activeSlot = gameMode === 'battlefield' ? bf.carried.indexOf(weapon.index) : weapon.index;
  for (let i = 0; i < weaponSlotButtons.length; i++) {
    weaponSlotButtons[i].classList.toggle('active', i === activeSlot);
  }
  updateGunGameHud();
  updateMpHud();

  const scoped = view.first && weapon.drawn && !!def.scope && weapon.ads > 0.72 && medkitT <= 0;
  document.body.classList.toggle('scoped', scoped);
  for (const cls of ['acog', 'pso', 'sniper']) document.body.classList.toggle(`scope-${cls}`, scoped && def.scope === cls);
  if (scoped && scopeTag) {
    const stag = def.scopeName || 'SCOPE';
    if (scopeTag.textContent !== stag) scopeTag.textContent = stag;
  }
  const showCross = weapon.drawn && !scoped && !emote && !emoteMenuOpen && medkitT <= 0;
  crosshairEl.classList.toggle('on', showCross);
  if (showCross) {
    let spread = 5 + weapon.bloom * 14 + (speed / SPRINT_SPEED) * 8 + (player.grounded ? 0 : 10) - weapon.ads * 3;
    const isSniper = def.id === 'sniper' || def.mode === 'BOLT' || def.cat === 'sniper';
    if (isSniper && weapon.ads <= 0.5) spread = Math.max(spread, 36);
    crosshairEl.style.setProperty('--spread', `${Math.max(2, spread).toFixed(1)}px`);
  }
  if (hitMarkerT > 0) {
    hitMarkerT -= dt;
    hitMarkerEl.classList.add('on');
    const hmK = Math.min(1, hitMarkerT / 0.22);
    hitMarkerEl.style.opacity = Math.max(0, hmK).toFixed(2);
    hitMarkerEl.style.transform = `scale(${(1.45 - hmK * 0.45 + (hitMarkerEl.classList.contains('kill') ? 0.22 : 0)).toFixed(2)})`;
    if (hitMarkerT <= 0) { hitMarkerEl.classList.remove('on'); hitMarkerEl.classList.remove('head'); hitMarkerEl.classList.remove('kill'); }
  }
}

function renderScene(dt) {
  if (NORENDER) return;
  if (composer) {
    if (gradePass) gradePass.uniforms.uTime.value = elapsed;
    composer.render(dt);
  } else {
    renderer.render(scene, camera);
  }
}

function renderFrame(dt) {
  pollGamepad();
  handlePadInput();
  if (!started) {
    elapsed += dt;
    if (grid) {
      playerRoot.position.copy(player.pos);
      playerRoot.rotation.y = player.yaw + Math.sin(elapsed * 0.35) * 0.16;
    }
    skyMesh.position.copy(camera.position);
    updateSun();
    if (mixer) mixer.update(dt);
    renderScene(dt);
    return;
  }

  elapsed += dt;

  if (settingsOpen || uiEditMode || ggWinOpen || mp.linkLost || isPortraitPhone()) {
    // Paused: keep drawing the scene, but do not simulate the fight.
    updateCamera(dt, false);
    updateEffects(dt);
    updateSun();
    skyMesh.position.copy(camera.position);
    updateHud(dt, false, false);
    lookDelta.x = 0;
    lookDelta.y = 0;
    renderScene(dt);
    return;
  }

  // No respawn: death opens the YOU LOSE / game over screen (ggWinOpen pauses the match).
  if (player.hp > 0 && player.hp < player.maxHp && elapsed - player.lastDamage > 4) {
    player.hp = Math.min(player.maxHp, player.hp + 9 * dt);
  }

  let padFwd = 0, padStrafe = 0;
  if (pad.active && !emoteMenuOpen) {
    const left = padStick(pad.axes[0], pad.axes[1]);
    const right = padStick(pad.axes[2], pad.axes[3], 0.16);
    padStrafe = left[0];
    padFwd = -left[1];
    if (right[0] || right[1]) {
      cam.yaw -= right[0] * PAD_LOOK_YAW * dt;
      if (view.first) {
        view.fpPitch = THREE.MathUtils.clamp(view.fpPitch - right[1] * PAD_LOOK_PITCH * dt, FP_MIN_PITCH, FP_MAX_PITCH);
      } else {
        cam.pitch = THREE.MathUtils.clamp(cam.pitch + right[1] * PAD_LOOK_PITCH * dt, CAM_MIN_PITCH, CAM_MAX_PITCH);
      }
      lookDelta.x += right[0] * 900 * dt;
      lookDelta.y += right[1] * 900 * dt;
    }
  }

  tmpF.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  tmpR.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const portraitBlocked = isPortraitPhone();
  if (portraitBlocked) { touchJoy.nx = 0; touchJoy.ny = 0; }
  const kb = settings.keybinds;
  const inputLocked = emoteMenuOpen || portraitBlocked || player.downT > 0 || settingsOpen || uiEditMode;
  const fwd = inputLocked ? 0 : ((keys[kb.forward] || keys.ArrowUp) ? 1 : 0) - ((keys[kb.back] || keys.ArrowDown) ? 1 : 0) + (touchJoy.active ? touchJoy.ny : 0) + padFwd;
  const strafe = inputLocked ? 0 : ((keys[kb.right] || keys.ArrowRight) ? 1 : 0) - ((keys[kb.left] || keys.ArrowLeft) ? 1 : 0) + (touchJoy.active ? touchJoy.nx : 0) + padStrafe;
  tmpWish.set(0, 0, 0).addScaledVector(tmpF, fwd).addScaledVector(tmpR, strafe);
  const wishMag = tmpWish.length();
  const moving = !inputLocked && wishMag > 0.12;
  if (moving) tmpWish.multiplyScalar(1 / Math.max(1, wishMag));
  const padSprint = pad.active && pad.sprintLatch;
  const firingHeld = !inputLocked && (mouseFire || !!keys[kb.fire] || touchFire || (pad.active && !!pad.down[7]));
  const sprintKeyDown = !!keys[kb.sprint] || (kb.sprint === 'ShiftLeft' && !!keys.ShiftRight) || (kb.sprint === 'ShiftRight' && !!keys.ShiftLeft);
  const wantSprint = !inputLocked && (sprintKeyDown || sprintTouch || padSprint);
  const sprinting = moving && wantSprint && weapon.ads < 0.5 && !(weapon.drawn && firingHeld);

  if (emote && moving) {
    emote = null;
    updateEmoteButtons();
  }
  if (medkitT > 0 && moving) {
    stopMedkit();
    showToast('Medkit cancelled.', 1000);
  }

  updatePlayer(dt, moving, sprinting, firingHeld);
  if (moving && sprinting && player.grounded) {
    stepDustT -= dt;
    if (stepDustT <= 0) {
      stepDustT = 0.24;
      spawnPuff(tmpV1.set(player.pos.x, player.pos.y + 0.1, player.pos.z), 0.34, 0.4, 0.2);
    }
  } else {
    stepDustT = 0.06;
  }
  updateAnimation(dt, moving, sprinting);
  if (mixer) mixer.update(dt);
  updateThirdPersonGun(dt);
  updateCamera(dt, sprinting);
  camera.updateMatrixWorld(true);
  if (playerRoot) playerRoot.updateMatrixWorld(true);
  updateGameModes(dt);
  if (vanguard) vanguard.update(dt, {
    started, mode: gameMode, mapId: currentMapId, elapsed, firing: !!(mouseFire || touchFire),
    player: { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: cam.yaw, vx: player.vel.x, vz: player.vel.z, hp: player.hp, downT: player.downT },
    enemies,
  });
  updateVanguardZoneVisuals();
  updateEnemies(dt);
  updateWeapons(dt);
  updateEffects(dt);
  updateMedkit(dt);
  updateSupply(dt);
  updateDust(dt);
  updateSun();
  skyMesh.position.copy(camera.position);
  updateHud(dt, moving, sprinting);
  lookDelta.x = 0;
  lookDelta.y = 0;
  renderScene(dt);
}

let lastTime = performance.now();
let perfAcc = 0;
let perfFrames = 0;
let perfStage = 0;

function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = Math.max(0.0001, (now - lastTime) / 1000);
  const dt = Math.min(0.05, rawDt);
  lastTime = now;
  renderFrame(dt);
  if (started && !NOADAPT && composer) {
    perfAcc += rawDt;
    perfFrames += 1;
    if (perfAcc >= 2.5) {
      const fps = perfFrames / perfAcc;
      perfAcc = 0;
      perfFrames = 0;
      if (fps < 26) {
        if (perfStage === 0 && gtaoPass) {
          perfStage = 1;
          gtaoPass.enabled = false;
        } else if (perfStage <= 1) {
          perfStage = 2;
          pixelCap = Math.min(pixelCap, 1.0);
          onResize();
        } else if (perfStage === 2 && bloomPass) {
          perfStage = 3;
          bloomPass.enabled = false;
        } else if (perfStage === 3) {
          perfStage = 4;
          composer = null;
        }
      }
    }
  }
}

function updateRonRes() {
  const el = document.getElementById('ronRes');
  if (el) el.textContent = `${window.innerWidth} × ${window.innerHeight}`;
}
updateRonRes();

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  updateRonRes();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
  renderer.setSize(w, h, false);
  if (composer) {
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }
  if (gradePass) {
    const pr = renderer.getPixelRatio();
    gradePass.uniforms.uTexel.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
  }
  updateOrientationGate();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(updateOrientationGate, 120));
if (screen.orientation && screen.orientation.addEventListener) {
  screen.orientation.addEventListener('change', updateOrientationGate);
}

/* Debug / test bridge */
/* ------------------------------------------------------------------ */
/* Operation Vanguard: bridge, Vanguard modes, zones, respawns         */
/* ------------------------------------------------------------------ */
let vgModeRoot = null;
const vgZoneVisuals = [];

function vanguardSnapPoint(x, z, r = 0.85) {
  for (let rad = 0; rad <= 18; rad += 1.5) {
    const steps = rad === 0 ? 1 : 20;
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const nx = x + Math.cos(a) * rad;
      const nz = z + Math.sin(a) * rad;
      if (isFreeAt(nx, nz, r, groundHeight(nx, nz))) return { x: nx, z: nz, y: groundHeight(nx, nz) };
    }
  }
  return { x, z, y: groundHeight(x, z) };
}

function buildVanguardZoneLayout() {
  const c = getMapClamp() || { minX: -16, maxX: 16, minZ: -16, maxZ: 16 };
  const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
  const wx = c.maxX - c.minX, wz = c.maxZ - c.minZ;
  const pts = [[cx - wx * 0.24, cz + wz * 0.2], [cx, cz], [cx + wx * 0.24, cz - wz * 0.2]];
  return pts.map(([x, z], i) => {
    const s = vanguardSnapPoint(x, z, 0.9);
    return { id: ['A', 'B', 'C'][i], x: s.x, y: s.y, z: s.z, r: 5.2 };
  });
}

function clearVanguardZones() {
  if (vgModeRoot) {
    vgModeRoot.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    if (vgModeRoot.parent) vgModeRoot.parent.remove(vgModeRoot);
  }
  vgModeRoot = null;
  vgZoneVisuals.length = 0;
}

function buildVanguardZones(zones) {
  clearVanguardZones();
  vgModeRoot = new THREE.Group();
  vgModeRoot.name = 'VanguardObjectives';
  for (const z of zones) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xd6dbe2, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(z.r - 0.24, z.r, 56), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(z.x, z.y + 0.09, z.z);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xd6dbe2, transparent: true, opacity: 0.075, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(z.r * 0.9, z.r * 0.9, 7, 32, 1, true), beamMat);
    beam.position.set(z.x, z.y + 3.5, z.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 3.4, 8), new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.6, roughness: 0.45 }));
    pole.position.set(z.x, z.y + 1.7, z.z);
    const flagMat = new THREE.MeshBasicMaterial({ color: 0xd6dbe2, side: THREE.DoubleSide, toneMapped: false });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.68), flagMat);
    flag.position.set(z.x + 0.62, z.y + 3.05, z.z);
    vgModeRoot.add(ring, beam, pole, flag);
    vgZoneVisuals.push({ id: z.id, ring, ringMat, beam, beamMat, flag, flagMat });
  }
  scene.add(vgModeRoot);
}

function updateVanguardZoneVisuals() {
  if (!vgModeRoot || !vanguard) return;
  const states = vanguard.getZones();
  for (const v of vgZoneVisuals) {
    const s = states.find((x) => x.id === v.id);
    if (!s) continue;
    const color = !s.active ? 0x8a919a : s.contested ? 0xffc24a : s.owner === 'blue' ? 0x4d9fff : s.owner === 'red' ? 0xff4438 : 0xd6dbe2;
    v.ringMat.color.setHex(color);
    v.beamMat.color.setHex(color);
    v.flagMat.color.setHex(color);
    v.ringMat.opacity = s.active ? 0.86 : 0.18;
    v.beamMat.opacity = s.active ? 0.075 + Math.abs(s.progress) * 0.05 : 0.012;
    v.flag.scale.x = s.active ? 1 : 0.01;
    v.beam.visible = s.active;
  }
}

function setupVanguardMatch() {
  if (!isVanguardMode()) return;
  clearVanguardZones();
  let spawns = currentMapSpawns.slice();
  if (spawns.length < 4) {
    currentMapSpawns = buildZombieSpawns([]);
    spawns = currentMapSpawns.slice();
  }
  const layout = buildVanguardZoneLayout();
  vanguard.beginMatch({ mode: gameMode, mapId: currentMapId, zones: layout });
  const count = gameMode === 'ffa' ? 7 : 6;
  const picks = [];
  for (let i = 0; i < count; i += 1) {
    if (spawns.length) picks.push(spawns[i % spawns.length]);
    else picks.push({ x: layout[i % layout.length].x, z: layout[i % layout.length].z, patrol: [[layout[i % layout.length].x, layout[i % layout.length].z]] });
  }
  setupEnemies(picks);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    const z = layout[i % layout.length];
    e.respawn = 4; e.hp = 100; e.maxHp = 100; e.sight = 34; e.accMul = 0.62; e.dmgMul = 0.72;
    e.reactMul = 1.45; e.fireMul = 1.5; e.spdMul = 1.05; e.beh = 'patrol'; e.botSound = i % 2 ? 'ak' : 'm4';
    e.burstRange = i % 3 === 0 ? [1, 2] : [2, 3];
    e.patrol = [{ x: z.x, z: z.z }, { x: e.spawnX, z: e.spawnZ }];
  }
  buildVanguardZones(layout);
}

function setupCrossplayLayer() {
  if (!vanguard) return;
  clearVanguardZones();
  vanguard.beginMatch({ mode: 'crossplay', metaMode: gameMode, mapId: currentMapId, zones: [] });
}

function tickVanguardRespawn(dt) {
  if (!started || player.downT <= 0) return;
  player.downT = Math.max(0, player.downT - dt);
  if (player.downT <= 0) respawnVanguardPlayer();
}

function respawnVanguardPlayer() {
  const ins = vanguard.getRespawnPoint();
  player.hp = player.maxHp; player.downT = 0; player.lastDamage = -10;
  document.body.classList.remove('down');
  resetPlayer();
  if (ins) {
    player.pos.set(ins.x, ins.y, ins.z);
    clampPlayerToMap();
    player.pos.y = supportHeight(player.pos.x, player.pos.z, 10);
    player.vel.set(0, 0, 0); player.vy = 0;
    cam.yaw = ins.yaw; player.yaw = ins.yaw + Math.PI;
    cam.target.set(player.pos.x, player.pos.y + 1.42, player.pos.z); cam.arm = cam.dist;
    if (playerRoot) { playerRoot.position.copy(player.pos); playerRoot.rotation.y = player.yaw; }
  }
  vanguard.onPlayerRespawn();
  spawnRespawnFx(player.pos.x, player.pos.z, 0x7fb6ff);
  showToast('RESPAWNED · keep pushing', 1200);
}

function finishVanguardMatch(result) {
  if (ggWinOpen) return;
  ggWinOpen = true;
  lastResultWasLoss = !result.won;
  mouseFire = false; mouseAds = false; touchFire = false; adsTouch = false; drag = null; dragRight = null;
  releaseTouchControls();
  for (const k of Object.keys(keys)) keys[k] = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  const mi = mapInfo(currentMapId);
  const tag = result.mode === 'ffa' ? 'FREE-FOR-ALL' : result.mode === 'domination' ? 'DOMINATION' : 'HARDPOINT';
  if (winKickerEl) winKickerEl.textContent = `OPERATION VANGUARD · ${tag} · ${mi.name.toUpperCase()}`;
  if (winTitleEl) winTitleEl.textContent = result.won ? 'VICTORY' : 'DEFEAT';
  if (winSubEl) winSubEl.textContent = result.mode === 'ffa'
    ? (result.won ? `Mission complete. You reached ${result.playerScore} kills before the bots. First to 30 kills wins.` : `The bots reached 30 kills first. Change your gunsmith loadout and try again.`)
    : (result.won ? `Mission complete. Final score: Allied ${result.playerScore} — Enemy ${result.enemyScore}. First team to 200 points wins.` : `The enemy reached 200 points first. Final score: Allied ${result.playerScore} — Enemy ${result.enemyScore}. Change your loadout and try again.`);
  if (winStatL1El) winStatL1El.textContent = 'YOUR SCORE';
  if (winStatL2El) winStatL2El.textContent = 'KILLS';
  if (ggWinScoreEl) ggWinScoreEl.textContent = String(result.playerScore);
  if (ggWinKillsEl) ggWinKillsEl.textContent = String(result.kills);
  const rank = vanguard.profile ? { xp: vanguard.profile.xp } : { xp: 0 };
  if (winRecordsEl) winRecordsEl.innerHTML = `MATCH XP <b>+${result.xp}</b> · TOTAL <b>${rank.xp.toLocaleString()} XP</b> · BEST STREAK <b>${result.bestStreak}</b><br>STATS SAVED FOR <b>NYAN_CAT</b> IN THIS BROWSER`;
  if (ggWinAgainBtn) ggWinAgainBtn.textContent = 'TRY AGAIN';
  if (ggWinMenuBtn) ggWinMenuBtn.textContent = 'CHANGE MAP / MODE';
  if (ggWinEl) { ggWinEl.classList.remove('hidden'); ggWinEl.classList.toggle('lose', !result.won); ggWinEl.setAttribute('aria-hidden', 'false'); }
  document.body.classList.add('gg-won');
  if (result.won) playFanfare();
  updateGunGameHud();
}

const vanguard = createVanguardLayer({
  audioSettings: () => ({ muted: isMuted(), volume: getVolume() / 100 }),
  showMenu: (name) => showMenuScreen(name),
  toast: (msg, ms = 1600) => showToast(msg, ms),
  getWeapons: () => WEAPON_DEFS,
  getPistols: () => WEAPON_DEFS.slice(7).concat(ALL_WEAPON_DEFS.filter((d) => d.cat === 'pistol')),
  applyLoadout: () => { vanguard.applyWeapons(WEAPON_DEFS); },
  getOnSummary: () => ({ highscores: loadHighscores(), mikuUnlocked: !!mikuUnlocked }),
  endMatch: (result) => finishVanguardMatch(result),
  tickRespawn: (dt) => tickVanguardRespawn(dt),
  hitEnemy: (e, dmg, head, source) => {
    if (!e || e.dead) return;
    const p = new THREE.Vector3(e.x, e.y + (head ? 1.6 : 1.15), e.z);
    applyEnemyHit(e, dmg, !!head, p, false, source || 'gun');
    if (!e.dead) spawnImpact(p, new THREE.Vector3(0, 1, 0), 'enemy');
  },
  damagePlayer: (dmg, kind) => applyPlayerDamage(dmg, kind),
  spawnFx: (x, y, z, kind) => {
    if (kind === 'explosion') { spawnExplosionFx(x, y, z, 7); playExplosion(0.9); }
    else spawnRespawnFx(x, z, 0xffc24a);
  },
  fxTracer: (ex, ez, kind, pl) => {
    const start = new THREE.Vector3(pl.x + (kind === 'chopper' ? -9 : 1.2), pl.y + (kind === 'chopper' ? 22 : 1.3), pl.z + (kind === 'chopper' ? -8 : -0.4));
    spawnTracer(start, new THREE.Vector3(ex, groundHeight(ex, ez) + 1.15, ez));
  },
  zonePulse: (x, y, z, owner) => spawnRespawnFx(x, z, owner === 'blue' ? 0x6db6ff : 0xff5a52),
  hardpointMoved: () => {},
  scavengerRefill: () => {
    const a = ammo[weapon.index], d = weapon.def;
    if (a && d.type === 'gun') a.reserve = Math.min((d.reserve || 0) * 2, (a.reserve || 0) + (d.magSize || 0));
    medkitUses = Math.min(MEDKIT_MAX, medkitUses + 1);
    updateMedkitButton();
  },
  quickFix: () => { player.lastDamage = -10; player.hp = Math.min(player.maxHp, player.hp + 15); },
  refillAll: () => {
    for (let i = 0; i < ALL_WEAPON_DEFS.length; i += 1) {
      const d = ALL_WEAPON_DEFS[i];
      if (d.type === 'gun' && ammo[i]) { ammo[i].mag = d.magSize || ammo[i].mag; ammo[i].reserve = d.reserve || ammo[i].reserve; }
    }
    weapon.reloading = 0;
    medkitUses = Math.min(MEDKIT_MAX, medkitUses + 1);
    updateMedkitButton();
    updateWeaponModels();
  },
  getInsertionPoint: () => ({ x: player.pos.x, y: supportHeight(player.pos.x, player.pos.z, player.pos.y), z: player.pos.z, yaw: cam.yaw }),
  applyRecoilRecovery: (dp, dy) => {
    if (view.first) view.fpPitch = THREE.MathUtils.clamp(view.fpPitch + dp, FP_MIN_PITCH, FP_MAX_PITCH);
    else cam.pitch = THREE.MathUtils.clamp(cam.pitch - dp, CAM_MIN_PITCH, CAM_MAX_PITCH);
    cam.yaw += dy;
  },
});
vanguard.init();
vanguard.applyWeapons(WEAPON_DEFS);
function refreshVanguardHub() { vanguard.refreshHub(); }

window.__nightfall = {
  ready: false,
  started: false,
  character: 'man',
  clips: [],
  getState() {
    const def = weapon.def;
    const a = ammo[weapon.index];
    return {
      pos: player.pos.toArray().map((v) => +v.toFixed(3)),
      vel: [player.vel.x, player.vel.z].map((v) => +v.toFixed(3)),
      camYaw: +cam.yaw.toFixed(3),
      camPitch: +cam.pitch.toFixed(3),
      camDist: +cam.dist.toFixed(2),
      camArm: +cam.arm.toFixed(2),
      grounded: player.grounded,
      clip: currentClipName,
      emote: emote ? emote.name : null,
      emoteMenu: emoteMenuOpen,
      view: view.first ? 'first' : 'third',
      fpPitch: +view.fpPitch.toFixed(3),
      weapon: {
        index: weapon.index,
        id: def.id,
        name: def.name,
        drawn: weapon.drawn,
        mag: a.mag,
        reserve: a.reserve,
        reloading: +weapon.reloading.toFixed(2),
        drawT: +weapon.drawT.toFixed(2),
        ads: +weapon.ads.toFixed(2),
        cooldown: +weapon.cooldown.toFixed(2),
        inspect: +weapon.inspectT.toFixed(2),
      },
      hits,
      score,
      medkits: medkitUses,
      medkitUsed,
      supply: supply.active ? { phase: supply.phase, x: +supply.x.toFixed(2), z: +supply.z.toFixed(2), y: +supply.y.toFixed(2), opened: supply.opened } : null,
      map: currentMapId,
      inputMode: inputMode.current,
      hp: +player.hp.toFixed(1),
      down: player.downT > 0,
      enemies: enemies.map((e) => ({ x: +e.x.toFixed(2), z: +e.z.toFixed(2), hp: Math.round(e.hp), dead: e.dead, alerted: e.alerted })),
      range: { score: rangeScore, hits: rangeHits, shots: rangeShots },
      targets: targets.map((t) => ({ x: +t.x.toFixed(2), z: +t.z.toFixed(2), hp: t.hp, down: t.down, range: !!t.range })),
      gamepad: {
        connected: pad.active,
        name: pad.name,
        sprintLatch: pad.sprintLatch,
        pressed: pad.down.map((v, i) => (v ? i : -1)).filter((i) => i >= 0),
        axes: pad.axes.map((v) => +v.toFixed(2)),
      },
      fps: fpsEl.textContent,
    };
  },
  spawnZombie(kind = 'runner', x = null, z = null) {
    if (!isZombieMode()) return -1;
    const def = (Number.isFinite(x) && Number.isFinite(z)) ? { x, z, patrol: [[x, z]] } : pickZombieSpawn(enemies);
    zombieSerial += 1;
    const e = createEnemy(def, 500 + zombieSerial, false, true, null, ZOMBIE_KINDS[kind] ? kind : undefined);
    applyZombieStats(e, waveHp || 70, waveDmg || 7, waveSpeed || 1.15, e.zType);
    e.yaw = Math.atan2(player.pos.x - e.x, player.pos.z - e.z);
    e.root.position.set(e.x, 0, e.z);
    e.spawnK = 0;
    e.waveMob = false;
    return enemies.indexOf(e);
  },
  setOrbit(rad) { dbgOrbit = Number(rad) || 0; return dbgOrbit; },
  teleport(x, z, yaw = cam.yaw) {
    player.pos.set(x, 0, z);
    clampPlayerToMap();
    player.pos.y = supportHeight(player.pos.x, player.pos.z, 10);
    player.vel.set(0, 0, 0);
    player.vy = 0;
    player.grounded = true;
    cam.yaw = yaw;
    player.yaw = yaw + Math.PI;
    cam.arm = cam.dist;
    cam.target.set(player.pos.x, player.pos.y + 1.42, player.pos.z);
    if (playerRoot) {
      playerRoot.position.copy(player.pos);
      playerRoot.rotation.y = player.yaw;
    }
  },
  setLook(yaw, pitch, dist) {
    if (typeof yaw === 'number') cam.yaw = yaw;
    if (typeof pitch === 'number') {
      cam.pitch = THREE.MathUtils.clamp(pitch, CAM_MIN_PITCH, CAM_MAX_PITCH);
      if (view.first) view.fpPitch = THREE.MathUtils.clamp(-pitch, FP_MIN_PITCH, FP_MAX_PITCH);
    }
    if (typeof dist === 'number') cam.dist = THREE.MathUtils.clamp(dist, CAM_MIN_DIST, CAM_MAX_DIST);
  },
  isFree,
  isFreeAt,
  topAt,
  supportHeight,
  groundHeight,
  isPortraitBlocked: isPortraitPhone,
  jump() { queueJump(); },
  selectMap(id) { selectedMapId = isMapId(id) ? id : 'compound'; updateMapUi(); },
  loadMap(id) { loadMap(isMapId(id) ? id : 'compound'); },
  getMap() { return currentMapId; },
  mapIds: MAP_IDS,
  getMapClamp,
  getBorder() { return { band: BORDER_BAND, height: BORDER_WALL_HEIGHT, inputMode: inputMode.current, clamp: getMapClamp() }; },
  getInputMode() { return inputMode.current; },
  getMapInfo() { return MAP_IDS.map((id) => ({ id, ...MAP_INFO[id] })); },
  openMapMenu,
  enemies,
  damagePlayer(n) { applyPlayerDamage(n); },
  getRange() { return { score: rangeScore, hits: rangeHits, shots: rangeShots, booth: rangeBooth }; },
  resetRange() { rangeScore = 0; rangeHits = 0; rangeShots = 0; drawRangeBoard(); },
  respawnEnemies() { for (const e of enemies) if (e.dead) respawnEnemy(e); },
  raycastGrid,
  openEmoteMenu,
  closeEmoteMenu,
  chooseEmote(i) { chooseEmote(emoteItems[i]); },
  emoteNames: emoteItems.map((b) => b.dataset.emote),
  emoteItems,
  selectWeapon,
  toggleHolster,
  setFirstPerson,
  startReload,
  inspect() { return startInspect(); },
  getInspectState() {
    const p = weapon.inspectT > 0 ? THREE.MathUtils.clamp(1 - weapon.inspectT / INSPECT_TIME, 0, 1) : 0;
    return { active: weapon.inspectT > 0, t: +weapon.inspectT.toFixed(3), dur: INSPECT_TIME, p: +p.toFixed(3), k: +dbgInspectK.toFixed(3), view: view.first ? 'first' : 'third', drawn: weapon.drawn, index: weapon.index, id: weapon.def.id, btnActive: !!(btnInspect && btnInspect.classList.contains('active')) };
  },
  getLastShot() { return dbgLastShot ? JSON.parse(JSON.stringify(dbgLastShot)) : null; },
  fire() {
    weapon.cooldown = 0;
    tryFire();
  },
  setAmmo(mag, reserve) {
    const a = ammo[weapon.index];
    if (typeof mag === 'number') a.mag = mag;
    if (typeof reserve === 'number') a.reserve = reserve;
  },
  targets,
  settings,
  openSettings,
  closeSettings,
  applySettings,
  startUiEdit,
  stopUiEdit,
  resetLayout,
  resetKeybinds,
  getSettings() { return JSON.parse(JSON.stringify(settings)); },
  getSandbox() { return { ...sandbox }; },
  setSandbox(patch) {
    sandbox = normalizeSandbox({ ...sandbox, ...(patch || {}) });
    saveSandboxConfig();
    updateSandboxPanel();
    if (currentMapId === 'sandbox') loadMap('sandbox');
    updateMapUi();
  },
  getSandboxState() {
    return {
      map: currentMapId, config: { ...sandbox }, total: sandboxTotal, kills: sandboxKills, deaths: sandboxDeaths,
      dummies: targets.filter((t) => t.dummy).length, dummiesDown: targets.filter((t) => t.dummy && t.down).length,
      playerHp: player.hp, playerMaxHp: player.maxHp, downT: player.downT, down: document.body.classList.contains('down'),
      ambient: ambientMode, fogDensity: scene.fog ? scene.fog.density : 0, sky: currentSkyPreset,
      weaponIndex: weapon.index, weaponCount: WEAPON_DEFS.length, ammoMag: ammo[weapon.index] ? ammo[weapon.index].mag : 0,
      enemies: enemies.map((e) => ({
        hp: Math.round(e.hp), maxHp: e.maxHp, beh: e.beh, gun: e.botSound, acc: +((e.accMul || 1).toFixed(2)), dmg: +((e.dmgMul || 1).toFixed(2)),
        speed: e.spdMul || 1, sight: e.sight || 28, dead: e.dead, alerted: e.alerted, respawn: e.dead ? Math.round(e.respawn) : 0,
        x: +e.x.toFixed(2), z: +e.z.toFixed(2),
      })),
    };
  },
  setPlayerHp(n) {
    player.hp = THREE.MathUtils.clamp(n, 0, player.maxHp);
  },
  getSpreadDeg,
  getSpreadInfo() {
    return {
      id: weapon.def.id, name: weapon.def.name, mode: weapon.def.mode, cat: weapon.def.cat || null,
      ads: +weapon.ads.toFixed(3), scoped: document.body.classList.contains('scoped'), spreadDeg: +getSpreadDeg().toFixed(3),
    };
  },
  setAds(v) {
    if (v === null || typeof v === 'undefined') { dbgAdsHold = null; return 0; }
    dbgAdsHold = THREE.MathUtils.clamp(Number(v) || 0, 0, 1);
    weapon.ads = dbgAdsHold;
    return dbgAdsHold;
  },
  getHighscore(mapId, mode) { return getHighscore(mapId, mode); },
  getAllHighscores() { return JSON.parse(JSON.stringify(loadHighscores())); },
  clearHighscores() { highscoreData = {}; saveHighscores(); updateMapUi(); return true; },
  recordHighscore(mapId, mode, round, pts) { const r = recordHighscore(mapId, mode, round, pts); updateMapUi(); return r; },
  getGameOverState() {
    return {
      open: !!(ggWinEl && !ggWinEl.classList.contains('hidden')), isLoss: lastResultWasLoss,
      title: winTitleEl ? winTitleEl.textContent : '', sub: winSubEl ? winSubEl.textContent : '', kicker: winKickerEl ? winKickerEl.textContent : '',
      records: winRecordsEl ? winRecordsEl.textContent : '', stat1Label: winStatL1El ? winStatL1El.textContent : '', stat1: ggWinScoreEl ? ggWinScoreEl.textContent : '',
      stat2Label: winStatL2El ? winStatL2El.textContent : '', stat2: ggWinKillsEl ? ggWinKillsEl.textContent : '',
      again: ggWinAgainBtn ? ggWinAgainBtn.textContent : '', menu: ggWinMenuBtn ? ggWinMenuBtn.textContent : '',
      hp: Math.round(player.hp), downT: player.downT, started, mode: gameMode, map: currentMapId,
    };
  },
  triggerGameOver() { applyPlayerDamage(99999); return this.getGameOverState(); },
  restartAfterGameOver,
  startBattlefield() { startBattlefieldFromMenu(); return true; },
  getExplosionState,
  getMenuState() {
    return {
      screen: menuScreen, spStep, mode: gameMode, selectedMap: selectedMapId, currentMap: currentMapId, title: gameTitle ? gameTitle.textContent : '',
      overlayOnSp: overlay.classList.contains('on-sp'), overlayOnMp: overlay.classList.contains('on-mp'),
      stepMaps: overlay.classList.contains('sp-step-maps'), stepModes: overlay.classList.contains('sp-step-modes'),
      mapCards: mapCards.map((c) => ({ id: c.dataset.map, active: c.classList.contains('active'), hidden: !!c.hidden, visible: !!(c.offsetWidth || c.offsetHeight) })),
      modeCards: modeCards.map((c) => ({ mode: c.dataset.mode, active: c.classList.contains('active'), hidden: c.classList.contains('hidden'), visible: !!(c.offsetWidth || c.offsetHeight) })),
      modeNote: modeNote ? modeNote.textContent : '', modeTitle: modeTitleEl ? modeTitleEl.textContent : '',
      recordLine: spRecordLine ? spRecordLine.textContent : '', spModeMap: spModeMapName ? spModeMapName.textContent : '',
      enterVisible: !!(enterBtn && enterBtn.offsetParent !== null), enterLabel: enterLabel ? enterLabel.textContent : '',
      mapBarVisible: !!(spModeBar && spModeBar.offsetParent !== null),
    };
  },
  setMode(m) {
    if (!GAME_MODES[m]) return false;
    gameMode = m;
    saveGameMode();
    let target = currentMapId;
    if (m === 'battlefield') target = 'battlefield';
    else if (m === 'gungame') target = 'gungame';
    else if (target === 'battlefield' || target === 'gungame') target = isZombieMode() ? 'sandbox' : 'compound';
    if (isZombieMode() && target === 'compound') target = 'sandbox';
    selectedMapId = target;
    loadMap(target);
    updateMapUi();
    return true;
  },
  getBattlefieldState() { return bfState(); },
  getWeaponDefs() { return ALL_WEAPON_DEFS.map((d) => ({ id: d.id, name: d.name, type: d.type, sound: d.sound, mikuSound: d.type === 'gun' ? mikuGunSound(d) : null, scope: d.scope || null, scopeModel: d.scopeModel || null, sightY: d.sightY })); },
  getHandLook() { return getHandLook(); },
  bfAddScore(team, n = 1) { bfAddScore(team, n, 'DEBUG'); return bfState(); },
  bfPickup(i) { return bfTakePickup(i); },
  bfTeleportPickup(i) {
    const p = bf.pickups[i];
    if (!p) return false;
    player.pos.set(p.x, groundHeight(p.x, p.z + 1.8), p.z + 1.8);
    return true;
  },
  bfTeleportFlag(id) {
    const f = bf.flags.find((x) => x.id === id);
    if (!f) return false;
    player.pos.set(f.x, groundHeight(f.x, f.z + 2.5), f.z + 2.5);
    return true;
  },
  getMode() { return gameMode; },
  getMatchState() {
    return {
      mode: gameMode, map: currentMapId, started, score, wave, waveActive, waveBreak: +waveBreak.toFixed(2), waveTotal, waveSpawned, waveKilled,
      enemyCount: enemies.length, bots: enemies.filter((e) => !e.zombie).length, zombies: enemies.filter((e) => e.zombie).length,
      aliveBots: enemies.filter((e) => !e.zombie && !e.dead).length, aliveZombies: enemies.filter((e) => e.zombie && !e.dead).length,
      spawns: currentMapSpawns.map((s) => ({ x: +s.x.toFixed(2), z: +s.z.toFixed(2) })),
      effectRoots: { tracers: tracers.filter((t) => t.t > 0).length, decals: decals.filter((d) => d.visible).length, sparks: sparks.filter((s) => s.life > 0).length, shells: shells.filter((s) => s.life > 0).length, puffs: puffs.filter((p) => p.life > 0).length, blasts: blasts.filter((b) => b.life > 0).length },
      supplyActive: !!(supply && supply.active), bfActive: bf.active, bfPickups: bf.pickups.length, bfFlags: bf.flags.length,
      bfObjectsInScene: !!(bf.root && bf.root.parent), ggIdx: gg.idx, ggKills: gg.kills, ggWon: gg.won,
      endlessT: +endlessT.toFixed(2), zombieKills, weaponIndex: weapon.index, weaponName: weapon.def.name, drawn: weapon.drawn, ammoMag: ammo[weapon.index]?.mag, ammoReserve: ammo[weapon.index]?.reserve,
      hits, scorePopT: +scorePopT.toFixed(2), medkitT: +medkitT.toFixed(2), downT: +player.downT.toFixed(2), hp: Math.round(player.hp),
      enemyGroups: scene.children.filter((o) => o.name === 'Enemies').length,
    };
  },
  getModeState() {
    return {
      mode: gameMode, zombie: isZombieMode(), map: currentMapId,
      wave, waveActive, waveBreak: +waveBreak.toFixed(2), waveTotal, waveSpawned, waveKilled,
      waveHp, waveDmg, waveSpeed, waveMaxAlive,
      nextWave: isZombieMode() && gameMode !== 'endless' ? waveParams(waveActive ? wave : wave + 1) : null,
      endlessT: +endlessT.toFixed(1), endlessCap: Math.min(16, 4 + Math.max(0, Math.floor(endlessT / 45))), kills: zombieKills,
      zombies: enemies.filter((e) => e.zombie).map((e) => ({
        model: e.modelName, type: e.zType, label: e.zLabel || '', hp: Math.round(e.hp), maxHp: e.maxHp, dead: e.dead,
        x: +e.x.toFixed(2), z: +e.z.toFixed(2), spawnK: +e.spawnK.toFixed(2), deathT: +e.deathT.toFixed(2), visible: e.root.visible,
        tiltX: +e.root.rotation.x.toFixed(2), tiltZ: +e.root.rotation.z.toFixed(2), y: +e.root.position.y.toFixed(2), rootScale: +e.root.scale.x.toFixed(2),
        dmg: e.zDmg, speed: +e.zSpeed.toFixed(2), scale: +(e.zScale || 1).toFixed(2), exploded: !!e.exploded,
        touch: e.zType === 'bomber' ? +(BOMBER_TOUCH_RADIUS * (e.zScale || 1)).toFixed(2) : 0,
      })),
      bots: enemies.filter((e) => !e.zombie).map((e) => ({ model: e.modelName, hp: Math.round(e.hp), dead: e.dead, respawn: +e.respawn.toFixed(2), spawnK: +e.spawnK.toFixed(2), deathT: +e.deathT.toFixed(2), tiltX: +e.root.rotation.x.toFixed(2), y: +e.root.position.y.toFixed(2), visible: e.root.visible })),
    };
  },
  damageEnemy(i, dmg = 999, head = false) {
    const e = enemies[i];
    if (!e) return false;
    applyEnemyHit(e, dmg, head, null);
    return true;
  },
  getThirdGunState() {
    const tm = thirdModels[weapon.index];
    const inHand = weapon.holdK > 0.15 || view.first;
    return {
      firstPerson: view.first, drawn: weapon.drawn, holdK: +weapon.holdK.toFixed(2), inHand: weapon.holdK > 0.5 || view.first,
      parent: tm && gunHolder && tm.parent === gunHolder ? 'hand' : tm && backHolder && tm.parent === backHolder ? 'back' : 'none',
      gunHolderVisible: !!(gunHolder && gunHolder.visible), backVisible: !!(backHolder && backHolder.visible),
      slungVisible: !!(slungRifle && slungRifle.visible), slungFound: !!slungRifle,
      ads: +weapon.ads.toFixed(2), aimK: +(weapon.tpAim || 0).toFixed(2), fov: +camera.fov.toFixed(1), camDist: +camera.position.distanceTo(cam.target).toFixed(2),
      scoped: document.body.classList.contains('scoped'), viewRootVisible: !!(viewRoot && viewRoot.visible),
    };
  },
  getMedkitState() {
    return {
      uses: medkitUses, max: MEDKIT_MAX, t: +medkitT.toFixed(2), cd: +medkitCd.toFixed(2), used: medkitUsed, phase: medkitPhase,
      fxVisible: !!(medkitFx && medkitFx.visible), clip: currentClipName, emote: emote ? emote.name : null,
      hp: Math.round(player.hp), maxHp: player.maxHp, label: btnMedkit ? btnMedkit.textContent.trim() : '',
      active: !!(btnMedkit && btnMedkit.classList.contains('active')), empty: !!(btnMedkit && btnMedkit.classList.contains('empty')),
      touch: touchMedkitBtn ? {
        label: (touchMedkitBtn.querySelector('.tk-label') || {}).textContent || '',
        count: (touchMedkitBtn.querySelector('.tk-count') || {}).textContent || '',
        active: touchMedkitBtn.classList.contains('active'), empty: touchMedkitBtn.classList.contains('empty'),
        aria: touchMedkitBtn.getAttribute('aria-label') || '',
      } : null,
      view: view.first ? 'first' : 'third',
      fpVisible: !!(medkitFpRoot && medkitFpRoot.visible), tpVisible: !!(medkitTpRoot && medkitTpRoot.visible),
      fpLid: medkitFpRoot ? +medkitFpRoot.userData.parts.lid.rotation.x.toFixed(2) : 0,
      tpLid: medkitTpRoot ? +medkitTpRoot.userData.parts.lid.rotation.x.toFixed(2) : 0,
      fpPill: medkitFpRoot ? medkitFpRoot.userData.parts.pill.position.toArray().map((v) => +v.toFixed(3)) : null,
      fpBottle: medkitFpRoot ? medkitFpRoot.userData.parts.bottle.position.toArray().map((v) => +v.toFixed(3)) : null,
      bottleTilt: medkitFpRoot ? +medkitFpRoot.userData.parts.bottle.rotation.x.toFixed(2) : 0,
      rigR: rig.activeR, rigL: rig.activeL, gunVisible: !!(gunHolder && gunHolder.visible),
    };
  },
  useMedkit,
  setMedkitT(t) { if (medkitT > 0) medkitT = Math.max(0.02, Math.min(MEDKIT_TIME, t)); return medkitT; },
  freezeYaw(y) { rig.freezeYaw = typeof y === 'number' ? y : null; },
  spawnSupplyDrop(x, z, height) { return spawnSupplyDrop({ x, z, height }); },
  getSupplyState() {
    const dist = Math.hypot(player.pos.x - supply.x, player.pos.z - supply.z);
    return {
      active: supply.active, phase: supply.phase, x: +supply.x.toFixed(2), z: +supply.z.toFixed(2), y: +supply.y.toFixed(2), groundY: +supply.groundY.toFixed(2),
      landed: supply.landed, opened: supply.opened, dist: +dist.toFixed(2), t: +supply.t.toFixed(2), openT: +supply.openT.toFixed(2),
      lid: supply.root ? +supply.root.userData.parts.lid.rotation.x.toFixed(2) : 0,
      chute: !!(supply.root && supply.root.userData.parts.chute.visible),
      beam: !!(supply.root && supply.root.userData.parts.beam.visible),
      marker: !!(supply.root && supply.root.userData.parts.marker.visible),
      loot: !!(supply.root && supply.root.userData.parts.loot.visible),
      reserves: WEAPON_DEFS.map((d, i) => (d.type === 'gun' ? { id: d.id, mag: ammo[i].mag, reserve: ammo[i].reserve } : null)).filter(Boolean),
    };
  },
  addScore(n = 0, label = '') { addScore(n, label); return score; },
  getScore() { return score; },
  resetScore,
  getGunGameState() {
    const cur = weapon.def;
    const nxt = GG_DEFS[gg.idx + 1] || null;
    return {
      mode: gameMode, active: gameMode === 'gungame', idx: gg.idx, step: gg.idx + 1, total: GG_DEFS.length, kills: gg.kills, won: gg.won, winOpen: ggWinOpen, score,
      current: {
        id: cur.id, name: cur.name, short: cur.short, model: cur.model || null, scope: cur.scope || null, scopeModel: cur.scopeModel || null,
        gunGameDef: typeof cur.ggIndex === 'number',
      },
      next: nxt ? { id: nxt.id, name: nxt.name, short: nxt.short, model: nxt.model, scope: nxt.scope || null } : null,
      hud: {
        stripVisible: !!(ggStripEl && !ggStripEl.classList.contains('hidden')),
        step: ggStepEl ? ggStepEl.textContent : '', cur: ggCurNameEl ? ggCurNameEl.textContent : '', next: ggNextNameEl ? ggNextNameEl.textContent : '',
        kills: ggKillsEl ? ggKillsEl.textContent : '', curIcon: ggCurIconEl ? ggCurIconEl.getAttribute('src') : '', nextIcon: ggNextIconEl ? ggNextIconEl.getAttribute('src') : '',
        bar: ggBarEl ? ggBarEl.style.width : '', winVisible: !!(ggWinEl && !ggWinEl.classList.contains('hidden')), winScore: ggWinScoreEl ? ggWinScoreEl.textContent : '',
      },
      weaponIndex: weapon.index, weaponId: cur.id, weaponName: cur.name, weaponMode: cur.mode, mag: ammo[weapon.index].mag, reserve: ammo[weapon.index].reserve,
    };
  },
  gunGameJump(i) { if (gameMode === 'gungame') { ggEquip(i); return gg.idx; } return -1; },
  getModelInfo() {
    const def = weapon.def;
    const stats = def.model ? getPackModelStats(def.model) : null;
    const scopeStats = def.scopeModel ? getPackModelStats(def.scopeModel) : null;
    const vm = viewModels[weapon.index], tm = thirdModels[weapon.index];
    const parts = [];
    if (vm) vm.traverse((o) => { if (o.isMesh) parts.push({ mat: o.userData.matKey || null, modelPart: !!o.userData.modelPart, scopePart: !!o.userData.scopePart, tris: Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3) }); });
    const mz = vm && vm.userData.muzzle ? vm.userData.muzzle.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)) : null;
    let bbox = null;
    if (vm) {
      vm.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(vm);
      bbox = { min: b.min.toArray().map((v) => +v.toFixed(3)), max: b.max.toArray().map((v) => +v.toFixed(3)) };
    }
    return {
      defId: def.id, model: def.model || null, scopeModel: def.scopeModel || null, scope: def.scope || null, scopeName: def.scopeName || null,
      sightY: def.sightY ?? null, adsPos: def.adsPos, stats, scopeStats, viewParts: parts.length, parts,
      thirdParts: tm ? tm.children.filter((c) => c.isMesh).length : 0, muzzle: mz, bbox, packFiles: PACK_FILE_NAMES.length,
      thirdParent: tm && gunHolder && tm.parent === gunHolder ? 'hand' : tm && backHolder && tm.parent === backHolder ? 'back' : 'none',
    };
  },
  getPackModelStats(name) { return getPackModelStats(name); },
  packFiles: PACK_FILE_NAMES,
  addMedkits,
  playClip(name) { playAction(name, { fade: 0.05 }); return currentClipName; },
  setCharacter(gender) { return setCharacter(gender, true); },
  characters: GAME_CHARS,
  getCharacter() { return charChoice; },
  getCharacterState() {
    const b = rig.bones;
    return {
      choice: charChoice, mikuUnlocked, model: charGltfs[charChoice] ? charGltfs[charChoice].variant : '', playerModel: playerModel ? playerModel.name : '',
      clips: Object.keys(actions), rigReady: rig.ready, gunLocal: !!gunLocalMatrix,
      bones: { rHand: b.rHand ? b.rHand.name : null, lHand: b.lHand ? b.lHand.name : null, rArm: b.rArm ? b.rArm.name : null, rFore: b.rFore ? b.rFore.name : null },
      enemyModels: enemies.map((e) => ({ model: e.modelName, zombie: e.zombie, clip: e.current })),
    };
  },
  getMikuState() {
    const card = $('#mikuCard');
    const form = $('#mikuCodeForm');
    const img = document.querySelector('img[data-char-shot="miku"]');
    const msg = $('#mikuCodeMsg');
    const desc = $('#mikuDesc');
    return {
      unlocked: mikuUnlocked, locked: !mikuUnlocked, cardLocked: !!(card && card.classList.contains('locked')),
      formVisible: !!(form && !form.classList.contains('hidden')), hasModel: !!charGltfs.miku,
      preview: !!(img && img.src && img.src.startsWith('data:')), msg: msg ? msg.textContent : '', desc: desc ? desc.textContent : '',
      cookie: readMikuCookie(), choice: charChoice,
    };
  },
  getMikuAkState() {
    const idx = WEAPON_DEFS.findIndex((d) => d.id === 'ak');
    const ak = WEAPON_DEFS[idx];
    return {
      char: charChoice, skinOn: charChoice === 'miku',
      view: viewModels[idx] ? getMikuGunSkinState(viewModels[idx]) : null,
      third: thirdModels[idx] ? getMikuGunSkinState(thirdModels[idx]) : null,
      shotSound: isMikuGun(ak) ? 'ak_miku' : 'ak',
      reloadSound: isMikuGun(ak) ? 'ak_miku' : 'default',
      audio: getGunSoundState(),
    };
  },
  getMikuGunState() {
    const guns = [];
    for (let i = 0; i < ALL_WEAPON_DEFS.length; i++) {
      const def = ALL_WEAPON_DEFS[i];
      if (!def || def.type !== 'gun') continue;
      guns.push({
        id: def.id, model: def.model || null, baseSound: def.sound,
        sound: isMikuGun(def) ? mikuGunSound(def) : def.sound,
        view: viewModels[i] ? getMikuGunSkinState(viewModels[i]) : null,
        third: thirdModels[i] ? getMikuGunSkinState(thirdModels[i]) : null,
      });
    }
    return {
      char: charChoice, skinOn: charChoice === 'miku', gunCount: guns.length,
      allViewSkinned: guns.every((g) => g.view && g.view.skinned),
      allThirdSkinned: guns.every((g) => g.third && g.third.skinned),
      allViewAccents: false,
      allThirdAccents: false,
      whiteAccentBoxes: guns.reduce((n, g) => n + (g.view ? g.view.accentCount : 0) + (g.third ? g.third.accentCount : 0), 0),
      materialNames: [...new Set(guns.flatMap((g) => (g.view ? g.view.parts.map((p) => p.mat) : [])))].sort(),
      guns, audio: getGunSoundState(),
    };
  },
  getMikuMapState() {
    const card = mapCards.find((c) => c.dataset.map === 'mikulandia');
    const r = card ? card.getBoundingClientRect() : null;
    const cs = card ? getComputedStyle(card) : null;
    return {
      unlocked: mikuUnlocked, equipped: isMikuEquipped(), choice: charChoice, cookie: readMikuCookie(), inMapIds: MAP_IDS.includes('mikulandia'), mapInfoName: MAP_INFO.mikulandia ? MAP_INFO.mikulandia.name : '',
      cardFound: !!card, cardHidden: !!(card && card.hidden), cardDisplay: cs ? cs.display : '',
      cardVisible: !!(card && !card.hidden && cs && cs.display !== 'none' && r && r.width > 0 && r.height > 0),
      canSelect: isMapId('mikulandia'), loadAllowed: isMapId('mikulandia'), selectedMapId, currentMapId, mode: gameMode,
    };
  },
  getMapStats() {
    let meshes = 0, triangles = 0, skyMeshes = 0;
    if (mapRoot) {
      mapRoot.updateMatrixWorld(true);
      mapRoot.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const g = o.geometry;
        const t = Math.round((g.index ? g.index.count : g.attributes.position.count) / 3);
        if (o.name && o.name.includes('_sky_')) { skyMeshes++; return; }
        meshes++; triangles += t;
      });
    }
    return { map: currentMapId, meshes, skyMeshes, triangles, lights: mapLights.length, collisionMeshes: collisionMeshes.length, gridCell: grid ? grid.cell : 0, gridNx: grid ? grid.nx : 0, clamp: getMapClamp(), weaponPack: hasWeaponPack(), weaponPackModels: getWeaponPackModelNames().length, battlefield: !!bf.active, flags: bf.flags ? bf.flags.length : 0 };
  },
  getSpawnInfo() {
    return {
      map: currentMapId, spawn: { x: spawn.x, y: spawn.y, z: spawn.z },
      spawns: currentMapSpawns.map((s) => ({ x: s.x, z: s.z, patrol: (s.patrol || []).map((p) => [p[0], p[1]]) })),
    };
  },
  getGunSoundState,
  getRigState() {
    if (playerRoot) playerRoot.updateMatrixWorld(true);
    const b = rig.bones;
    const wp = (bone) => { if (!bone) return null; bone.getWorldPosition(ik.tB); return ik.tB.toArray().map((v) => +v.toFixed(3)); };
    return {
      ready: rig.ready, activeR: rig.activeR, activeL: rig.activeL, errorR: +rig.errorR.toFixed(3), errorL: +rig.errorL.toFixed(3),
      targetR: rig.targetR.toArray().map((v) => +v.toFixed(3)), targetL: rig.targetL.toArray().map((v) => +v.toFixed(3)),
      handR: wp(b.rHand), handL: wp(b.lHand), shoulders: { r: wp(b.rArm), l: wp(b.lArm) },
      gun: gunHolder ? { pos: gunHolder.position.toArray().map((v) => +v.toFixed(3)), rot: [+gunHolder.rotation.x.toFixed(2), +gunHolder.rotation.y.toFixed(2), +gunHolder.rotation.z.toFixed(2)] } : null,
    };
  },
  getRenderInfo() {
    return {
      calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points, lines: renderer.info.render.lines,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs ? renderer.info.programs.length : 0,
      composer: !!composer, pixelRatio: +renderer.getPixelRatio().toFixed(2), fps: fpsEl.textContent,
    };
  },
  getInputState() {
    return {
      mouseFire, mouseAds, touchFire, adsTouch, started, paused: settingsOpen || uiEditMode,
      drawn: weapon.drawn, index: weapon.index, weapon: weapon.def.id, ads: +weapon.ads.toFixed(2),
      cooldown: +weapon.cooldown.toFixed(3), reloading: +weapon.reloading.toFixed(2), drawT: +weapon.drawT.toFixed(2),
      mag: ammo[weapon.index].mag, reserve: ammo[weapon.index].reserve, shotsFired: weapon.shotsFired,
      fov: +camera.fov.toFixed(1), scoped: document.body.classList.contains('scoped'), viewRootVisible: !!(viewRoot && viewRoot.visible),
      fpPitch: +view.fpPitch.toFixed(3), yaw: +cam.yaw.toFixed(3), holdK: +weapon.holdK.toFixed(2), kick: +weapon.kick.toFixed(2), wallK: +dbgWallK.toFixed(2),
      inspectT: +weapon.inspectT.toFixed(3), inspectK: +dbgInspectK.toFixed(3),
      dragRight: !!dragRight, locked: document.pointerLockElement === canvas,
    };
  },
  getTouchAimState() {
    return {
      active: touchFireAim.active, id: touchFireAim.id, x: +touchFireAim.x.toFixed(1), y: +touchFireAim.y.toFixed(1),
      touchFire, yaw: +player.yaw.toFixed(3), fpPitch: +view.fpPitch.toFixed(3), ads: +weapon.ads.toFixed(2), aimingClass: touchFireBtn.classList.contains('aiming'),
    };
  },
  mpState() {
    const r = mp.remote;
    return {
      mode: gameMode, role: mp.role, method: mp.method, code: mp.code, active: mp.active, linked: mp.linked, linkLost: mp.linkLost,
      myScore: mp.myScore, theirScore: mp.theirScore, won: mp.won, wonOpen: mp.wonOpen, rematchAsked: mp.rematchAsked, rematchGot: mp.rematchGot,
      rtt: mp.rtt, myChar: mp.myChar, theirChar: mp.theirChar, map: currentMapId,
      spawns: mp.spawns ? { host: mp.spawns.host, guest: mp.spawns.guest } : null,
      remote: r ? { hasState: r.hasState, x: +r.x.toFixed(2), y: +r.y.toFixed(2), z: +r.z.toFixed(2), yaw: +r.yaw.toFixed(2), hp: r.hp, dead: r.dead, visible: r.root.visible, clip: r.current, dist: +Math.hypot(r.x - player.pos.x, r.z - player.pos.z).toFixed(2) } : null,
      hud: { barVisible: !!(mpEls.bar && !mpEls.bar.classList.contains('hidden')), my: mpEls.myScore ? mpEls.myScore.textContent : '', their: mpEls.theirScore ? mpEls.theirScore.textContent : '', meta: mpEls.meta ? mpEls.meta.textContent : '', feed: mpEls.feed && !mpEls.feed.classList.contains('hidden') ? mpEls.feed.textContent : '' },
      wait: { open: !!(mpEls.wait && !mpEls.wait.classList.contains('hidden')), title: mpEls.waitTitle ? mpEls.waitTitle.textContent : '', text: mpEls.waitText ? mpEls.waitText.textContent : '', room: mpEls.waitRoomCode ? mpEls.waitRoomCode.textContent : '', msg: mpEls.waitMsg ? mpEls.waitMsg.textContent : '', code: mpEls.waitCode ? mpEls.waitCode.value : '' },
      lost: { open: !!(mpEls.lost && !mpEls.lost.classList.contains('hidden')), text: mpEls.lostText ? mpEls.lostText.textContent : '' },
      panel: { visible: !!(mpEls.panel && !mpEls.panel.classList.contains('hidden')), status: mpEls.status ? mpEls.status.textContent : '' },
      win: { visible: !!(ggWinEl && !ggWinEl.classList.contains('hidden')), title: winTitleEl ? winTitleEl.textContent : '', sub: winSubEl ? winSubEl.textContent : '', again: ggWinAgainBtn ? ggWinAgainBtn.textContent : '', menu: ggWinMenuBtn ? ggWinMenuBtn.textContent : '' },
    };
  },
  mpCreate() { mpCreateRoom(); },
  mpJoin(code) { if (mpEls.codeInput) mpEls.codeInput.value = normalizeCode(code); mpJoinRoom(); },
  mpManualHost() { return mpManualStart(); },
  mpManualGuest(code) { if (mpEls.manualInput) mpEls.manualInput.value = code; return mpManualJoin(); },
  mpManualAccept(code) { if (mpEls.waitInput) mpEls.waitInput.value = code; return mpManualHostConnect(); },
  mpReconnect,
  mpLeave() { mpLeaveToMenu(); },
  mpRematch() { mpRematchRequest(); },
  mpForceHit(dmg = 50, head = false) { mpApplyLocalDamage(dmg, head, WEAPON_DEFS[0]); return { hp: player.hp, down: player.downT > 0 }; },
  mpAimAtRival() {
    const r = mp.remote;
    if (!r || !r.hasState) return false;
    const dx = r.x - player.pos.x, dz = r.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    player.yaw = Math.atan2(dx, dz);
    cam.yaw = player.yaw - Math.PI;
    const dy = (r.y + 1.15) - (player.pos.y + FP_EYE);
    view.fpPitch = Math.atan2(dy, Math.max(0.01, dist));
    cam.pitch = 0.05;
    return true;
  },
  mpTeleportNearRival(dist = 6) {
    const r = mp.remote;
    if (!r || !r.hasState) return false;
    const a = Math.random() * Math.PI * 2;
    const x = r.x + Math.sin(a) * dist, z = r.z + Math.cos(a) * dist;
    if (!isFreeAt(x, z, 0.5, 0)) return false;
    player.pos.set(x, groundHeight(x, z), z);
    player.vel.set(0, 0, 0); player.vy = 0; player.grounded = true;
    if (playerRoot) playerRoot.position.copy(player.pos);
    return true;
  },
};
window.__nightfall.vanguard = vanguard;
window.__nightfall.vanguardBridge = {
  applyLoadout() { vanguard.applyWeapons(WEAPON_DEFS); return true; },
  openGunsmith(tab) { vanguard.openGunsmith(tab || 'gunsmith'); return true; },
  closeGunsmith() { vanguard.closeGunsmith(); return true; },
  refreshHub() { vanguard.refreshHub(); return true; },
  getState() { return vanguard.getDebugState(); },
  hitEnemyIndex(i, dmg = 30, head = false, source = 'gun') {
    const e = enemies[i];
    if (!e || e.dead) return false;
    applyEnemyHit(e, dmg, !!head, new THREE.Vector3(e.x, e.y + (head ? 1.6 : 1.15), e.z), false, source);
    return true;
  },
  damagePlayer(dmg = 25, kind = 'bullet') { applyPlayerDamage(dmg, kind); return { hp: player.hp, downT: player.downT }; },
};

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
showMenuScreen('hub');
setupPost();
applySettings();
setInputMode(isTouchDevice ? 'touch' : 'kbm');
setupEffects();
updateProgress();
onResize();
updateOrientationGate();
camera.position.set(3.2, 2.3, -3.2);
camera.lookAt(0, 1.6, -9);
requestAnimationFrame(loop);
loadAll();

/* PWA: install prompt and offline service worker */
let deferredInstall = null;
const btnInstall = document.getElementById('btnInstall');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (btnInstall) btnInstall.hidden = false;
});
if (btnInstall) {
  btnInstall.addEventListener('click', async () => {
    if (!deferredInstall) return;
    btnInstall.hidden = true;
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) { /* ignore */ }
    deferredInstall = null;
  });
}
window.addEventListener('appinstalled', () => {
  if (btnInstall) btnInstall.hidden = true;
  deferredInstall = null;
});
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
