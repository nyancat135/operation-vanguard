export interface ZombieDirectorHost {
  spawnZombie(round: number): void;
  getAliveZombies(): number;
  onRoundStart(round: number): void;
  onRoundClear(round: number, bonus: number): void;
}

/**
 * Round-based horde pacing: controls zombie budget per round, alive cap and
 * spawn cadence, inter-round breaks and scaling health/speed through the round
 * number passed to the spawn callback.
 */
export class ZombieDirector {
  round = 1;
  state: 'break' | 'active' | 'ended' = 'break';
  breakTimer = 4.2;
  spawnsRemaining = 0;
  spawnTimer = 0;
  roundTotal = 0;
  private aliveCap = 14;
  private spawnInterval = 1.2;
  private breakDuration = 5.0;

  constructor(private readonly host: ZombieDirectorHost) {}

  start(): void {
    this.round = 1;
    this.state = 'break';
    this.breakTimer = 4.2;
    this.roundTotal = 0;
    this.spawnsRemaining = 0;
    this.spawnTimer = 0;
  }

  end(): void {
    this.state = 'ended';
    this.spawnsRemaining = 0;
  }

  get zombiesLeft(): number {
    if (this.state === 'ended') return 0;
    return this.spawnsRemaining + this.host.getAliveZombies();
  }

  get inBreak(): boolean {
    return this.state === 'break';
  }

  private beginRound(): void {
    const r = this.round;
    this.roundTotal = Math.min(70, 6 + (r - 1) * 3);
    this.spawnsRemaining = this.roundTotal;
    this.aliveCap = Math.min(24, 7 + r * 2);
    this.spawnInterval = Math.max(0.24, 1.2 - (r - 1) * 0.055);
    this.spawnTimer = 0.15;
    this.state = 'active';
    this.host.onRoundStart(r);
  }

  update(dt: number): void {
    if (this.state === 'ended') return;
    if (this.state === 'break') {
      this.breakTimer -= dt;
      if (this.breakTimer <= 0) this.beginRound();
      return;
    }
    const alive = this.host.getAliveZombies();
    if (this.spawnsRemaining > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && alive < this.aliveCap) {
        this.host.spawnZombie(this.round);
        this.spawnsRemaining--;
        this.spawnTimer = this.spawnInterval * (0.72 + Math.random() * 0.5);
      }
    } else if (alive === 0) {
      const bonus = 100 * this.round;
      this.host.onRoundClear(this.round, bonus);
      this.round++;
      this.state = 'break';
      this.breakTimer = this.breakDuration;
      this.breakDuration = Math.min(7, this.breakDuration + 0.15);
    }
  }
}
