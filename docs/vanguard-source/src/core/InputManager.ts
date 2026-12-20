export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'reload'
  | 'use'
  | 'lethal'
  | 'tactical'
  | 'fieldUpgrade'
  | 'streak1'
  | 'streak2'
  | 'streak3'
  | 'streak4'
  | 'swap'
  | 'fireMode'
  | 'scoreboard'
  | 'fire'
  | 'ads'
  | 'pause';

export const DEFAULT_BINDINGS: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  reload: 'KeyR',
  use: 'KeyE',
  lethal: 'KeyG',
  tactical: 'KeyQ',
  fieldUpgrade: 'KeyX',
  streak1: 'Digit1',
  streak2: 'Digit2',
  streak3: 'Digit3',
  streak4: 'Digit4',
  swap: 'KeyV',
  fireMode: 'KeyB',
  scoreboard: 'Tab',
  fire: 'Mouse0',
  ads: 'Mouse2',
  pause: 'Escape',
};

export const REBINDABLE_ACTIONS: Action[] = [
  'forward', 'back', 'left', 'right', 'jump', 'sprint', 'crouch', 'reload', 'use',
  'lethal', 'tactical', 'fieldUpgrade', 'streak1', 'streak2', 'streak3', 'streak4', 'swap', 'fireMode',
];

const KEY_LABELS: Record<string, string> = {
  Space: 'SPACE', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
  Mouse0: 'LMB', Mouse2: 'RMB', Tab: 'TAB', Escape: 'ESC', KeyW: 'W', KeyA: 'A', KeyS: 'S', KeyD: 'D',
  KeyC: 'C', KeyR: 'R', KeyE: 'E', KeyG: 'G', KeyQ: 'Q', KeyX: 'X', KeyV: 'V', KeyB: 'B',
  Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4',
};

export function keyLabel(code: string): string {
  return KEY_LABELS[code] ?? code.replace('Key', '').replace('Digit', '');
}

/** Keyboard + pointer-lock mouse input with rebindable actions and edge detection. */
export class InputManager {
  private readonly bindings: Record<Action, string> = { ...DEFAULT_BINDINGS };
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly released = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private locked = false;
  private listening = false;
  private onLockChangeCb: ((locked: boolean) => void) | null = null;
  private onAnyKeyCb: ((code: string) => void) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  attach(): void {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('mousemove', this.handleMouseMove);
    document.addEventListener('mousedown', this.handleMouseDown);
    document.addEventListener('mouseup', this.handleMouseUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('contextmenu', this.handleContextMenu);
  }

  detach(): void {
    if (!this.listening) return;
    this.listening = false;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('mousemove', this.handleMouseMove);
    document.removeEventListener('mousedown', this.handleMouseDown);
    document.removeEventListener('mouseup', this.handleMouseUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('contextmenu', this.handleContextMenu);
  }

  onLockChange(cb: (locked: boolean) => void): void {
    this.onLockChangeCb = cb;
  }

  onAnyKey(cb: ((code: string) => void) | null): void {
    this.onAnyKeyCb = cb;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  requestPointerLock(): void {
    try {
      const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    } catch {
      // Pointer lock can be rejected when not triggered by a user gesture.
    }
  }

  releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  private handlePointerLockChange = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    if (!this.locked) {
      this.down.clear();
      this.pressed.clear();
      this.released.clear();
    }
    this.onLockChangeCb?.(this.locked);
  };

  private handleContextMenu = (e: Event): void => {
    if (this.locked) e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.onAnyKeyCb) {
      this.onAnyKeyCb(e.code);
      return;
    }
    if (e.code === 'Tab' || e.code === 'Space') {
      if (this.locked) e.preventDefault();
    }
    if (e.repeat) return;
    if (!this.locked) return;
    this.down.add(e.code);
    this.pressed.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (!this.down.has(e.code)) return;
    this.down.delete(e.code);
    this.released.add(e.code);
  };

  private handleBlur = (): void => {
    this.down.clear();
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    // Clamp extreme browser pointer-lock spikes.
    this.mouseDX += Math.max(-250, Math.min(250, e.movementX));
    this.mouseDY += Math.max(-250, Math.min(250, e.movementY));
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.locked) return;
    const code = `Mouse${e.button}`;
    this.down.add(code);
    this.pressed.add(code);
  };

  private handleMouseUp = (e: MouseEvent): void => {
    const code = `Mouse${e.button}`;
    if (!this.down.has(code)) return;
    this.down.delete(code);
    this.released.add(code);
  };

  private codeFor(action: Action): string {
    return this.bindings[action];
  }

  isDown(action: Action): boolean {
    return this.down.has(this.codeFor(action));
  }

  wasPressed(action: Action): boolean {
    return this.pressed.has(this.codeFor(action));
  }

  consumePressed(action: Action): boolean {
    const code = this.codeFor(action);
    if (!this.pressed.has(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  wasReleased(action: Action): boolean {
    return this.released.has(this.codeFor(action));
  }

  consumeMouseDelta(): { dx: number; dy: number } {
    const dx = this.mouseDX;
    const dy = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  }

  /** Call once after every fixed simulation tick. */
  endTick(): void {
    this.pressed.clear();
    this.released.clear();
  }

  clearState(): void {
    this.down.clear();
    this.pressed.clear();
    this.released.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  rebind(action: Action, code: string): void {
    // Swap if another action already uses this key.
    for (const key of Object.keys(this.bindings) as Action[]) {
      if (key !== action && this.bindings[key] === code) this.bindings[key] = this.bindings[action];
    }
    this.bindings[action] = code;
  }

  getBinding(action: Action): string {
    return this.bindings[action];
  }

  getBindings(): Record<Action, string> {
    return { ...this.bindings };
  }

  setBindings(partial: Partial<Record<Action, string>>): void {
    for (const key of Object.keys(partial) as Action[]) {
      const code = partial[key];
      if (code) this.bindings[key] = code;
    }
  }

  resetBindings(): void {
    Object.assign(this.bindings, DEFAULT_BINDINGS);
  }
}
