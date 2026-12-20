import * as THREE from 'three';
import type { SpawnPoint } from '../core/GameTypes';
import type { CollisionWorld, WorldMaterial } from '../physics/CollisionWorld';
import type { MaterialLibrary, SurfaceTextureKind } from './MaterialLibrary';
import type { InteractiveProps } from './InteractiveProps';
import { ATTACHMENTS, WEAPONS } from '../weapons/WeaponDefinitions';

export interface ZoneDef {
  label: string;
  pos: THREE.Vector3;
  radius: number;
}

export const DOMINATION_ZONES: ZoneDef[] = [
  { label: 'A', pos: new THREE.Vector3(-30, 0, 2.5), radius: 4.0 },
  { label: 'B', pos: new THREE.Vector3(0, 0, 9.5), radius: 4.0 },
  { label: 'C', pos: new THREE.Vector3(31, 0, 11.0), radius: 4.0 },
];

export const HARDPOINT_HILLS: ZoneDef[] = [
  { label: 'HILL A', pos: new THREE.Vector3(-30, 0, 3.5), radius: 4.2 },
  { label: 'HILL B', pos: new THREE.Vector3(0, 0, 9.5), radius: 4.2 },
  { label: 'HILL C', pos: new THREE.Vector3(31, 0, 10.5), radius: 4.2 },
  { label: 'HILL D', pos: new THREE.Vector3(-10.5, 0, -19.0), radius: 4.2 },
  { label: 'HILL E', pos: new THREE.Vector3(15.0, 0, 6.0), radius: 4.2 },
];

export type PerkMachineKind = 'jugg' | 'speed' | 'doubletap';

export interface ZombieMachineData {
  id: string;
  name: string;
  kind: PerkMachineKind;
  pos: THREE.Vector3;
  cost: number;
  description: string;
}

export interface WallBuyData {
  id: string;
  weaponId: string;
  weaponName: string;
  cost: number;
  pos: THREE.Vector3;
}

export interface BarricadeData {
  id: string;
  pos: THREE.Vector3;
  planks: THREE.Mesh[];
  yaw: number;
}

export interface ZombieAreaData {
  group: THREE.Group;
  machines: ZombieMachineData[];
  wallBuys: WallBuyData[];
  barricades: BarricadeData[];
  mysteryBoxPos: THREE.Vector3;
  packAPunchPos: THREE.Vector3;
  spawnPoints: THREE.Vector3[];
}

export interface ArenaData {
  spawnAnchors: SpawnPoint[];
  patrolAnchors: THREE.Vector3[];
  zoneDefs: ZoneDef[];
  hillDefs: ZoneDef[];
  zombie: ZombieAreaData;
}

interface BoxSpec {
  x: number;
  y?: number;
  z: number;
  w: number;
  h: number;
  d: number;
  mat: SurfaceTextureKind;
  tint?: number;
  tile?: number;
  collide?: boolean;
  worldMat?: WorldMaterial;
  walkableTop?: boolean;
  propId?: string;
  tag?: string;
  name?: string;
  cast?: boolean;
  receive?: boolean;
  parent?: THREE.Object3D;
  rotY?: number;
  penetrable?: number;
}

function yawToward(x: number, z: number, tx = 0, tz = 0): number {
  const dx = tx - x;
  const dz = tz - z;
  return Math.atan2(-dx, -dz);
}

