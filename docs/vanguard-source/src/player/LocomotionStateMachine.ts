import type { LocomotionState } from '../core/GameTypes';

/** Exact movement tuning from the design blueprint. */
export const MOVE = {
  radius: 0.38,
  standHeight: 1.8,
  standEye: 1.68,
  crouchHeight: 1.15,
  crouchEye: 1.02,
  lowHeight: 0.85,
  slideEye: 0.72,
  diveEye: 0.72,
  proneEye: 0.55,
  stepHeight: 0.42,
  maxSlopeDeg: 46,
  walkForward: 4.9,
  walkStrafe: 4.3,
  walkBack: 3.8,
  groundAccel: 52,
  friction: 14.0,
  sprintSpeed: 7.4,
  sprintForwardDot: 0.65,
  sprintOutSprint: 0.175,
  sprintOutTac: 0.25,
  tacSprintSpeed: 8.9,
  tacDuration: 2.6,
  tacRegenRate: 0.65,
  tacRechargeDelay: 1.2,
  slideImpulse: 9.8,
  slideEndSpeed: 2.6,
  slideDuration: 0.82,
  slideCancelStart: 0.15,
  slideCancelEnd: 0.65,
  diveHoldDelay: 0.3,
  diveHorizontal: 8.5,
  diveUp: 2.8,
  crouchSpeed: 2.6,
  jumpVelocity: 6.8,
  gravityAscent: 21,
  gravityDescent: 29,
  jumpBufferTime: 0.12,
  mantleDuration: 0.3,
  mantleMaxHeight: 1.45,
  headbobX: 0.012,
  headbobY: 0.016,
} as const;

export const SLIDE_DECAY = Math.log(MOVE.slideImpulse / MOVE.slideEndSpeed) / MOVE.slideDuration;

export interface MantlePlan {
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  elapsed: number;
}

/** Tracks locomotion state transitions, stamina and timed states. */
export class LocomotionStateMachine {
  state: LocomotionState = 'idle';
  tacEnergy = 1;
  tacTimeLeft = 0;
  tacDuration: number = MOVE.tacDuration;
  tacRechargeDelay = 0;
  slideTime = 0;
  slideDirX = 0;
  slideDirZ = -1;
  diveTime = 0;
  mantle: MantlePlan | null = null;
  jumpBuffer = 0;
  sprintTapTimer = 0;
  justBrokeSprintFrom: 'sprint' | 'tacSprint' | null = null;

  reset(): void {
    this.state = 'idle';
    this.tacEnergy = 1;
    this.tacTimeLeft = 0;
    this.tacRechargeDelay = 0;
    this.slideTime = 0;
    this.diveTime = 0;
    this.mantle = null;
    this.jumpBuffer = 0;
    this.sprintTapTimer = 0;
    this.justBrokeSprintFrom = null;
  }

  set(state: LocomotionState): void {
    this.state = state;
  }

  get isSliding(): boolean {
    return this.state === 'slide';
  }

  get isLowProfile(): boolean {
    return this.state === 'crouch' || this.state === 'slide' || this.state === 'dive' || this.state === 'prone';
  }

  get capsuleHeight(): number {
    switch (this.state) {
      case 'crouch': return MOVE.crouchHeight;
      case 'slide':
      case 'dive':
      case 'prone': return MOVE.lowHeight;
      default: return MOVE.standHeight;
    }
  }

  get targetEye(): number {
    switch (this.state) {
      case 'crouch': return MOVE.crouchEye;
      case 'slide': return MOVE.slideEye;
      case 'dive': return MOVE.diveEye;
      case 'prone': return MOVE.proneEye;
      default: return MOVE.standEye;
    }
  }

  startSlide(dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.slideDirX = dirX / len;
    this.slideDirZ = dirZ / len;
    this.slideTime = 0;
    this.set('slide');
  }

  startDive(dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.slideDirX = dirX / len;
    this.slideDirZ = dirZ / len;
    this.diveTime = 0;
    this.set('dive');
  }

  startMantle(plan: Omit<MantlePlan, 'elapsed'>): void {
    this.mantle = { ...plan, elapsed: 0 };
    this.set('mantle');
  }

  canStartTacSprint(): boolean {
    return this.tacEnergy > 0.18;
  }

  startTacSprint(durationMult = 1): void {
    this.tacDuration = MOVE.tacDuration * durationMult;
    this.tacTimeLeft = this.tacDuration * Math.max(0.35, this.tacEnergy);
    this.tacEnergy = Math.max(0, this.tacTimeLeft / this.tacDuration);
    this.tacRechargeDelay = MOVE.tacRechargeDelay;
    this.set('tacSprint');
  }

  endTacSprint(): void {
    if (this.tacTimeLeft > 0) {
      this.tacEnergy = Math.min(1, this.tacTimeLeft / this.tacDuration);
    }
    this.tacTimeLeft = 0;
    this.tacRechargeDelay = MOVE.tacRechargeDelay;
  }

  refillTac(): void {
    this.tacEnergy = 1;
    this.tacTimeLeft = 0;
    this.tacRechargeDelay = 0;
  }

  tickStamina(dt: number): void {
    if (this.state === 'tacSprint') {
      this.tacTimeLeft = Math.max(0, this.tacTimeLeft - dt);
      this.tacEnergy = this.tacTimeLeft / this.tacDuration;
      this.tacRechargeDelay = MOVE.tacRechargeDelay;
      return;
    }
    if (this.tacRechargeDelay > 0) {
      this.tacRechargeDelay = Math.max(0, this.tacRechargeDelay - dt);
      return;
    }
    if (this.tacEnergy < 1) {
      this.tacEnergy = Math.min(1, this.tacEnergy + (dt * MOVE.tacRegenRate) / this.tacDuration);
    }
  }
}
