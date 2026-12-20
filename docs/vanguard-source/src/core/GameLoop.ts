export type UpdateFn = (fixedDt: number) => void;
export type RenderFn = (alpha: number, realDt: number) => void;

/** Fixed 60 Hz simulation accumulator with variable-rate rendering. */
export class GameLoop {
  readonly fixedDt = 1 / 60;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private running = false;
  private readonly maxFrame = 0.1;
  private readonly maxSteps = 6;
  timeScale = 1;

  constructor(
    private readonly update: UpdateFn,
    private readonly render: RenderFn,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  /** Advance the simulation by an exact number of fixed steps (used by tests/tools). */
  step(steps = 1): void {
    for (let i = 0; i < steps; i++) this.update(this.fixedDt);
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    const realDt = Math.min((now - this.lastTime) / 1000, this.maxFrame);
    this.lastTime = now;
    this.accumulator += realDt * this.timeScale;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSteps) {
      this.update(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === this.maxSteps) this.accumulator = 0;
    this.render(this.accumulator / this.fixedDt, realDt);
    this.rafId = requestAnimationFrame(this.frame);
  };
}