function tiledBoxGeometry(w: number, h: number, d: number, tile = 2.4): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv!;
  const dims: Array<[number, number]> = [
    [d, h], [d, h], [w, d], [w, d], [w, h], [w, h],
  ];
  for (let face = 0; face < 6; face++) {
    const [du, dv] = dims[face]!;
    for (let v = 0; v < 4; v++) {
      const idx = face * 4 + v;
      uv.setXY(idx, uv.getX(idx) * (du / tile), uv.getY(idx) * (dv / tile));
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Builds "KILLHOUSE // SECTOR 7": a 90m × 64m three-lane competitive arena.
 *  - West  : Cargo Yard (industrial yellow / rust containers + two-tier gantry)
 *  - Center: Courtyard, bunker, Jersey barriers, burnt-out APC, 2-story glass Control Tower
 *  - East  : Shoot-House (tactical blue / plywood CQB rooms + skylight sunbeams)
 */
export class ArenaBuilder {
  readonly root = new THREE.Group();
  readonly data: ArenaData;
  private lastColliderId = -1;
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly zombieGroup = new THREE.Group();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: CollisionWorld,
    private readonly mats: MaterialLibrary,
    private readonly props: InteractiveProps,
  ) {
    this.root.name = 'arena';
    this.scene.add(this.root);
    this.root.add(this.zombieGroup);
    this.zombieGroup.visible = false;
    this.buildShell();
    this.buildCargoYard();
    this.buildCourtyard();
    this.buildShootHouse();
    this.buildScatter();
    this.buildSigns();
    this.data = {
      spawnAnchors: this.makeSpawns(),
      patrolAnchors: this.makePatrolAnchors(),
      zoneDefs: DOMINATION_ZONES.map((z) => ({ label: z.label, pos: z.pos.clone(), radius: z.radius })),
      hillDefs: HARDPOINT_HILLS.map((z) => ({ label: z.label, pos: z.pos.clone(), radius: z.radius })),
      zombie: this.buildZombieArea(),
    };
  }

  // ---------------------------------------------------------------- helpers

  private track<T extends THREE.BufferGeometry>(geo: T): T {
    return geo;
  }

  private box(spec: BoxSpec): THREE.Mesh {
    const y = spec.y ?? 0;
    const geo = tiledBoxGeometry(spec.w, spec.h, spec.d, spec.tile ?? 2.4);
    const mat = this.mats.get(spec.mat, spec.tint ?? 0xffffff);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(spec.x, y + spec.h / 2, spec.z);
    if (spec.rotY) mesh.rotation.y = spec.rotY;
    const big = spec.w > 0.3 || spec.h > 0.3 || spec.d > 0.3;
    mesh.castShadow = spec.cast ?? big;
    mesh.receiveShadow = spec.receive ?? true;
    (spec.parent ?? this.root).add(mesh);
    if (spec.collide) {
      const col = this.world.addBox({
        x: spec.x, z: spec.z, y, w: spec.w, h: spec.h, d: spec.d,
        material: spec.worldMat ?? this.defaultWorldMat(spec.mat),
        name: spec.name ?? 'arena',
        walkableTop: spec.walkableTop ?? false,
        propId: spec.propId,
        tag: spec.tag,
        penetrable: spec.penetrable,
      });
      this.lastColliderId = col.id;
    }
    return mesh;
  }

  private defaultWorldMat(kind: SurfaceTextureKind): WorldMaterial {
    if (kind === 'steel' || kind === 'corrugated') return 'metal';
    if (kind === 'wood') return 'wood';
    return 'concrete';
  }

  private rawMesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.root): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }

  private groundPlane(x: number, z: number, w: number, d: number, tile: number, kind: SurfaceTextureKind, tint: number, y = 0.01): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(w, d);
    const uv = geo.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / tile), uv.getY(i) * (d / tile));
    geo.rotateX(-Math.PI / 2);
    const mesh = this.rawMesh(geo, this.mats.get(kind, tint), x, y, z);
    mesh.receiveShadow = true;
    return mesh;
  }

  private groundStripe(x: number, z: number, w: number, d: number, color: number, y = 0.03, rotY = 0): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const mat = this.mats.paint(color, 0.7);
    const mesh = this.rawMesh(geo, mat, x, y, z);
    mesh.rotation.y = rotY;
    mesh.receiveShadow = true;
    return mesh;
  }

  private signTexture(text: string, sub: string, bg: string, fg: string, accent: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 768, 256);
    // Hazard accent blocks.
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 26, 256);
    ctx.fillRect(742, 0, 26, 256);
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(40 + i * 26, 0);
      ctx.rotate(-0.5);
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(0, -30, 11, 310);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(44, 20, 680, 216);
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 86px "Arial Narrow", "Roboto Condensed", Impact, sans-serif';
    ctx.fillText(text, 66, 106);
    ctx.fillStyle = accent;
    ctx.font = '700 30px "Consolas", "Courier New", monospace';
    ctx.fillText(sub, 68, 190);
    // Grime streaks.
    ctx.globalAlpha = 0.12;
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = '#000';
      ctx.fillRect(Math.random() * 768, 0, 2 + Math.random() * 6, 256);
    }
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.ownedTextures.push(tex);
    return tex;
  }

  private addSign(
    text: string, sub: string, w: number, h: number,
    x: number, y: number, z: number, rotY: number,
    bg = '#11161b', fg = '#f2efe6', accent = '#ffb640',
  ): THREE.Mesh {
    const tex = this.signTexture(text, sub, bg, fg, accent);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.62, metalness: 0.15,
      emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22,
    });
    this.ownedMaterials.push(mat);
    const geo = new THREE.PlaneGeometry(w, h);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.root.add(mesh);
    return mesh;
  }

  private addFramePosts(x: number, y: number, z: number, w: number, h: number, d: number, tint = 0x1d2228): void {
    this.box({ x, y, z, w, h, d, mat: 'steel', tint, cast: false, receive: true });
  }

  // ---------------------------------------------------------------- shell

  private buildShell(): void {
    // Ground / lane-coded floor planes.
    this.groundPlane(0, 0, 92, 65, 4.5, 'asphalt', 0x85888a, 0.0);
    this.groundPlane(0, 0, 31, 64, 3.2, 'concrete', 0x9a9a92, 0.012);
    this.groundPlane(31, 0, 20.6, 37.4, 2.4, 'concrete', 0x6f6d67, 0.018);
    this.groundPlane(-30, 2.5, 13, 12, 3.0, 'concrete', 0x8b8c84, 0.016);

    // Dashed lane dividers.
    for (let z = -28; z <= 28; z += 4) {
      this.groundStripe(-15.7, z, 0.2, 2.2, 0xe4b437);
      this.groundStripe(18.4, z, 0.2, 2.2, 0x4f93db);
    }
    // Center lane crimson borders.
    this.groundStripe(0, 13.85, 29, 0.17, 0xb83a32);
    this.groundStripe(0, -13.85, 29, 0.17, 0xb83a32);
    this.groundStripe(-13.6, 0, 0.17, 26, 0xb83a32);
    this.groundStripe(13.6, 0, 0.17, 26, 0xb83a32);

    // Spawn hazard chevrons.
    for (let i = -3; i <= 3; i++) {
      this.groundStripe(i * 5.0, 29.6, 2.2, 0.24, 0xe7e3d8, 0.028, 0.55);
      this.groundStripe(i * 5.0, -29.6, 2.2, 0.24, 0xe7e3d8, 0.028, -0.55);
    }

    // Arena boundary walls: collision is one tall concrete box per side, visuals layered.
    const wallH = 8.0;
    const sides: Array<{ name: string; x: number; z: number; w: number; d: number }> = [
      { name: 'wall-south', x: 0, z: 32.15, w: 92, d: 1.3 },
      { name: 'wall-north', x: 0, z: -32.15, w: 92, d: 1.3 },
      { name: 'wall-west', x: -45.35, z: 0, w: 1.3, d: 64 },
      { name: 'wall-east', x: 45.35, z: 0, w: 1.3, d: 64 },
    ];
    for (const s of sides) {
      this.world.addBox({ x: s.x, z: s.z, y: 0, w: s.w, h: wallH, d: s.d, material: 'concrete', name: s.name });
      this.box({ x: s.x, z: s.z, w: s.w, h: 2.3, d: s.d, mat: 'concrete', tint: 0x7d7a72, collide: false, cast: true, tile: 3 });
      this.box({ x: s.x, z: s.z, y: 2.3, w: s.w, h: 5.3, d: s.d, mat: 'corrugated', tint: 0x5a6068, collide: false, cast: true, tile: 2.8 });
      this.box({ x: s.x, z: s.z, y: wallH - 0.22, w: s.w + 0.25, h: 0.28, d: s.d + 0.25, mat: 'steel', tint: 0x343a41, collide: false, cast: false });
    }
    // Painted lane identification bands along the walls.
    const bands: Array<{ x: number; z: number; w: number; d: number; c: number }> = [
      { x: -44.68, z: 0, w: 0.06, d: 60, c: 0xe0ab2c },
      { x: 44.68, z: 0, w: 0.06, d: 60, c: 0x3d86d0 },
    ];
    for (const b of bands) {
      const geo = new THREE.PlaneGeometry(b.d, 0.34);
      const m = new THREE.Mesh(geo, this.mats.paint(b.c, 0.65));
      m.position.set(b.x + (b.x < 0 ? 0.02 : -0.02), 2.48, b.z);
      m.rotation.y = b.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      this.root.add(m);
    }
    // Buttress columns.
    for (let z = -24; z <= 24; z += 12) {
      this.box({ x: -44.45, z, w: 0.5, h: 8, d: 0.8, mat: 'concrete', tint: 0x69665f, cast: true });
      this.box({ x: 44.45, z, w: 0.5, h: 8, d: 0.8, mat: 'concrete', tint: 0x69665f, cast: true });
    }
    for (let x = -36; x <= 36; x += 12) {
      this.box({ x, z: 31.25, w: 0.8, h: 8, d: 0.5, mat: 'concrete', tint: 0x69665f, cast: true });
      this.box({ x, z: -31.25, w: 0.8, h: 8, d: 0.5, mat: 'concrete', tint: 0x69665f, cast: true });
    }
  }

  // ---------------------------------------------------------------- west lane

  private addContainer(cx: number, cz: number, axis: 'x' | 'z', color: number, yBase = 0, collide = true): void {
    const W = 2.6;
    const L = 11.8;
    const H = 2.78;
    const t = 0.13;
    const worldMat: WorldMaterial = 'metal';
    if (axis === 'z') {
      // Long side walls.
      for (const side of [-1, 1]) {
        this.box({
          x: cx + side * (W / 2 - t / 2), y: yBase, z: cz, w: t, h: H - 0.13, d: L,
          mat: 'corrugated', tint: color, tile: 2.2, collide, worldMat, name: 'container-side',
        });
      }
      // Roof.
      this.box({
        x: cx, y: yBase + H - 0.13, z: cz, w: W + 0.08, h: 0.13, d: L + 0.06,
        mat: 'steel', tint: 0x3f464e, tile: 2.2, collide, worldMat, name: 'container-roof',
      });
      // Interior floor visual.
      this.box({ x: cx, y: yBase, z: cz, w: W - 0.2, h: 0.035, d: L - 0.2, mat: 'steel', tint: 0x394048, cast: false, receive: true, tile: 2 });
      // End frame posts + rails (open pass-through ends).
      for (const ez of [-L / 2 + 0.08, L / 2 - 0.08]) {
        for (const sx of [-1, 1]) {
          this.box({ x: cx + sx * (W / 2 - 0.08), y: yBase, z: cz + ez, w: 0.16, h: H, d: 0.16, mat: 'steel', tint: 0x434a52, cast: ez > 0 });
        }
        this.box({ x: cx, y: yBase + H - 0.22, z: cz + ez, w: W, h: 0.16, d: 0.16, mat: 'steel', tint: 0x434a52, cast: false });
        this.box({ x: cx, y: yBase + 0.02, z: cz + ez, w: W, h: 0.12, d: 0.16, mat: 'steel', tint: 0x434a52, cast: false });
      }
      for (const sx of [-1, 1]) {
        this.box({ x: cx + sx * (W / 2 - 0.06), y: yBase + 0.16, z: cz, w: 0.1, h: 0.14, d: L, mat: 'steel', tint: 0x4d5560, cast: false });
        this.box({ x: cx + sx * (W / 2 - 0.06), y: yBase + H - 0.34, z: cz, w: 0.1, h: 0.14, d: L, mat: 'steel', tint: 0x4d5560, cast: false });
      }
      // Pop-out lashing rings for silhouette detail.
      if (collide) {
        for (let i = -2; i <= 2; i++) {
          this.box({ x: cx - W / 2 - 0.03, y: yBase + 1.1, z: cz + i * 2.1, w: 0.05, h: 0.22, d: 0.16, mat: 'steel', tint: 0x252a30, cast: false });
        }
      }
    } else {
      for (const side of [-1, 1]) {
        this.box({
          x: cx, y: yBase, z: cz + side * (W / 2 - t / 2), w: L, h: H - 0.13, d: t,
          mat: 'corrugated', tint: color, tile: 2.2, collide, worldMat, name: 'container-side',
        });
      }
      this.box({
        x: cx, y: yBase + H - 0.13, z: cz, w: L + 0.06, h: 0.13, d: W + 0.08,
        mat: 'steel', tint: 0x3f464e, tile: 2.2, collide, worldMat, name: 'container-roof',
      });
      this.box({ x: cx, y: yBase, z: cz, w: L - 0.2, h: 0.035, d: W - 0.2, mat: 'steel', tint: 0x394048, cast: false, receive: true, tile: 2 });
      for (const ex of [-L / 2 + 0.08, L / 2 - 0.08]) {
        for (const sz of [-1, 1]) {
          this.box({ x: cx + ex, y: yBase, z: cz + sz * (W / 2 - 0.08), w: 0.16, h: H, d: 0.16, mat: 'steel', tint: 0x434a52, cast: Math.abs(ex) > 1 });
        }
        this.box({ x: cx + ex, y: yBase + H - 0.22, z: cz, w: 0.16, h: 0.16, d: W, mat: 'steel', tint: 0x434a52, cast: false });
        this.box({ x: cx + ex, y: yBase + 0.02, z: cz, w: 0.16, h: 0.12, d: W, mat: 'steel', tint: 0x434a52, cast: false });
      }
      for (const sz of [-1, 1]) {
        this.box({ x: cx, y: yBase + 0.16, z: cz + sz * (W / 2 - 0.06), w: L, h: 0.14, d: 0.1, mat: 'steel', tint: 0x4d5560, cast: false });
        this.box({ x: cx, y: yBase + H - 0.34, z: cz + sz * (W / 2 - 0.06), w: L, h: 0.14, d: 0.1, mat: 'steel', tint: 0x4d5560, cast: false });
      }
    }
  }

  private buildCargoYard(): void {
    // Open pass-through containers: yellow (N-S) and rust-orange (E-W), each with a stacked upper box.
    this.addContainer(-39.6, -10.5, 'z', 0xd3a42a, 0, true);
    this.addContainer(-39.6, -10.5, 'z', 0x9c4a2b, 2.78, false);
    this.addContainer(-22.5, 11.5, 'x', 0xb5542d, 0, true);
    this.addContainer(-22.5, 11.5, 'x', 0x2f6087, 2.78, false);

    // Gantry catwalk: elevated deck at y=3.4 with ramps on both ends.
    const DECK_TOP = 3.4;
    const gx = -42.8;
    this.box({ x: gx, y: DECK_TOP - 0.14, z: 0, w: 2.8, h: 0.14, d: 24, mat: 'steel', tint: 0x525a64, tile: 1.5, collide: false });
    this.world.addBox({ x: gx, z: 0, y: DECK_TOP - 0.14, w: 2.8, h: 0.14, d: 24, material: 'metal', name: 'gantry-deck', walkableTop: true, tag: 'nav_deck' });
    // Support posts and cross braces (blocking under the deck).
    for (const z of [-9.5, -3.2, 3.2, 9.5]) {
      for (const sx of [-1, 1]) {
        this.box({ x: gx + sx * 1.22, y: 0, z, w: 0.16, h: DECK_TOP - 0.14, d: 0.16, mat: 'steel', tint: 0x3a4048, collide: true, worldMat: 'metal', name: 'gantry-post', cast: false });
      }
      this.box({ x: gx, y: 1.45, z, w: 2.5, h: 0.09, d: 0.09, mat: 'steel', tint: 0x3a4048, cast: false });
    }
    // Diagonal cross braces on outer face.
    for (const z of [-6.4, 0, 6.4]) {
      const brace = this.box({ x: gx - 1.23, y: 1.35, z, w: 0.07, h: 0.07, d: 6.2, mat: 'steel', tint: 0x343a41, cast: false });
      brace.rotation.x = 0.42;
    }

    // Ramps (colliders + visual tilted boxes + rails).
    const ramps: Array<{ z: number; yMin: number; yMax: number; rotX: number }> = [
      { z: 15.75, yMin: 3.4, yMax: 0, rotX: Math.atan2(3.4, 7.5) },
      { z: -15.75, yMin: 0, yMax: 3.4, rotX: -Math.atan2(3.4, 7.5) },
    ];
    const rampLen = Math.hypot(7.5, 3.4);
    for (const r of ramps) {
      this.world.addRamp({
        x: gx, z: r.z, w: 2.8, d: 7.5, axis: 'z', yMin: r.yMin, yMax: r.yMax,
        material: 'metal', name: 'gantry-ramp',
      });
      const deckMesh = this.box({ x: gx, y: 0, z: r.z, w: 2.8, h: 0.14, d: rampLen, mat: 'steel', tint: 0x59626c, tile: 1.5, cast: true });
      deckMesh.position.set(gx, 1.7 - 0.05, r.z);
      deckMesh.rotation.x = r.rotX;
      // Anti-slip cleats.
      for (let i = -3; i <= 3; i++) {
        const off = (i / 7) * rampLen;
        this.box({
          x: gx, y: 1.7 - 0.04 + Math.sin(r.rotX) * off, z: r.z + Math.cos(r.rotX) * off,
          w: 2.55, h: 0.035, d: 0.14, mat: 'steel', tint: 0x23282e, tile: 1, cast: false,
        }).rotation.x = r.rotX;
      }
      // Rails for the ramp.
      for (const sx of [-1, 1]) {
        for (const hgt of [0.55, 1.0]) {
          const rail = this.box({
            x: gx + sx * 1.32, y: 1.7 + hgt, z: r.z, w: 0.055, h: 0.055, d: rampLen,
            mat: 'steel', tint: 0xd9a72e, tile: 1, cast: false,
          });
          rail.rotation.x = r.rotX;
        }
        for (let i = -3; i <= 3; i++) {
          const off = (i / 7) * rampLen;
          this.box({
            x: gx + sx * 1.32, y: 1.7 + Math.sin(r.rotX) * off + 0.5, z: r.z + Math.cos(r.rotX) * off,
            w: 0.05, h: 1.0, d: 0.05, mat: 'steel', tint: 0xd9a72e, cast: false,
          });
        }
      }
    }

    // Deck guard rails (visual only so players can drop off).
    for (const sx of [-1, 1]) {
      for (const hgt of [0.52, 1.0]) {
        this.box({ x: gx + sx * 1.32, y: DECK_TOP + hgt, z: 0, w: 0.055, h: 0.055, d: 24, mat: 'steel', tint: 0xd9a72e, tile: 1, cast: false });
      }
      for (let z = -11.5; z <= 11.5; z += 2.3) {
        this.box({ x: gx + sx * 1.32, y: DECK_TOP, z, w: 0.055, h: 1.03, d: 0.055, mat: 'steel', tint: 0xd9a72e, cast: false });
      }
    }
    // Gantry signage.
    this.addSign('CARGO 07', 'GANTRY A // WEST LANE', 4.6, 1.35, gx - 1.36, 2.9, 8.6, -Math.PI / 2, '#1a1509', '#ffd66b', '#e0a82d');

    // Forklift cover.
    this.buildForklift(-25.5, -4.6);
  }

  private buildForklift(x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    this.root.add(group);
    this.box({ x, z, w: 1.7, h: 1.15, d: 2.5, mat: 'steel', tint: 0xd6a62c, collide: true, worldMat: 'metal', name: 'forklift', tag: 'forklift', parent: group, tile: 1.4 });
    this.box({ x, y: 1.15, z: z + 0.25, w: 1.45, h: 0.14, d: 1.55, mat: 'steel', tint: 0x3a3a34, cast: false, parent: group });
    // Mast rails + overhead guard.
    for (const sx of [-0.48, 0.48]) {
      this.box({ x: x + sx, z: z - 1.42, w: 0.13, h: 2.5, d: 0.13, mat: 'steel', tint: 0x30353b, cast: true, parent: group });
      this.box({ x: x + sx, z: z + 0.15, w: 0.08, h: 2.15, d: 0.08, mat: 'steel', tint: 0x30353b, cast: false, parent: group });
    }
    this.box({ x, y: 2.35, z: z - 0.6, w: 1.18, h: 0.09, d: 1.85, mat: 'steel', tint: 0x30353b, cast: false, parent: group });
    // Forks.
    for (const sx of [-0.36, 0.36]) {
      this.box({ x: x + sx, y: 0.12, z: z - 2.0, w: 0.16, h: 0.07, d: 1.15, mat: 'steel', tint: 0x4a4f55, cast: false, parent: group });
    }
    // Wheels.
    for (const sx of [-0.86, 0.86]) {
      for (const wz of [z - 0.7, z + 0.75]) {
        const wheel = this.rawMesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 12), this.mats.darkMatte, x + sx, 0.34, wz, group);
        wheel.rotation.z = Math.PI / 2;
        void wheel;
      }
    }
    // Beacon.
    this.rawMesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 10), this.mats.emissive(0xffa621, 2.0), x, 2.42, z + 0.15, group);
  }

  // ---------------------------------------------------------------- center lane

  private buildCourtyard(): void {
    this.buildBunker();
    this.buildJerseyBarrier(-8.2, 8.0, 'x');
    this.buildJerseyBarrier(8.4, 11.6, 'x');
    this.buildJerseyBarrier(0.0, 16.0, 'x');
    this.buildJerseyBarrier(-5.2, -8.4, 'x');
    this.buildJerseyBarrier(6.8, -7.2, 'z');
    this.buildJerseyBarrier(0.0, -14.2, 'x');
    this.buildJerseyBarrier(-12.8, 11.8, 'z');
    this.buildJerseyBarrier(17.2, 4.8, 'z');
    this.buildJerseyBarrier(-10.2, 21.8, 'x');
    this.buildJerseyBarrier(10.6, 21.2, 'x');
    this.buildAPC(10.2, -1.8);
    this.buildControlTower(12.5, -18.0);
  }

  private buildBunker(): void {
    const cx = 0, cz = 0;
    const tint = 0x92938d;
    const wallTint = 0x8c8d86;
    // N/S walls at z = ±3.325 with central 2.2m doors.
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        this.box({
          x: cx + sx * 2.55, y: 0, z: cz + sz * 3.325, w: 2.9, h: 3.0, d: 0.35,
          mat: 'concrete', tint: wallTint, collide: true, worldMat: 'concrete', name: 'bunker-wall',
        });
      }
      // Lintel over the doorway.
      this.box({ x: cx, y: 2.55, z: cz + sz * 3.325, w: 2.2, h: 0.45, d: 0.35, mat: 'concrete', tint: wallTint, collide: true, worldMat: 'concrete', name: 'bunker-lintel' });
      // Crimson identification stripe facing outward.
      for (const sx of [-1, 1]) {
        this.box({ x: cx + sx * 2.55, y: 2.28, z: cz + sz * 3.52, w: 2.3, h: 0.16, d: 0.04, mat: 'steel', tint: 0x9e332b, cast: false });
      }
    }
    // E/W walls with central 2.0m openings.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.box({
          x: cx + sx * 3.825, y: 0, z: cz + sz * 2.25, w: 0.35, h: 3.0, d: 2.5,
          mat: 'concrete', tint: wallTint, collide: true, worldMat: 'concrete', name: 'bunker-wall',
        });
      }
      this.box({ x: cx + sx * 3.825, y: 2.55, z: cz, w: 0.35, h: 0.45, d: 2.0, mat: 'concrete', tint: wallTint, collide: true, worldMat: 'concrete', name: 'bunker-lintel' });
      this.box({ x: cx + sx * 4.0, y: 2.28, z: cz - 2.25, w: 0.04, h: 0.16, d: 1.9, mat: 'steel', tint: 0x9e332b, cast: false });
      this.box({ x: cx + sx * 4.0, y: 2.28, z: cz + 2.25, w: 0.04, h: 0.16, d: 1.9, mat: 'steel', tint: 0x9e332b, cast: false });
    }
    // Roof slab.
    this.box({ x: cx, y: 3.0, z: cz, w: 8.4, h: 0.32, d: 7.4, mat: 'concrete', tint: 0x7c7d79, collide: true, worldMat: 'concrete', name: 'bunker-roof', tile: 2.8 });
    // Roof vents and a crimson beacon mast.
    this.box({ x: -2.2, y: 3.32, z: 1.4, w: 1.3, h: 0.45, d: 0.9, mat: 'steel', tint: 0x454c54, collide: false });
    this.box({ x: 2.3, y: 3.32, z: -1.5, w: 1.1, h: 0.5, d: 1.0, mat: 'steel', tint: 0x454c54, collide: false });
    this.box({ x: 2.6, y: 3.32, z: 1.8, w: 0.09, h: 1.9, d: 0.09, mat: 'steel', tint: 0x30353b, cast: false });
    this.rawMesh(new THREE.SphereGeometry(0.11, 8, 8), this.mats.emissive(0xff3a2d, 2.2), 2.6, 5.28, 1.8);
    // Interior floor plate + light.
    this.groundPlane(0, 0, 7.4, 6.4, 2.2, 'concrete', 0x686862, 0.022);
    const light = new THREE.PointLight(0xff5238, 15, 9, 2);
    light.position.set(0, 2.55, 0);
    this.root.add(light);
    // Interior exit arrows.
    this.addSign('BUNKER 01', 'COURTYARD // SECTOR 7', 3.2, 1.05, 0, 2.42, -3.46, Math.PI, '#181a1d', '#f2efe6', '#d64536');
    void tint; void cx; void cz;
  }

  private buildJerseyBarrier(x: number, z: number, axis: 'x' | 'z'): void {
    const L = 3.0;
    const w = axis === 'x' ? L : 0.62;
    const d = axis === 'x' ? 0.62 : L;
    this.box({ x, z, w, h: 0.82, d, mat: 'concrete', tint: 0xa9a79f, collide: false, tile: 1.8 });
    const topW = axis === 'x' ? L : 0.3;
    const topD = axis === 'x' ? 0.3 : L;
    this.box({ x, y: 0.82, z, w: topW, h: 0.35, d: topD, mat: 'concrete', tint: 0xb1afa7, collide: false, tile: 1.8 });
    this.world.addBox({ x, z, y: 0, w, h: 1.17, d, material: 'concrete', name: 'jersey-barrier', walkableTop: true });
    // Crimson reflective band.
    if (axis === 'x') {
      this.box({ x, y: 0.5, z: z + 0.325, w: 1.1, h: 0.16, d: 0.02, mat: 'steel', tint: 0xb43a32, cast: false });
      this.box({ x, y: 0.5, z: z - 0.325, w: 1.1, h: 0.16, d: 0.02, mat: 'steel', tint: 0xb43a32, cast: false });
    } else {
      this.box({ x: x + 0.325, y: 0.5, z, w: 0.02, h: 0.16, d: 1.1, mat: 'steel', tint: 0xb43a32, cast: false });
      this.box({ x: x - 0.325, y: 0.5, z, w: 0.02, h: 0.16, d: 1.1, mat: 'steel', tint: 0xb43a32, cast: false });
    }
  }

  private buildAPC(x: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.root.add(g);
    const char = 0x2e3134;
    // Collider body.
    this.box({ x, z, w: 2.8, h: 2.25, d: 5.8, mat: 'steel', tint: char, collide: true, worldMat: 'metal', name: 'apc-wreck', tile: 1.6, parent: g });
    // Visual layers.
    const add = (w: number, h: number, d: number, lx: number, ly: number, lz: number, tint = char, rx = 0): THREE.Mesh => {
      const geo = tiledBoxGeometry(w, h, d, 1.5);
      const m = new THREE.Mesh(geo, this.mats.get('steel', tint));
      m.position.set(lx, ly, lz);
      m.rotation.x = rx;
      m.castShadow = false;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    add(2.35, 0.55, 5.1, 0, 0.62, 0, 0x24272a);
    add(2.5, 0.34, 1.25, 0, 1.42, -2.45, 0x373b3f, -0.42);
    add(2.5, 0.34, 0.95, 0, 1.36, 2.65, 0x34383c, 0.36);
    add(1.85, 0.52, 2.2, 0, 2.42, -0.25, 0x393d41);
    add(0.7, 0.38, 1.8, 0, 2.01, -0.5, 0x2d3034);
    // Tracks.
    for (const sx of [-1.47, 1.47]) {
      add(0.34, 0.62, 5.5, sx, 0.46, 0, 0x16181a);
      for (let i = -2; i <= 2; i++) {
        const wheel = this.rawMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12), this.mats.darkMetal, sx + (sx > 0 ? 0.04 : -0.04), 0.42, i * 1.08, g);
        wheel.rotation.z = Math.PI / 2;
      }
    }
    // Main gun.
    const barrel = this.rawMesh(new THREE.CylinderGeometry(0.07, 0.09, 2.9, 10), this.mats.darkMetal, 0, 2.52, -2.2, g);
    barrel.rotation.x = Math.PI / 2;
    add(0.34, 0.26, 0.5, 0, 2.5, -0.85, 0x3d4247);
    // Fires still smoldering inside.
    const ember = this.rawMesh(new THREE.BoxGeometry(0.55, 0.05, 0.9), this.mats.emissive(0xff5a22, 1.6), 0.35, 2.17, 0.55, g);
    ember.rotation.z = 0.1;
    // White tactical markings.
    add(0.05, 0.2, 1.2, 1.415, 1.3, 0.4, 0xa7a79f);
    add(0.05, 0.2, 0.4, 1.415, 1.3, -0.5, 0xa7a79f);
  }

  private addGlassPane(
    group: THREE.Group, colliderIds: number[], cx: number, cy: number, cz: number,
    w: number, h: number, d: number, propId: string,
  ): void {
    const col = this.world.addBox({
      x: cx, z: cz, y: cy - h / 2, w, h, d, material: 'glass', name: 'tower-glass',
      propId, penetrable: 0.95,
    });
    colliderIds.push(col.id);
    const mesh = this.rawMesh(new THREE.BoxGeometry(w, h, d), this.mats.glass, cx, cy, cz, group);
    mesh.renderOrder = 2;
  }

  private buildControlTower(cx: number, cz: number): void {
    const W = 8, D = 8;
    const wallT = 0.16;
    const colTint = 0x8f918c;
    const frameTint = 0x2b3138;
    const sillTint = 0x84867f;
    const groundGlassProps: Record<string, { colliders: number[]; panes: THREE.Group; center: THREE.Vector3 }> = {};
    for (const key of ['s', 'n', 'w', 'e']) {
      groundGlassProps[key] = {
        colliders: [],
        panes: new THREE.Group(),
        center: new THREE.Vector3(cx, 4.5, cz),
      };
      this.root.add(groundGlassProps[key]!.panes);
    }

    // Corner columns.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.box({ x: cx + sx * 3.82, z: cz + sz * 3.82, w: 0.46, h: 3.02, d: 0.46, mat: 'concrete', tint: colTint, collide: true, worldMat: 'concrete', name: 'tower-column' });
      }
    }
    // Ground floor sills + glass for N/S walls.
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'n' : 's';
      const zWall = cz + side * (D / 2 - 0.17);
      const prop = groundGlassProps[key]!;
      prop.center.set(cx, 4.6, cz + side * (D / 2 - 0.1));
      for (const sx of [-1, 1]) {
        const px = cx + sx * 2.45;
        this.box({
          x: px, y: 0, z: zWall, w: 2.55, h: 1.05, d: 0.34, mat: 'concrete', tint: sillTint,
          collide: true, worldMat: 'concrete', name: 'tower-sill', walkableTop: true,
        });
        this.addGlassPane(prop.panes, prop.colliders, px, 2.025, zWall, 2.5, 1.95, 0.09, `tower-glass-${key}-g-${sx}`);
      }
      // Door frame posts.
      this.addFramePosts(cx - 1.22, 1.5, zWall, 0.1, 3.0, 0.22, frameTint);
      this.addFramePosts(cx + 1.22, 1.5, zWall, 0.1, 3.0, 0.22, frameTint);
    }
    // Ground floor sills + glass for E/W walls.
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'w' : 'e';
      const xWall = cx + side * (W / 2 - 0.17);
      const prop = groundGlassProps[key]!;
      prop.center.set(cx + side * (W / 2 - 0.1), 4.6, cz);
      for (const sz of [-1, 1]) {
        const pz = cz + sz * 2.45;
        this.box({
          x: xWall, y: 0, z: pz, w: 0.34, h: 1.05, d: 2.55, mat: 'concrete', tint: sillTint,
          collide: true, worldMat: 'concrete', name: 'tower-sill', walkableTop: true,
        });
        this.addGlassPane(prop.panes, prop.colliders, xWall, 2.025, pz, 0.09, 1.95, 2.5, `tower-glass-${key}-g-${sz}`);
      }
      this.addFramePosts(xWall, 1.5, cz - 1.22, 0.22, 3.0, 0.1, frameTint);
      this.addFramePosts(xWall, 1.5, cz + 1.22, 0.22, 3.0, 0.1, frameTint);
    }
    // Mid floor slab (also ceiling of the ground floor).
    this.box({ x: cx, y: 3.0, z: cz, w: 8.5, h: 0.3, d: 8.5, mat: 'concrete', tint: 0x7d807b, collide: true, worldMat: 'concrete', name: 'tower-midfloor', tile: 2.6 });
    // Upper floor glass walls (3.3 → 6.25) with center mullions.
    const upperY = 4.78;
    const upperH = 2.9;
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'n' : 's';
      const zWall = cz + side * (D / 2 - 0.17);
      const prop = groundGlassProps[key]!;
      for (const sx of [-1, 1]) {
        const px = cx + sx * 1.82;
        this.addGlassPane(prop.panes, prop.colliders, px, upperY, zWall, 3.45, upperH, 0.09, `tower-glass-${key}-u-${sx}`);
      }
      this.addFramePosts(cx, upperY, zWall, 0.13, upperH, 0.16, frameTint);
      this.box({ x: cx, y: 3.3, z: zWall, w: 7.3, h: 0.1, d: 0.14, mat: 'steel', tint: frameTint, cast: false });
      this.box({ x: cx, y: 6.18, z: zWall, w: 7.3, h: 0.1, d: 0.14, mat: 'steel', tint: frameTint, cast: false });
    }
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'w' : 'e';
      const xWall = cx + side * (W / 2 - 0.17);
      const prop = groundGlassProps[key]!;
      for (const sz of [-1, 1]) {
        const pz = cz + sz * 1.82;
        this.addGlassPane(prop.panes, prop.colliders, xWall, upperY, pz, 0.09, upperH, 3.45, `tower-glass-${key}-u-${sz}`);
      }
      this.addFramePosts(xWall, upperY, cz, 0.16, upperH, 0.13, frameTint);
      this.box({ x: xWall, y: 3.3, z: cz, w: 0.14, h: 0.1, d: 7.3, mat: 'steel', tint: frameTint, cast: false });
      this.box({ x: xWall, y: 6.18, z: cz, w: 0.14, h: 0.1, d: 7.3, mat: 'steel', tint: frameTint, cast: false });
    }
    // Roof slab + trim.
    this.box({ x: cx, y: 6.2, z: cz, w: 8.6, h: 0.34, d: 8.6, mat: 'concrete', tint: 0x757873, collide: true, worldMat: 'concrete', name: 'tower-roof', tile: 2.6 });
    this.box({ x: cx, y: 6.54, z: cz + 4.1, w: 8.8, h: 0.3, d: 0.28, mat: 'steel', tint: 0x3a4048, collide: false });
    // Interior light for ground floor (glass + slabs block the sun).
    const light = new THREE.PointLight(0xffe1b8, 22, 11, 2);
    light.position.set(cx, 2.55, cz);
    this.root.add(light);
    // Rooftop antenna mast + beacon.
    this.box({ x: cx + 3.0, y: 6.54, z: cz - 2.8, w: 0.12, h: 2.5, d: 0.12, mat: 'steel', tint: 0x353b42, cast: false });
    this.rawMesh(new THREE.SphereGeometry(0.14, 10, 10), this.mats.emissive(0xff3a2d, 2.4), cx + 3.0, 9.12, cz - 2.8);
    // Roof sign facing south.
    this.addSign('OVERWATCH', 'CONTROL TOWER // CTRL 07', 5.4, 1.35, cx, 7.15, cz + 4.22, 0, '#15191e', '#f4f0e5', '#e64b3c');
    // Register glass prop groups.
    for (const key of Object.keys(groundGlassProps)) {
      const prop = groundGlassProps[key]!;
      this.props.registerGlass(`tower-glass-${key}`, prop.colliders, prop.panes, prop.center, 3.8);
    }
  }

  // ---------------------------------------------------------------- east lane

  private buildShootHouse(): void {
    const X0 = 20.5, X1 = 41.5, Z0 = -19, Z1 = 19;
    const H = 4.2;
    const T = 0.28;
    const BLUE = 0x2f5f90;
    const FRAME = 0x1a232c;

    // Outer wall segments (blue corrugated), colliders in metal.
    const addOuter = (x: number, z: number, w: number, d: number, h = H, y = 0, name = 'shoothouse-wall'): void => {
      this.box({ x, z, y, w, h, d, mat: 'corrugated', tint: BLUE, tile: 2.0, collide: true, worldMat: 'metal', name });
    };

    // South wall (door gap 28.5..33.5).
    addOuter(24.5, Z1 - T / 2, 8.0, T);
    addOuter(37.5, Z1 - T / 2, 8.0, T);
    addOuter(31.0, Z1 - T / 2, 5.0, T, H - 2.5, 2.5, 'shoothouse-header');
    // North wall (gaps 23.5..25.8 and 28.5..34.0).
    addOuter(22.0, Z0 + T / 2, 3.0, T);
    addOuter(27.15, Z0 + T / 2, 2.7, T);
    addOuter(37.75, Z0 + T / 2, 7.5, T);
    addOuter(24.65, Z0 + T / 2, 2.3, T, H - 2.5, 2.5, 'shoothouse-header');
    addOuter(31.25, Z0 + T / 2, 5.5, T, H - 2.5, 2.5, 'shoothouse-header');
    // West wall (openings z -8..-5.5 and 5.5..8 → breach doors).
    addOuter(X0 + T / 2, -13.5, T, 11.0);
    addOuter(X0 + T / 2, 0.0, T, 11.0);
    addOuter(X0 + T / 2, 13.5, T, 11.0);
    addOuter(X0 + T / 2, -6.75, T, 2.5, H - 2.5, 2.5, 'shoothouse-header');
    addOuter(X0 + T / 2, 6.75, T, 2.5, H - 2.5, 2.5, 'shoothouse-header');
    // East wall (openings z -11.5..-8.5 and 10.5..13.5).
    addOuter(X1 - T / 2, -15.25, T, 7.5);
    addOuter(X1 - T / 2, 1.0, T, 19.0);
    addOuter(X1 - T / 2, 16.25, T, 5.5);
    addOuter(X1 - T / 2, -10.0, T, 3.0, H - 2.5, 2.5, 'shoothouse-header');
    addOuter(X1 - T / 2, 12.0, T, 3.0, H - 2.5, 2.5, 'shoothouse-header');

    // Roof (collider blocks bullets and sunlight).
    this.world.addBox({ x: 31, z: 0, y: 4.1, w: 21.4, h: 0.26, d: 38.4, material: 'metal', name: 'shoothouse-roof' });
    this.box({ x: 31, y: 4.1, z: 0, w: 21.5, h: 0.26, d: 38.5, mat: 'corrugated', tint: 0x3e4d5c, tile: 2.6, collide: false, cast: true });
    // Roof skylight frames.
    for (const [sx, sz] of [[28.8, 13.5], [33.0, 3.0], [29.2, -8.5], [38.6, 3.5]] as Array<[number, number]>) {
      this.box({ x: sx, y: 4.36, z: sz, w: 2.2, h: 0.08, d: 1.3, mat: 'steel', tint: 0x26303a, cast: false });
      const glow = this.rawMesh(new THREE.PlaneGeometry(1.9, 1.05), this.mats.emissive(0xffd28d, 1.8), sx, 4.42, sz);
      glow.rotation.x = -Math.PI / 2;
    }

    // Exterior/interior corner posts & door trims.
    for (const [px, pz] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]] as Array<[number, number]>) {
      this.box({ x: px, z: pz, w: 0.42, h: H + 0.05, d: 0.42, mat: 'steel', tint: FRAME, cast: true });
    }
    // Interior floor overlay.
    this.groundPlane(31, 0, 20.4, 37.4, 2.2, 'concrete', 0x6f6c64, 0.026);
    // Yellow threshold danger stripes.
    for (const [sx, sz, w, d] of [[31, 18.1, 5.0, 0.26], [24.65, -18.1, 2.3, 0.26], [31.25, -18.1, 5.5, 0.26], [19.8, -6.75, 0.26, 2.5], [19.8, 6.75, 0.26, 2.5], [42.1, -10, 0.26, 3.0], [42.1, 12, 0.26, 3.0]] as Array<[number, number, number, number]>) {
      this.groundStripe(sx, sz, w, d, 0xe9b638, 0.032);
    }

    // Interior plywood partitions (h=2.7, thickness 0.16).
    const part = (x: number, z: number, w: number, d: number, name = 'plywood-partition'): void => {
      this.box({ x, z, w, h: 2.7, d, mat: 'wood', tint: 0xac8758, tile: 2.0, collide: true, worldMat: 'wood', name });
    };
    // P1 / P2 (west rooms), P3 / P4 (east rooms).
    part(22.93, 8.0, 4.54, 0.16);
    part(24.7, -4.0, 4.6, 0.16);
    part(39.07, 8.0, 4.54, 0.16);
    part(37.1, -4.0, 4.2, 0.16);
    // Corridor edge walls with wide flow gaps.
    part(27.0, 11.25, 0.16, 6.5, 'plywood-spine');
    part(27.0, -6.75, 0.16, 5.5, 'plywood-spine');
    part(35.0, 11.25, 0.16, 6.5, 'plywood-spine');
    part(35.0, -6.75, 0.16, 5.5, 'plywood-spine');
    // Header caps on partition ends (visual).
    for (const [px, pz] of [[27.0, 11.3], [27.0, -6.8], [35.0, 11.3], [35.0, -6.8]] as Array<[number, number]>) {
      this.box({ x: px, y: 2.7, z: pz, w: 0.2, h: 0.1, d: 0.24, mat: 'steel', tint: 0x8e6f46, cast: false });
    }
    // Low breach half-walls inside rooms.
    part(23.2, 11.0, 2.4, 0.16, 'half-wall');
    this.box({ x: 23.2, z: 11.0, w: 2.4, h: 1.0, d: 0.16, mat: 'wood', tint: 0x9c7a50, collide: true, worldMat: 'wood', name: 'plywood-halfwall' });
    void part;

    // Angled plywood breach panels (visual angled, AABB collider).
    this.addAngledPanel(23.3, 15.6, 2.9, 2.45, 0.16, -0.45);
    this.addAngledPanel(37.8, -12.6, 2.7, 2.45, 0.16, 0.42);
    this.addAngledPanel(31.0, 2.9, 2.1, 1.15, 0.16, 0.5, true);

    // Breach doors on the west wall (destructible).
    this.addBreachDoor('door-west-south', X0 + T / 2, 6.75, 0.15, 2.5, 2.5);
    this.addBreachDoor('door-west-north', X0 + T / 2, -6.75, 0.15, 2.5, 2.5);

    // Corridor / room crates.
    this.addCrate(29.2, 15.8, 1.15);
    this.addCrate(32.7, 15.5, 1.15);
    this.addCrate(29.4, 2.0, 1.15);
    this.addCrate(32.8, -6.7, 1.15);
    this.addCrate(22.5, 10.2, 1.0);
    this.addCrate(39.2, 11.3, 1.1);
    this.addCrate(24.1, -10.5, 1.1);
    this.addCrate(38.2, 4.3, 1.0);

    // Interior ceiling lights.
    const lights: Array<[number, number, number, number, number]> = [
      [31, 7.0, 0xbfe4ff, 26, 15],
      [31, -8.0, 0xc6e0ff, 22, 14],
      [23.4, 13.2, 0xffcf96, 18, 11],
      [25.6, -11.5, 0xbfd4ff, 16, 11],
      [38.2, 12.2, 0xffcf96, 18, 11],
      [38.2, -11.0, 0xbfd4ff, 16, 11],
    ];
    for (const [lx, lz, color, intensity, dist] of lights) {
      const l = new THREE.PointLight(color, intensity, dist, 2);
      l.position.set(lx, 3.55, lz);
      this.root.add(l);
      const fixture = this.rawMesh(new THREE.BoxGeometry(1.4, 0.05, 0.24), this.mats.emissive(color, 2.0), lx, 4.02, lz);
      fixture.renderOrder = 1;
    }

    // Skylight sunbeams (additive translucent shafts).
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffd39a, transparent: true, opacity: 0.075, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    this.ownedMaterials.push(beamMat);
    const beams: Array<[number, number, number, number]> = [
      [28.4, 13.2, -0.55, 0.22],
      [33.4, 2.8, -0.62, -0.28],
      [28.8, -8.8, -0.58, 0.2],
      [38.8, 3.8, -0.5, -0.3],
      [24.2, -11.0, -0.5, 0.32],
    ];
    for (const [bx, bz, rx, ry] of beams) {
      const geo = new THREE.PlaneGeometry(1.65, 5.2);
      const beam = new THREE.Mesh(geo, beamMat);
      beam.position.set(bx + 0.75, 2.25, bz + 1.15);
      beam.rotation.set(rx, ry, 0.12);
      beam.renderOrder = 3;
      this.root.add(beam);
      // Crossing plane for volume.
      const beam2 = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 5.0), beamMat);
      beam2.position.copy(beam.position);
      beam2.rotation.set(rx + 0.12, ry + Math.PI / 2, -0.12);
      beam2.renderOrder = 3;
      this.root.add(beam2);
    }

    // Exterior facade sign.
    this.addSign('SHOOT HOUSE', 'CQB TRAINING // EAST LANE', 6.2, 1.5, 24.6, 4.75, Z1 + 0.16, 0, '#0f1c2a', '#eef3f7', '#4a9be6');
    this.addSign('BREACH', 'ENTRY 02 // WEST', 2.6, 0.9, 19.62, 3.25, 6.75, -Math.PI / 2, '#132131', '#e9eef3', '#4a9be6');
    // Exterior left side sign (visible from courtyard).
    this.addSign('CQB-07', 'TACTICAL BLUE', 4.0, 1.2, X0 - 0.02, 3.2, 0.0, -Math.PI / 2, '#102132', '#eef3f7', '#4a9be6');
    void FRAME;
  }

  private addAngledPanel(cx: number, cz: number, len: number, h: number, thick: number, angle: number, halfHeight = false): void {
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    const colW = len * c + thick * s;
    const colD = len * s + thick * c;
    const colH = halfHeight ? 1.15 : h;
    this.world.addBox({
      x: cx, z: cz, y: 0, w: colW, h: colH, d: colD,
      material: 'wood', name: 'angled-plywood', walkableTop: halfHeight,
    });
    const geo = tiledBoxGeometry(len, colH, thick, 1.8);
    const mesh = new THREE.Mesh(geo, this.mats.get('wood', halfHeight ? 0x9d7b52 : 0xb08a5a));
    mesh.position.set(cx, colH / 2, cz);
    mesh.rotation.y = angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    // Steel corner brackets.
    if (!halfHeight) {
      for (const sx of [-1, 1]) {
        const b = this.rawMesh(new THREE.BoxGeometry(0.09, h, thick + 0.03), this.mats.darkMetal, cx + Math.cos(angle) * sx * (len / 2 - 0.05), h / 2, cz - Math.sin(angle) * sx * (len / 2 - 0.05));
        b.rotation.y = angle;
      }
    }
  }

  private addBreachDoor(id: string, x: number, z: number, w: number, h: number, d: number): void {
    const col = this.world.addBox({ x, z, y: 0, w, h, d, material: 'wood', name: id, propId: id, walkableTop: false });
    const group = new THREE.Group();
    group.position.set(x, h / 2, z);
    this.root.add(group);
    const panel = new THREE.Mesh(tiledBoxGeometry(w, h, d, 1.6), this.mats.get('wood', 0xa17c50));
    panel.castShadow = true;
    panel.receiveShadow = true;
    group.add(panel);
    // Blue X bracing.
    for (const sign of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, 0.13, d + 0.04), this.mats.get('steel', 0x3c7fc4));
      brace.rotation.x = sign * 0.68;
      brace.castShadow = false;
      group.add(brace);
    }
    const handle = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.1, d + 0.05), this.mats.darkMetal);
    handle.position.y = -0.72;
    group.add(handle);
    this.props.registerDoor(id, col.id, group, new THREE.Vector3(x, h / 2, z), 95);
  }

  private addCrate(x: number, z: number, size = 1.15, stacked = false, parent?: THREE.Object3D): void {
    const parentObj = parent ?? this.root;
    const y = 0;
    const c1 = this.world.addBox({ x, z, y, w: size, h: size, d: size, material: 'wood', name: 'crate', walkableTop: true });
    void c1;
    this.box({ x, z, y, w: size, h: size, d: size, mat: 'wood', tint: 0x96744b, tile: 1.25, parent: parentObj, cast: true });
    // Steel strapping + corner edge bands.
    const band = 0.07;
    this.box({ x, y: size / 2 - band / 2, z: z - size / 2 - 0.012, w: size + 0.01, h: band, d: 0.025, mat: 'steel', tint: 0x3f464e, parent: parentObj, cast: false });
    this.box({ x, y: size / 2 - band / 2, z: z + size / 2 + 0.012, w: size + 0.01, h: band, d: 0.025, mat: 'steel', tint: 0x3f464e, parent: parentObj, cast: false });
    this.box({ x: x - size / 2 - 0.012, y: size / 2, z, w: 0.025, h: size + 0.01, d: band, mat: 'steel', tint: 0x3f464e, parent: parentObj, cast: false });
    this.box({ x: x + size / 2 + 0.012, y: size / 2, z, w: 0.025, h: size + 0.01, d: band, mat: 'steel', tint: 0x3f464e, parent: parentObj, cast: false });
    if (stacked) {
      const s = size * 0.86;
      this.world.addBox({ x: x + 0.04, z: z - 0.03, y: size, w: s, h: s, d: s, material: 'wood', name: 'crate-stacked' });
      this.box({ x: x + 0.04, y: size, z: z - 0.03, w: s, h: s, d: s, mat: 'wood', tint: 0x8a6a44, tile: 1.25, parent: parentObj, cast: true });
    }
  }

  // ---------------------------------------------------------------- scatter + props + signs

  private addBarrel(x: number, z: number, id: string): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    this.root.add(group);
    const geo = new THREE.CylinderGeometry(0.42, 0.42, 1.05, 16);
    const body = new THREE.Mesh(geo, this.mats.get('steel', 0xb2332a));
    body.position.y = 0.525;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    for (const ry of [0.22, 0.83]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.445, 0.445, 0.07, 16), this.mats.get('steel', 0x5a2622));
      ring.position.y = ry;
      ring.castShadow = false;
      group.add(ring);
    }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.035, 16), this.mats.get('steel', 0x7b2620));
    top.position.y = 1.055;
    group.add(top);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 8), this.mats.darkMetal);
    cap.position.set(0.22, 1.09, 0.1);
    group.add(cap);
    // Hazard band.
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.425, 0.425, 0.2, 16, 1, true), this.mats.paint(0xe9b33a, 0.55));
    band.position.y = 0.53;
    group.add(band);
    const col = this.world.addBox({ x, z, y: 0, w: 0.82, h: 1.05, d: 0.82, material: 'metal', name: id, propId: id, penetrable: 0.55 });
    this.props.registerBarrel(id, col.id, group, new THREE.Vector3(x, 0.55, z), 0.45);
  }

  private buildScatter(): void {
    const barrels: Array<[number, number]> = [
      [-34.0, 12.8], [-27.8, -8.8], [-10.8, -11.0], [7.4, 13.8],
      [26.8, 16.2], [35.6, -14.5], [40.3, 21.8],
    ];
    barrels.forEach(([x, z], i) => this.addBarrel(x, z, `barrel-${i}`));

    // Crates: outside cover, spawn-route cover and stacked crates.
    const crates: Array<[number, number, number, boolean]> = [
      [-35.5, -4.2, 1.15, false],
      [-31.5, -20.5, 1.15, false],
      [-36.8, 21.5, 1.15, true],
      [3.6, 23.2, 1.15, false],
      [-11.8, 16.5, 1.0, false],
      [36.8, 22.9, 1.1, false],
      [-8.0, -22.5, 1.1, false],
      [43.2, 19.6, 1.0, false],
      [22.8, 21.5, 1.05, false],
    ];
    for (const [x, z, size, stacked] of crates) this.addCrate(x, z, size, stacked);
  }

  private buildSigns(): void {
    // Big lane banners on the boundary walls.
    this.addSign('CARGO YARD', 'WEST LANE // CONTAINERS + GANTRY', 8.4, 2.3, -44.66, 6.1, 3.0, Math.PI / 2, '#1d1708', '#ffe2a0', '#e2aa2c');
    this.addSign('SHOOT HOUSE', 'EAST LANE // CQB INTERIOR', 8.0, 2.2, 44.66, 5.9, 24.0, -Math.PI / 2, '#0c1c2b', '#e8f2fa', '#4a9be6');
    this.addSign('COALITION DEPOT', 'SOUTH SPAWN // TASKFORCE 07', 9.2, 2.3, -6.0, 5.6, 31.44, Math.PI, '#10171a', '#eef1ef', '#59d7c9');
    this.addSign('TASKFORCE NORTH', 'HOSTILE SPAWN // COALITION 07', 9.2, 2.3, -2.0, 5.6, -31.44, 0, '#1c1010', '#f4ece8', '#ef5648');
    this.addSign('SECTOR 07', 'KILLHOUSE // LIVE-FIRE COMPLEX', 7.4, 1.9, 14.0, 6.3, -31.44, 0, '#141414', '#f0ede2', '#ef7a32');
    // Wall-buy style painted lane labels on floor near lane entries.
    this.addSign('WEST // A', 'CARGO YARD', 4.6, 2.2, -30, 0.04, 24.0, 0, '#1e1a0d', '#ffd875', '#dca52c').rotation.x = -Math.PI / 2;
    this.addSign('MID // B', 'COURTYARD', 4.6, 2.2, 0, 0.04, 24.5, 0, '#1c1212', '#ffd7cf', '#d24338').rotation.x = -Math.PI / 2;
    this.addSign('EAST // C', 'CQB FLANK', 4.2, 2.0, 17.9, 0.04, 24.6, 0, '#0d1a26', '#d7ecff', '#4a9be6').rotation.x = -Math.PI / 2;
  }

  // ---------------------------------------------------------------- zombie stations

  private buildZombieArea(): ZombieAreaData {
    const g = this.zombieGroup;
    const machines: ZombieMachineData[] = [];
    const defs: Array<{ id: string; name: string; kind: PerkMachineKind; pos: [number, number]; rot: number; color: number; cost: number; desc: string; tag: string }> = [
      { id: 'jugg', name: 'Juggernog', kind: 'jugg', pos: [-17.5, 23.2], rot: 0, color: 0xd73831, cost: 500, desc: 'Raise maximum health to 250 HP.', tag: 'JUGGER-NOG' },
      { id: 'speed', name: 'Speed Cola', kind: 'speed', pos: [18.5, 23.2], rot: 0, color: 0x41c46a, cost: 500, desc: 'Reload and swap weapons twice as fast.', tag: 'SPEED COLA' },
      { id: 'doubletap', name: 'Double Tap', kind: 'doubletap', pos: [-14.5, -22.5], rot: 0, color: 0xe7b12f, cost: 750, desc: '+35% fire rate for all weapons.', tag: 'DOUBLE TAP' },
    ];
    for (const d of defs) {
      const mg = new THREE.Group();
      mg.position.set(d.pos[0], 0, d.pos[1]);
      mg.rotation.y = d.rot;
      g.add(mg);
      const body = new THREE.Mesh(tiledBoxGeometry(1.35, 1.95, 0.85, 1.4), this.mats.darkMetal);
      body.position.y = 0.975;
      body.castShadow = true;
      mg.add(body);
      const front = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.78), this.mats.emissive(d.color, 1.8));
      front.position.set(0, 1.22, 0.436);
      mg.add(front);
      const kick = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.36, 0.05), this.mats.get('steel', d.color));
      kick.position.set(0, 0.55, 0.45);
      mg.add(kick);
      // Header sign.
      const tex = this.signTexture(d.tag, 'PERK-A-COLA // 500' + (d.cost > 500 ? ' / 750' : ''), '#121316', '#f4f0e5', '#' + d.color.toString(16).padStart(6, '0'));
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6, roughness: 0.5 });
      this.ownedMaterials.push(mat);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.42), mat);
      sign.position.set(0, 2.14, 0.43);
      mg.add(sign);
      // Side glow columns.
      for (const sx of [-0.7, 0.7]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.0, 0.88), this.mats.emissive(d.color, 1.2));
        trim.position.set(sx, 1.0, 0);
        mg.add(trim);
      }
      const light = new THREE.PointLight(d.color, 6, 6, 2);
      light.position.set(0, 1.8, 1.1);
      mg.add(light);
      machines.push({ id: d.id, name: d.name, kind: d.kind, pos: new THREE.Vector3(d.pos[0], 0, d.pos[1]), cost: d.cost, description: d.desc });
    }

    // Mystery Box inside the bunker.
    const boxPos = new THREE.Vector3(0, 0, 0.35);
    const box = new THREE.Group();
    box.position.copy(boxPos);
    g.add(box);
    const chest = new THREE.Mesh(tiledBoxGeometry(1.3, 0.62, 0.82, 1.2), this.mats.get('steel', 0x2c3340));
    chest.position.y = 0.42;
    box.add(chest);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 0.88), this.mats.get('steel', 0x3f4c5c));
    lid.position.y = 0.79;
    box.add(lid);
    const glowPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), this.mats.emissive(0x6ee7ff, 2.0));
    glowPlate.position.set(0, 0.42, 0.416);
    box.add(glowPlate);
    const qTex = this.signTexture('?', 'MYSTERY BOX // 950', '#0b131b', '#aef3ff', '#4fd8ff');
    const qMat = new THREE.MeshStandardMaterial({ map: qTex, emissive: 0xffffff, emissiveMap: qTex, emissiveIntensity: 1.2 });
    this.ownedMaterials.push(qMat);
    const qMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.55), qMat);
    qMesh.position.set(0, 1.45, 0);
    box.add(qMesh);
    const boxLight = new THREE.PointLight(0x62ddff, 9, 6, 2);
    boxLight.position.set(0, 1.3, 0.5);
    box.add(boxLight);
    // Floating rune rings around the box.
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85 + i * 0.18, 0.02, 6, 32), this.mats.emissive(0x65e5ff, 1.6));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.2 + i * 0.28;
      box.add(ring);
    }

    // Pack-a-Punch machine north of the bunker.
    const papPos = new THREE.Vector3(0, 0, -9.8);
    const pap = new THREE.Group();
    pap.position.copy(papPos);
    g.add(pap);
    const papBase = new THREE.Mesh(tiledBoxGeometry(1.9, 1.15, 1.1, 1.4), this.mats.get('steel', 0x262b34));
    papBase.position.y = 0.575;
    pap.add(papBase);
    const papBody = new THREE.Mesh(tiledBoxGeometry(1.55, 1.15, 0.85, 1.3), this.mats.get('steel', 0x3a2a55));
    papBody.position.y = 1.72;
    pap.add(papBody);
    const papGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.62), this.mats.emissive(0xb26bff, 2.2));
    papGlow.position.set(0, 1.75, 0.432);
    pap.add(papGlow);
    const papNeon = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.09, 0.95), this.mats.emissive(0x4ff0ff, 2.1));
    papNeon.position.set(0, 2.36, 0);
    pap.add(papNeon);
    const papTex = this.signTexture('PACK-A-PUNCH', 'UPGRADE // 5000', '#120d1e', '#f2e9ff', '#b26bff');
    const papMat = new THREE.MeshStandardMaterial({ map: papTex, emissive: 0xffffff, emissiveMap: papTex, emissiveIntensity: 0.9 });
    this.ownedMaterials.push(papMat);
    const papSign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.62), papMat);
    papSign.position.set(0, 3.25, 0);
    pap.add(papSign);
    const papLight = new THREE.PointLight(0x9d6bff, 14, 8, 2);
    papLight.position.set(0, 2.1, 1.2);
    pap.add(papLight);

    // Wall-buy chalk outlines.
    const wallBuys: WallBuyData[] = [
      { id: 'buy-ak', weaponId: 'ak74m', weaponName: 'AK-74M "Kastov"', cost: 1400, pos: new THREE.Vector3(-25.5, 0, 29.4) },
      { id: 'buy-mp5', weaponId: 'mp5k', weaponName: 'MP5-K "Specter"', cost: 1000, pos: new THREE.Vector3(25.4, 0, 29.4) },
      { id: 'buy-r870', weaponId: 'r870', weaponName: 'R870 "Breacher"', cost: 1500, pos: new THREE.Vector3(42.8, 0, 4.2) },
      { id: 'buy-scar', weaponId: 'scarh', weaponName: 'SCAR-H "Heavy"', cost: 1800, pos: new THREE.Vector3(-42.8, 0, -24.5) },
    ];
    this.addChalkWallBuy(wallBuys[0]!, 31.43, -Math.PI, false);
    this.addChalkWallBuy(wallBuys[1]!, 31.43, Math.PI, false);
    this.addChalkWallBuy(wallBuys[2]!, 44.66, -Math.PI / 2, true);
    this.addChalkWallBuy(wallBuys[3]!, -44.66, Math.PI / 2, true);

    // Repairable window barricades.
    const barricades: BarricadeData[] = [];
    const barDefs: Array<{ id: string; x: number; z: number; rot: number }> = [
      { id: 'bar-s1', x: -31, z: 30.85, rot: 0 },
      { id: 'bar-s2', x: 35.5, z: 30.85, rot: 0 },
      { id: 'bar-n1', x: -36, z: -30.85, rot: Math.PI },
      { id: 'bar-n2', x: 34.5, z: -30.85, rot: Math.PI },
    ];
    for (const bd of barDefs) {
      const bg = new THREE.Group();
      bg.position.set(bd.x, 0, bd.z);
      bg.rotation.y = bd.rot;
      g.add(bg);
      // Frame.
      for (const sx of [-1.15, 1.15]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.9, 0.2), this.mats.get('wood', 0x6e5436));
        post.position.set(sx, 0.95, 0);
        bg.add(post);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 0.22), this.mats.get('wood', 0x7a5e3c));
      lintel.position.set(0, 1.9, 0);
      bg.add(lintel);
      const planks: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.36, 0.1), this.mats.get('wood', 0xb08856));
        plank.position.set((i % 2 === 0 ? 1 : -1) * 0.05, 0.4 + i * 0.48, 0.08);
        plank.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.035;
        plank.castShadow = false;
        bg.add(plank);
        planks.push(plank);
      }
      barricades.push({ id: bd.id, pos: new THREE.Vector3(bd.x, 0, bd.z), planks, yaw: bd.rot });
    }

    const spawnPoints = [
      new THREE.Vector3(-31, 0, 28.6), new THREE.Vector3(35.5, 0, 28.6),
      new THREE.Vector3(-36, 0, -28.6), new THREE.Vector3(34.5, 0, -28.6),
      new THREE.Vector3(-42.2, 0, 23.5), new THREE.Vector3(42.9, 0, 22.0),
      new THREE.Vector3(-41.8, 0, -25.5), new THREE.Vector3(42.9, 0, -21.5),
      new THREE.Vector3(0, 0, 29.6), new THREE.Vector3(0, 0, -29.8),
    ];
    return {
      group: g, machines, wallBuys, barricades, spawnPoints,
      mysteryBoxPos: boxPos, packAPunchPos: papPos,
    };
  }

  private addChalkWallBuy(buy: WallBuyData, wallCoord: number, rotY: number, xWall: boolean): void {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 256);
    ctx.strokeStyle = 'rgba(190,240,255,0.92)';
    ctx.fillStyle = 'rgba(190,240,255,0.92)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    // Chalk weapon silhouette (simple rifle outline).
    ctx.beginPath();
    ctx.moveTo(50, 130); ctx.lineTo(310, 126); ctx.lineTo(330, 108); ctx.lineTo(452, 108); ctx.lineTo(452, 122);
    ctx.lineTo(380, 128); ctx.lineTo(350, 148); ctx.lineTo(290, 148); ctx.lineTo(270, 178); ctx.lineTo(236, 178);
    ctx.lineTo(244, 150); ctx.lineTo(120, 150); ctx.lineTo(88, 182); ctx.lineTo(48, 186); ctx.lineTo(70, 146); ctx.closePath();
    ctx.stroke();
    ctx.font = '900 44px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(buy.weaponName.split('"')[0]!.trim(), 256, 52);
    ctx.font = '700 34px "Consolas", monospace';
    ctx.fillStyle = '#ffe08a';
    ctx.fillText(`${buy.cost} PTS`, 256, 232);
    // Chalk dust speckles.
    ctx.fillStyle = 'rgba(200,245,255,0.35)';
    for (let i = 0; i < 70; i++) ctx.fillRect(Math.random() * 512, Math.random() * 256, 2, 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ownedTextures.push(tex);
    const pos = xWall
      ? new THREE.Vector3(wallCoord, 1.75, buy.pos.z)
      : new THREE.Vector3(buy.pos.x, 1.85, wallCoord);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
    this.ownedMaterials.push(mat);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.25), mat);
    plane.position.copy(pos);
    plane.rotation.y = rotY;
    this.zombieGroup.add(plane);
    // Small crate below the chalk to suggest a buy pedestal.
    const base = new THREE.Mesh(tiledBoxGeometry(1.6, 0.42, 0.5, 1.2), this.mats.get('wood', 0x5e4c37));
    base.position.set(xWall ? (buy.pos.x + (buy.pos.x > 0 ? 0.6 : -0.6)) : buy.pos.x, 0.21, xWall ? buy.pos.z : buy.pos.z - 0.6);
    this.zombieGroup.add(base);
    void ATTACHMENTS; void WEAPONS;
  }

  // ---------------------------------------------------------------- spawn / patrol data

  private makeSpawns(): SpawnPoint[] {
    const anchors: SpawnPoint[] = [];
    const south: Array<[string, number, number, number?]> = [
      ['s1', -38, 27.5], ['s2', -27, 27.7], ['s3', -14, 27.8], ['s4', -2, 28.0],
      ['s5', 11, 28.0], ['s6', 20.8, 27.8], ['s7', 27, 27.8], ['s8', 36, 27.5], ['s9', 41.8, 26.2],
      ['s10', 43.2, 15.3],
    ];
    for (const [id, x, z] of south) {
      anchors.push({ id, pos: new THREE.Vector3(x, 0, z), yaw: yawToward(x, z, x * 0.25, 4), team: 0 });
    }
    const north: Array<[string, number, number]> = [
      ['n1', -39, -27.2], ['n2', -28, -27.8], ['n3', -15, -27.8], ['n4', -1, -27.8],
      ['n5', 7, -27.6], ['n6', 21.5, -27.6], ['n7', 30, -27.8], ['n8', 39, -27.2], ['n9', 43.2, -15.6],
    ];
    for (const [id, x, z] of north) {
      anchors.push({ id, pos: new THREE.Vector3(x, 0, z), yaw: yawToward(x, z, x * 0.25, -4), team: 1 });
    }
    // Neutral mid anchors (mainly FFA / zombies).
    const neutral: Array<[string, number, number]> = [
      ['m1', -25.4, 19.4], ['m2', 21.8, 23.0], ['m3', -7.2, 23.2], ['m4', 4.2, -24.2], ['m5', -6.0, -25.0],
    ];
    for (const [id, x, z] of neutral) {
      anchors.push({ id, pos: new THREE.Vector3(x, 0, z), yaw: yawToward(x, z, 0, 0), team: 2 });
    }
    return anchors;
  }

  private makePatrolAnchors(): THREE.Vector3[] {
    const raw: Array<[number, number]> = [
      // Cargo yard ground.
      [-29, 1], [-33, -1], [-35, 12], [-26, 16], [-29, -17], [-36, -24], [-22, -12], [-25, 5],
      // Courtyard / bunker approaches.
      [0, 9.5], [0, 18], [8, 7], [-8, 6], [-9, -9], [8, -10], [16, 1], [11, 22], [-3, 25], [-12, -16],
      // Shoot house rooms & corridor.
      [31, 11], [31, 2], [31, -8], [31, -14], [24, 12], [23, -12], [38, 12], [38, -12], [43.2, 3], [43.2, 16],
      // Gantry catwalk (A* climbs the ramps).
      [-42.8, 7], [-42.8, 0], [-42.8, -7],
    ];
    return raw.map(([x, z]) => new THREE.Vector3(x, 0, z));
  }

  /** Show or hide the Zombies stations (perk machines, Mystery Box, Pack-a-Punch, barricades). */
  setZombieVisible(visible: boolean): void {
    this.zombieGroup.visible = visible;
  }

  dispose(): void {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
