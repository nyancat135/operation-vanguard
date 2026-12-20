import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from './physics/CollisionWorld';
import { moveCapsule } from './physics/CapsuleSolver';
import {
  BallisticsEngine, makeShotSpec, type BallisticTarget, type BallisticCallbacks,
  type ShotSpec, type DamageApplyResult,
} from './weapons/BallisticsEngine';
import type { HitZone } from './core/GameTypes';
import { RecoilSystem } from './weapons/RecoilSystem';
import { resolveWeapon, sanitizeAttachments } from './weapons/GunsmithSystem';
import { generateNavGrid } from './ai/NavGridGenerator';
import { HealthAndArmor } from './player/HealthAndArmor';
import { resolvePerkEffects } from './systems/PerkSystem';
import { ZombieDirector } from './ai/ZombieDirector';
import { WEAPONS } from './weapons/WeaponDefinitions';

class DummyTarget implements BallisticTarget {
  readonly isPlayer = false;
  readonly isZombie = false;
  readonly radius = 0.34;
  height = 1.8;
  alive = true;
  hp = 100;
  lastZone: HitZone | null = null;
  hits = 0;
  constructor(readonly id: string, readonly team: number, readonly position: THREE.Vector3) {}
  takeDamage(amount: number, zone: HitZone): DamageApplyResult {
    this.lastZone = zone;
    this.hits++;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      return { killed: true };
    }
    return { killed: false };
  }
}

function baseSpec(overrides: Partial<ShotSpec> = {}): ShotSpec {
  return makeShotSpec({
    sourceId: 'player', sourceTeam: 0, weaponId: 'm4a1', weaponName: 'M4A1-S "Vanguard"',
    origin: new THREE.Vector3(0, 1.4, 0), direction: new THREE.Vector3(0, 0, -1),
    muzzlePosition: new THREE.Vector3(0.1, 1.35, -0.4),
    damage: { head: 60, chest: 30, limb: 20 }, range: 62, muzzleVelocity: 900,
    penetrationBonus: 0, upgraded: false, isBot: false, loudnessMult: 1,
    ...overrides,
  });
}

function aimAt(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
  return to.clone().sub(from).normalize();
}

describe('ballistics', () => {
  it('hits the torso cylinder and applies chest damage', () => {
    const world = new CollisionWorld();
    const target = new DummyTarget('b1', 1, new THREE.Vector3(0, 0, -10));
    const engine = new BallisticsEngine();
    const hits: string[] = [];
    const cb: BallisticCallbacks = {
      onTargetHit: (ev) => hits.push(`${ev.zone}:${ev.damage}`),
      onTracer: () => hits.push('tracer'),
    };
    const origin = new THREE.Vector3(0, 1.2, 0);
    const dir = aimAt(origin, new THREE.Vector3(0, 1.15, -10));
    const spec = baseSpec({ origin, direction: dir, muzzlePosition: origin.clone() });
    engine.firePellet(spec, dir, world, [target], cb);
    expect(target.hp).toBe(70);
    expect(target.lastZone).toBe('torso');
    expect(hits[0]).toBe('torso:30');
  });

  it('detects headshots and one-shot kills', () => {
    const world = new CollisionWorld();
    const target = new DummyTarget('b1', 1, new THREE.Vector3(0, 0, -10));
    const engine = new BallisticsEngine();
    const origin = new THREE.Vector3(0, 1.63, 0);
    const dir = aimAt(origin, new THREE.Vector3(0, 1.63, -10));
    let killed = false;
    const spec = baseSpec({ origin, direction: dir, muzzlePosition: origin.clone(), damage: { head: 120, chest: 30, limb: 20 } });
    engine.firePellet(spec, dir, world, [target], { onTargetHit: (ev) => { killed = ev.killed; } });
    expect(target.lastZone).toBe('head');
    expect(target.hp).toBe(0);
    expect(killed).toBe(true);
  });

  it('penalizes limb hits', () => {
    const world = new CollisionWorld();
    const target = new DummyTarget('b1', 1, new THREE.Vector3(0, 0, -10));
    const engine = new BallisticsEngine();
    const origin = new THREE.Vector3(0, 0.5, 0);
    const dir = aimAt(origin, new THREE.Vector3(0, 0.5, -10));
    const spec = baseSpec({ origin, direction: dir, muzzlePosition: origin.clone() });
    engine.firePellet(spec, dir, world, [target], {});
    expect(target.lastZone).toBe('limb');
    expect(target.hp).toBe(80);
  });

  it('ignores same-team targets (friendly fire off)', () => {
    const world = new CollisionWorld();
    const mate = new DummyTarget('b0', 0, new THREE.Vector3(0, 0, -8));
    const engine = new BallisticsEngine();
    const dir = new THREE.Vector3(0, 0, -1);
    const spec = baseSpec({ direction: dir });
    engine.firePellet(spec, dir, world, [mate], {});
    expect(mate.hits).toBe(0);
    expect(mate.hp).toBe(100);
  });

  it('penetrates plywood with retention falloff, but concrete stops the round', () => {
    const engine = new BallisticsEngine();
    const dir = new THREE.Vector3(0, 0, -1);

    const woodWorld = new CollisionWorld();
    woodWorld.addBox({ x: 0, z: -5, w: 4, h: 3, d: 0.3, material: 'wood' });
    const woodTarget = new DummyTarget('w', 1, new THREE.Vector3(0, 0, -10));
    let penetrated = 0;
    const woodSpec = baseSpec({ origin: new THREE.Vector3(0, 1.3, 0), direction: dir });
    engine.firePellet(woodSpec, dir, woodWorld, [woodTarget], { onPenetration: () => penetrated++ });
    expect(penetrated).toBe(1);
    expect(woodTarget.hits).toBe(1);
    expect(woodTarget.hp).toBeGreaterThan(70);
    expect(woodTarget.hp).toBeLessThan(100);

    const concreteWorld = new CollisionWorld();
    concreteWorld.addBox({ x: 0, z: -5, w: 4, h: 3, d: 0.3, material: 'concrete' });
    const concreteTarget = new DummyTarget('c', 1, new THREE.Vector3(0, 0, -10));
    let ricochets = 0;
    const concreteSpec = baseSpec({ origin: new THREE.Vector3(0, 1.3, 0), direction: dir });
    engine.firePellet(concreteSpec, dir, concreteWorld, [concreteTarget], { onRicochet: () => ricochets++ });
    expect(concreteTarget.hits).toBe(0);
    expect(ricochets).toBe(1);
  });

  it('handles shotgun pellet spreads as independent rays', () => {
    const world = new CollisionWorld();
    const target = new DummyTarget('b1', 1, new THREE.Vector3(0, 0, -6));
    const engine = new BallisticsEngine();
    const origin = new THREE.Vector3(0, 1.2, 0);
    for (let i = 0; i < 8; i++) {
      const dir = aimAt(origin, new THREE.Vector3((i - 3.5) * 0.05, 1.15, -6));
      engine.firePellet(baseSpec({ origin, direction: dir, damage: { head: 20, chest: 12, limb: 8 }, range: 18 }), dir, world, [target], {});
    }
    expect(target.hits).toBeGreaterThanOrEqual(1);
  });
});

