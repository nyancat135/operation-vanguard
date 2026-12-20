import * as THREE from 'three';
import type { CollisionWorld } from '../physics/CollisionWorld';
import type { AudioEngine } from './AudioEngine';

/**
 * Creates an HRTF spatial input chain: [input lowpass] -> PannerNode -> sfx bus.
 * Occlusion between source and listener lowers the cutoff to 850Hz so shots and
 * footsteps behind concrete sound authentically muffled.
 */
export function createSpatialInput(
  engine: AudioEngine,
  position: THREE.Vector3,
  occluded: boolean,
  maxDistance = 75,
): AudioNode | null {
  const ctx = engine.ctx;
  const sfx = engine.sfx;
  if (!ctx || !sfx) return null;
  const panner = ctx.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = 2.6;
  panner.maxDistance = maxDistance;
  panner.rolloffFactor = 1.2;
  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = occluded ? 850 : 20000;
  filter.Q.value = 0.4;
  filter.connect(panner);
  panner.connect(sfx);
  return filter;
}

/** True when static world geometry blocks the line between listener and source. */
export function isOccluded(world: CollisionWorld, listener: THREE.Vector3, source: THREE.Vector3): boolean {
  const dir = new THREE.Vector3().subVectors(source, listener);
  const dist = dir.length();
  if (dist < 0.6) return false;
  dir.divideScalar(dist);
  const hit = world.raycast(listener, dir, dist - 0.35);
  return hit !== null;
}

/** Cheap distance attenuation for non-panner fallback paths. */
export function distanceGain(dist: number, ref = 4, max = 70): number {
  return Math.max(0, Math.min(1, 1 - (dist - ref) / Math.max(0.1, max - ref)));
}
