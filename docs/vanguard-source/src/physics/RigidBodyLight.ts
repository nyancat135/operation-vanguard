import * as THREE from 'three';
import type { CollisionWorld } from './CollisionWorld';

/** Lightweight Euler rigid body for grenades, brass shells, thrown knives and ragdoll segments. */
export class RigidBodyLight {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly angVel = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  radius = 0.08;
  restitution = 0.35;
  friction = 0.18;
  gravityScale = 1;
  active = true;
  age = 0;
  lastImpactSpeed = 0;

  constructor(radius = 0.08, restitution = 0.35, friction = 0.18) {
    this.radius = radius;
    this.restitution = restitution;
    this.friction = friction;
  }

  launch(pos: THREE.Vector3, vel: THREE.Vector3): void {
    this.pos.copy(pos);
    this.vel.copy(vel);
    this.active = true;
    this.age = 0;
    this.lastImpactSpeed = 0;
  }

  step(dt: number, world: CollisionWorld): number {
    if (!this.active) return 0;
    this.age += dt;
    this.vel.y -= 9.81 * this.gravityScale * dt;
    const drag = Math.exp(-0.08 * dt);
    this.vel.multiplyScalar(drag);
    this.pos.addScaledVector(this.vel, dt);
    this.lastImpactSpeed = world.collideSphere(this.pos, this.radius, this.vel, this.restitution, this.friction);
    if (this.angVel.lengthSq() > 1e-6) {
      const angle = this.angVel.length() * dt;
      const axis = this.angVel.clone().normalize();
      const dq = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      this.quat.premultiply(dq).normalize();
    }
    return this.lastImpactSpeed;
  }
}