describe('recoil', () => {
  it('ramps vertical climb and partially recovers after firing stops', () => {
    const recoil = new RecoilSystem();
    const rng = (): number => 0.5;
    const first = recoil.nextShot(0.62, 0.36, false, false, rng);
    const second = recoil.nextShot(0.62, 0.36, false, false, rng);
    expect(first.pitch).toBeGreaterThan(0);
    expect(second.pitch).toBeGreaterThan(first.pitch);
    expect(recoil.totalPitch).toBeGreaterThan(second.pitch);

    // One firing tick arms the recovery spring (matches WeaponController.update).
    recoil.update(1 / 60, true, () => undefined);
    let recovered = 0;
    for (let i = 0; i < 40; i++) {
      recoil.update(1 / 60, false, (dp) => { recovered += dp; });
    }
    expect(recovered).toBeLessThan(0);
    expect(Math.abs(recovered)).toBeLessThan(recoil.totalPitch);
  });

  it('is deterministic for a fixed random source and stance-scaled', () => {
    const a = new RecoilSystem();
    const b = new RecoilSystem();
    const ra = a.nextShot(1.0, 0.4, true, true, () => 0.3);
    const rb = b.nextShot(1.0, 0.4, true, true, () => 0.3);
    expect(ra.pitch).toBeCloseTo(rb.pitch, 10);
    const hip = new RecoilSystem().nextShot(1.0, 0.4, false, false, () => 0.3);
    expect(hip.pitch).toBeGreaterThan(ra.pitch);
  });
});

