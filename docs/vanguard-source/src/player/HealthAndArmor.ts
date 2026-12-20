export interface DamageResult {
  actual: number;
  armorAbsorbed: number;
  armorHit: boolean;
  killed: boolean;
}

/** 100 HP + optional armor plates, delayed regeneration and flinch accumulation. */
export class HealthAndArmor {
  maxHp = 100;
  hp = 100;
  armor = 0;
  maxArmor = 50;
  regenDelay = 4.5;
  regenRate = 36;
  timeSinceDamage = 99;
  flinch = 0;
  spawnProtection = 0;
  private regenEnabled = true;

  reset(options: { maxHp?: number; armor?: number; regenDelay?: number } = {}): void {
    this.maxHp = options.maxHp ?? 100;
    this.hp = this.maxHp;
    this.maxArmor = 50;
    this.armor = options.armor ?? 0;
    this.regenDelay = options.regenDelay ?? 4.5;
    this.timeSinceDamage = 99;
    this.flinch = 0;
    this.spawnProtection = 0;
    this.regenEnabled = true;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  get hpFraction(): number {
    return this.maxHp > 0 ? this.hp / this.maxHp : 0;
  }

  damage(amount: number, ignoreProtection = false): DamageResult {
    if (this.hp <= 0) return { actual: 0, armorAbsorbed: 0, armorHit: false, killed: true };
    if (this.spawnProtection > 0 && !ignoreProtection) return { actual: 0, armorAbsorbed: 0, armorHit: false, killed: false };
    let remaining = Math.max(0, amount);
    let armorAbsorbed = 0;
    if (this.armor > 0 && remaining > 0) {
      armorAbsorbed = Math.min(this.armor, remaining * 0.55);
      this.armor -= armorAbsorbed;
      remaining -= armorAbsorbed;
    }
    const before = this.hp;
    this.hp = Math.max(0, this.hp - remaining);
    const actual = before - this.hp;
    this.timeSinceDamage = 0;
    this.flinch = Math.min(1.2, this.flinch + (actual + armorAbsorbed) / 55);
    return { actual, armorAbsorbed, armorHit: armorAbsorbed > 0.5, killed: this.hp <= 0 };
  }

  update(dt: number): void {
    this.timeSinceDamage += dt;
    if (this.spawnProtection > 0) this.spawnProtection = Math.max(0, this.spawnProtection - dt);
    if (this.flinch > 0) this.flinch = Math.max(0, this.flinch - dt * 4.2);
    if (this.regenEnabled && this.timeSinceDamage >= this.regenDelay && this.hp > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + this.regenRate * dt);
    }
  }

  instantRegen(): void {
    if (this.hp > 0) this.timeSinceDamage = Math.max(this.timeSinceDamage, this.regenDelay);
  }

  heal(amount: number): void {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  fullHeal(): void {
    this.hp = this.maxHp;
    this.timeSinceDamage = this.regenDelay;
  }

  setMaxHp(maxHp: number, refill = true): void {
    this.maxHp = maxHp;
    if (refill) this.hp = maxHp;
    else this.hp = Math.min(this.hp, maxHp);
  }

  setArmor(amount: number): void {
    this.armor = Math.max(0, Math.min(this.maxArmor, amount));
  }

  refillArmor(): void {
    this.armor = this.maxArmor;
  }

  setRegenEnabled(enabled: boolean): void {
    this.regenEnabled = enabled;
  }

  getRegenEnabled(): boolean {
    return this.regenEnabled;
  }
}
