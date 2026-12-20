export interface RecoilStep {
  pitch: number; // radians, positive = muzzle climb
  yaw: number; // radians, positive = view turns left
  visualPitch: number;
  visualYaw: number;
}

/**
 * Deterministic recoil patterns with per-shot dispersion, a ramping climb curve,
 * and spring recovery of a portion of the recoil once the trigger is released.
 */
export class RecoilSystem {
  private shotIndex = 0;
  private idleTime = 0;
  private wasFiring = false;
  private pendingPitch = 0;
  private pendingYaw = 0;
  private accumulatedPitch = 0;
  private accumulatedYaw = 0;

  reset(): void {
    this.shotIndex = 0;
    this.idleTime = 0;
    this.wasFiring = false;
    this.pendingPitch = 0;
    this.pendingYaw = 0;
    this.accumulatedPitch = 0;
    this.accumulatedYaw = 0;
  }

  nextShot(recoilVDeg: number, recoilHDeg: number, ads: boolean, crouched: boolean, random: () => number = Math.random): RecoilStep {
    const n = this.shotIndex++;
    this.idleTime = 0;
    const adsScale = ads ? 0.8 : 1.0;
    const stanceScale = crouched ? 0.82 : 1.0;
    // Climb ramps up over the first shots, then holds a predictable plateau.
    const ramp = Math.min(1.12, 0.72 + n * 0.055);
    const pitchDeg = recoilVDeg * ramp * adsScale * stanceScale * (0.93 + random() * 0.12);
    // Figure-eight horizontal sweep with periodic hard kicks.
    const pattern =
      Math.sin(n * 0.78 + 0.35) * 0.72 +
      Math.sin(n * 0.31 + 1.7) * 0.35 +
      (n % 7 === 6 ? (n % 14 === 6 ? 1 : -1) * 0.85 : 0);
    const yawDeg = recoilHDeg * pattern * adsScale * (0.8 + random() * 0.4);

    const pitch = (pitchDeg * Math.PI) / 180;
    const yaw = (yawDeg * Math.PI) / 180;
    this.accumulatedPitch += pitch;
    this.accumulatedYaw += yaw;
    this.pendingPitch += pitch * 0.6;
    this.pendingYaw += yaw * 0.6;
    return {
      pitch,
      yaw,
      visualPitch: (pitchDeg * 1.8 * Math.PI) / 180,
      visualYaw: (yawDeg * 1.6 * Math.PI) / 180,
    };
  }

  /**
   * Recover part of the accumulated recoil when the trigger is released.
   * `apply` receives camera-relative pitch/yaw deltas in radians.
   */
  update(dt: number, firing: boolean, apply: (pitchDelta: number, yawDelta: number) => void): void {
    if (firing) {
      this.idleTime = 0;
      this.wasFiring = true;
      return;
    }
    this.idleTime += dt;
    if (this.wasFiring && this.idleTime > 0.11) {
      const recover = Math.min(1, dt * 7.5);
      const dp = this.pendingPitch * recover;
      const dy = this.pendingYaw * recover;
      this.pendingPitch -= dp;
      this.pendingYaw -= dy;
      if (Math.abs(dp) > 1e-7 || Math.abs(dy) > 1e-7) apply(-dp, -dy);
    }
    if (this.idleTime > 0.42) {
      this.shotIndex = 0;
      this.pendingPitch = 0;
      this.pendingYaw = 0;
    }
  }

  get totalPitch(): number {
    return this.accumulatedPitch;
  }

  get totalYaw(): number {
    return this.accumulatedYaw;
  }
}