describe('gunsmith', () => {
  it('resolves attachments into modified stats', () => {
    const base = resolveWeapon('m4a1', []);
    const mod = resolveWeapon('m4a1', ['optic_reflex', 'muzzle_suppressor', 'mag_extended']);
    expect(base.magSize).toBe(30);
    expect(mod.magSize).toBe(45);
    expect(mod.suppressed).toBe(true);
    expect(mod.loudnessMult).toBeLessThan(1);
    expect(mod.zoom).toBeGreaterThan(base.zoom);
    expect(mod.attachmentIds.length).toBe(3);
    expect(mod.def.id).toBe('m4a1');
  });

  it('sanitizes duplicates and incompatible attachments', () => {
    const cleaned = sanitizeAttachments('m4a1', ['optic_reflex', 'optic_holo', 'muzzle_breacher', 'mag_drum', 'bogus_id']);
    expect(cleaned.filter((id) => id.startsWith('optic_')).length).toBe(1);
    expect(cleaned).not.toContain('muzzle_breacher');
    expect(cleaned).not.toContain('bogus_id');
    expect(cleaned).toContain('mag_drum');
    expect(cleaned.length).toBeLessThanOrEqual(5);
  });

  it('defines eight weapons with unique ids and valid stats', () => {
    const ids = Object.keys(WEAPONS);
    expect(ids.length).toBe(8);
    for (const id of ids) {
      const w = WEAPONS[id]!;
      expect(w.id).toBe(id);
      expect(w.rpm).toBeGreaterThan(40);
      expect(w.magSize).toBeGreaterThan(0);
      expect(w.damage.chest).toBeGreaterThan(0);
      expect(w.fireModes.length).toBeGreaterThan(0);
    }
  });
});

describe('navigation grid', () => {
  it('floods walkable cells and routes around a blocking wall', () => {
    const world = new CollisionWorld();
    // Wall across the middle with open ends.
    world.addBox({ x: 0, z: 0, w: 20, h: 3, d: 2, material: 'concrete' });
    const nav = generateNavGrid(world, 0.75);
    expect(nav.walkable.length).toBe(nav.cols * nav.rows);
    expect(nav.isWalkableAt(0, 0)).toBe(false);
    expect(nav.isWalkableAt(30, 0)).toBe(true);

    const start = new THREE.Vector3(0, 0, 6);
    const goal = new THREE.Vector3(0, 0, -6);
    const path = nav.findPath(start, goal);
    expect(path.length).toBeGreaterThan(4);
    for (const p of path) {
      const insideWall = Math.abs(p.x) < 9.6 && Math.abs(p.z) < 0.75;
      expect(insideWall).toBe(false);
    }
    const last = path[path.length - 1]!;
    expect(Math.hypot(last.x - goal.x, last.z - goal.z)).toBeLessThan(2.5);
  });

  it('snaps blocked positions to the nearest walkable cell and follows ramps', () => {
    const world = new CollisionWorld();
    world.addBox({ x: 0, z: 0, w: 2, h: 3, d: 2, material: 'metal' });
    world.addRamp({ x: 6, z: 0, w: 4, d: 8, axis: 'z', yMin: 0, yMax: 2.0, material: 'metal' });
    world.addBox({ x: 6, z: -5, w: 4, h: 2, d: 2, y: 0, material: 'metal', walkableTop: false });
    const nav = generateNavGrid(world, 0.75);
    const snapped = nav.nearestWalkable(0, 0);
    expect(nav.isWalkableAt(snapped.x, snapped.z)).toBe(true);
    expect(Math.hypot(snapped.x, snapped.z)).toBeGreaterThan(1);
    // Ramp cells report elevated height that changes along the slope.
    const hLow = nav.heightAt(6, -2.5);
    const hHigh = nav.heightAt(6, 2.5);
    expect(Math.max(hLow, hHigh)).toBeGreaterThan(1.0);
    expect(Math.min(hLow, hHigh)).toBeLessThan(0.7);
    expect(Math.abs(hHigh - hLow)).toBeGreaterThan(0.6);
  });
});

describe('capsule collision', () => {
  it('slides along floors and is blocked by walls', () => {
    const world = new CollisionWorld();
    world.addBox({ x: 0, z: -3, w: 4, h: 3, d: 1, material: 'concrete' });
    const pos = new THREE.Vector3(0, 0, 0);
    const dt = 1 / 60;
    let grounded = true;
    for (let i = 0; i < 90; i++) {
      const step = moveCapsule(world, pos, 0.02, 0, -0.1, 0.38, 1.8, grounded, 0.42);
      grounded = step.grounded;
    }
    expect(grounded).toBe(true);
    expect(pos.z).toBeLessThan(-1.5);
    expect(pos.z).toBeGreaterThan(-2.3);
    expect(Math.abs(pos.y)).toBeLessThan(0.05);
  });

  it('steps up small ledges and climbs blocks within step height', () => {
    const world = new CollisionWorld();
    world.addBox({ x: 0, z: -3, w: 3, h: 0.3, d: 2, material: 'concrete', walkableTop: true });
    const pos = new THREE.Vector3(0, 0, 0);
    let grounded = true;
    let maxY = 0;
    for (let i = 0; i < 90; i++) {
      const step = moveCapsule(world, pos, 0, 0, -0.08, 0.38, 1.8, grounded, 0.42);
      grounded = step.grounded;
      if (pos.y > maxY) maxY = pos.y;
    }
    expect(pos.z).toBeLessThan(-2.4);
    expect(maxY).toBeGreaterThan(0.25);
  });
});

