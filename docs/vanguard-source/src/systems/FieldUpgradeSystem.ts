import { FIELD_UPGRADES, getFieldUpgrade, type FieldUpgradeId } from './PerkSystem';

/**
 * Tracks the selected field upgrade's charge and active timers.
 * Deployable effects (trophy, munitions box, insertion beacon) are spawned by
 * the match controller when `use()` returns their id.
 */
export class FieldUpgradeSystem {
  selected: FieldUpgradeId = 'dead_silence';
  charge = 0.5;
  deadSilenceRemaining = 0;
  rechargeMult = 1;
  private lastReadyState = false;

  reset(selected: FieldUpgradeId, startCharge = 0.5): void {
    this.selected = getFieldUpgrade(selected)?.id ?? 'dead_silence';
    this.charge = Math.min(1, Math.max(0.25, startCharge));
    this.deadSilenceRemaining = 0;
    this.lastReadyState = this.charge >= 1;
  }

  get def() {
    return getFieldUpgrade(this.selected) ?? FIELD_UPGRADES[0]!;
  }

  get isReady(): boolean {
    return this.charge >= 1;
  }

  get deadSilenceActive(): boolean {
    return this.deadSilenceRemaining > 0 && this.selected === 'dead_silence';
  }

  update(dt: number): void {
    if (this.charge < 1) {
      this.charge = Math.min(1, this.charge + (dt * this.rechargeMult) / this.def.rechargeSeconds);
    }
    if (this.deadSilenceRemaining > 0) {
      this.deadSilenceRemaining = Math.max(0, this.deadSilenceRemaining - dt);
    }
    this.lastReadyState = this.charge >= 1;
  }

  /** Adds charge from kills; refreshes Dead Silence duration while it is active. */
  onKill(): void {
    this.charge = Math.min(1, this.charge + 0.115);
    if (this.deadSilenceRemaining > 0) this.deadSilenceRemaining = Math.max(this.deadSilenceRemaining, 15);
  }

  /** Consume a full charge. Returns the upgrade id to deploy, or null if not ready. */
  use(): FieldUpgradeId | null {
    if (this.charge < 1) return null;
    this.charge = 0;
    if (this.selected === 'dead_silence') this.deadSilenceRemaining = 15;
    return this.selected;
  }

  /** Called by the controller when a kill happens to see if Dead Silence refreshed. */
  refreshDeadSilence(): void {
    if (this.deadSilenceRemaining > 0) this.deadSilenceRemaining = 15;
  }

  get readyPulse(): boolean {
    return this.isReady && !this.lastReadyState;
  }
}
