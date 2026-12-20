/** Fixed-capacity generic object pool. Never allocates after construction. */
export class ObjectPool<T> {
  private readonly items: T[] = [];
  private readonly inUse: boolean[] = [];
  private cursor = 0;

  constructor(
    readonly capacity: number,
    private readonly factory: (index: number) => T,
    private readonly reset?: (item: T) => void,
  ) {
    for (let i = 0; i < capacity; i++) {
      this.items.push(factory(i));
      this.inUse.push(false);
    }
  }

  /** Acquire a free item, or recycle the oldest slot when the pool is full. */
  acquire(): T {
    for (let i = 0; i < this.capacity; i++) {
      const idx = (this.cursor + i) % this.capacity;
      if (!this.inUse[idx]) {
        this.cursor = (idx + 1) % this.capacity;
        this.inUse[idx] = true;
        return this.items[idx]!;
      }
    }
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    const item = this.items[idx]!;
    this.reset?.(item);
    return item;
  }

  release(item: T): void {
    const idx = this.items.indexOf(item);
    if (idx >= 0) {
      this.inUse[idx] = false;
      this.reset?.(item);
    }
  }

  releaseAt(index: number): void {
    if (index >= 0 && index < this.capacity) {
      this.inUse[index] = false;
      this.reset?.(this.items[index]!);
    }
  }

  get(index: number): T {
    return this.items[index]!;
  }

  isInUse(index: number): boolean {
    return this.inUse[index] ?? false;
  }

  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.inUse[i]) n++;
    return n;
  }

  forEachActive(fn: (item: T, index: number) => void): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.inUse[i]) fn(this.items[i]!, i);
    }
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.inUse[i] = false;
      this.reset?.(this.items[i]!);
    }
    this.cursor = 0;
  }
}