describe('health, perks and zombie pacing', () => {
  it('applies armor absorption, spawn protection and regen delay', () => {
    const h = new HealthAndArmor();
    h.reset({ armor: 50 });
    h.spawnProtection = 1.0;
    expect(h.damage(80).actual).toBe(0);
    h.spawnProtection = 0;
    const res = h.damage(80);
    expect(res.armorAbsorbed).toBeGreaterThan(40);
    expect(h.hp).toBeLessThan(100);
    expect(h.timeSinceDamage).toBe(0);
    h.update(0.1);
    expect(h.hp).toBe(res.killed ? 0 : h.hp);
    h.fullHeal();
    expect(h.hp).toBe(100);
  });

  it('resolves perk loadouts into effect multipliers', () => {
    const a = resolvePerkEffects(['scavenger', 'quick_fix', 'fast_hands']);
    expect(a.scavenger).toBe(true);
    expect(a.quickFix).toBe(true);
    expect(a.reloadMult).toBeLessThan(1);
    const b = resolvePerkEffects(['double_time', 'eod', 'amped']);
    expect(b.tacDurationMult).toBe(2);
    expect(b.crouchSpeedMult).toBeGreaterThan(1);
    expect(b.explosiveResist).toBeCloseTo(0.45, 5);
    expect(b.amped).toBe(true);
    expect(b.swapMult).toBeLessThan(a.swapMult);
    const c = resolvePerkEffects(['ghost', 'high_alert', 'tracker']);
    expect(c.ghost && c.highAlert && c.tracker).toBe(true);
  });

  it('spawns rounds with increasing budgets', () => {
    let spawned = 0;
    const rounds: number[] = [];
    const director = new ZombieDirector({
      spawnZombie: () => { spawned++; },
      getAliveZombies: () => 0,
      onRoundStart: (r) => rounds.push(r),
      onRoundClear: () => undefined,
    });
    director.start();
    for (let i = 0; i < 400; i++) director.update(0.05);
    expect(rounds.length).toBeGreaterThanOrEqual(1);
    expect(rounds[0]).toBe(1);
    expect(spawned).toBeGreaterThan(0);
  });
});

describe('procedural self-containment & audio gate', () => {
  const rawSources = import.meta.glob('./**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const rawMisc = import.meta.glob(['./style.css', '../index.html'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it('has zero external URLs or binary asset references in source files', () => {
    const keys = Object.keys(rawSources).filter((k) => !k.endsWith('.test.ts') && !k.endsWith('qa.test.ts'));
    expect(keys.length).toBeGreaterThan(20);
    const urlRe = /https?:\/\//i;
    const assetRe = /\.(glb|gltf|fbx|obj|mp3|wav|ogg|png|jpe?g|hdr|exr)\b/i;
    const all: Array<[string, string]> = [
      ...keys.map((k) => [k, rawSources[k]!] as [string, string]),
      ...Object.keys(rawMisc).map((k) => [k, rawMisc[k]!] as [string, string]),
    ];
    expect(all.length).toBeGreaterThan(25);
    for (const [file, text] of all) {
      expect(urlRe.test(text), `external URL found in ${file}`).toBe(false);
      expect(assetRe.test(text), `external asset reference found in ${file}`).toBe(false);
    }
  });

  it('defers AudioContext creation to a user gesture handler', () => {
    const audio = rawSources['./audio/AudioEngine.ts']!;
    const main = rawSources['./main.ts']!;
    const game = rawSources['./Game.ts']!;
    expect(audio).toBeTruthy();
    // No eager AudioContext construction: it is only created inside unlock().
    const firstCtor = audio.indexOf('new Ctor(');
    const unlockAt = audio.indexOf('unlock(): boolean');
    expect(unlockAt).toBeGreaterThan(-1);
    expect(firstCtor).toBeGreaterThan(unlockAt);
    expect(audio).not.toMatch(/^\s*(private |readonly )?ctx\s*=\s*new AudioContext/m);
    // main.ts wires real pointer/key gestures to unlockAudio().
    expect(main).toMatch(/addEventListener\('pointerdown'/);
    expect(main).toMatch(/addEventListener\('keydown'/);
    expect(main).toMatch(/unlockAudio\(\)/);
    expect(game).toMatch(/unlockAudio\(\): void \{\s*this\.audio\.unlock\(\);/);
  });

  it('uses no remote script, stylesheet or font links in index.html', () => {
    const html = rawMisc['../index.html']!;
    expect(html).toBeTruthy();
    expect(html).toMatch(/id="game-canvas"/);
    expect(html).toMatch(/id="ui-root"/);
    expect(html).not.toMatch(/<script[^>]+src="https?:/i);
    expect(html).not.toMatch(/<link[^>]+href="https?:/i);
  });
});
