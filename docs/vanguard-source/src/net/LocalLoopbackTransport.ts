/**
 * Client-predicted command buffer + local loopback transport. The same command
 * envelope (tick, sequence, input buttons) can be serialized to JSON and sent
 * over an RTCDataChannel to remote WebRTC peers without changing gameplay code.
 */
export interface NetCommand {
  seq: number;
  tick: number;
  playerId: string;
  kind: 'input' | 'fire' | 'reload' | 'equip' | 'event';
  timeMs: number;
  payload: Record<string, number | string | boolean>;
}

export class LocalLoopbackTransport {
  private readonly queue: NetCommand[] = [];
  private nextSeq = 1;
  latencyMs = 0;
  packetsSent = 0;
  packetsReceived = 0;

  send(kind: NetCommand['kind'], tick: number, playerId: string, payload: NetCommand['payload'] = {}, nowMs = performance.now()): NetCommand {
    const cmd: NetCommand = { seq: this.nextSeq++, tick, playerId, kind, timeMs: nowMs + this.latencyMs, payload };
    this.queue.push(cmd);
    this.packetsSent++;
    return cmd;
  }

  /** Returns commands whose simulated arrival time has passed. */
  receive(nowMs = performance.now()): NetCommand[] {
    if (this.queue.length === 0) return [];
    const ready: NetCommand[] = [];
    const pending: NetCommand[] = [];
    for (const cmd of this.queue) {
      if (cmd.timeMs <= nowMs) {
        ready.push(cmd);
        this.packetsReceived++;
      } else pending.push(cmd);
    }
    this.queue.length = 0;
    for (const p of pending) this.queue.push(p);
    return ready;
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  clear(): void {
    this.queue.length = 0;
  }
}

/**
 * Loopback endpoint that records local input commands and applies predicted
 * movement locally while remote peers would consume the same command stream.
 */
export class LoopbackPeer {
  tick = 0;
  predictedX = 0;
  predictedZ = 0;
  lastAckSeq = 0;

  constructor(
    readonly playerId: string,
    readonly transport: LocalLoopbackTransport,
  ) {}

  pushInput(moveX: number, moveZ: number, yaw: number, buttons: number, dt: number): NetCommand {
    this.tick++;
    // Local prediction (simple dead-reckoning; the kinematic controller owns the real movement).
    this.predictedX += moveX * 4.9 * dt;
    this.predictedZ += moveZ * 4.9 * dt;
    return this.transport.send('input', this.tick, this.playerId, { moveX, moveZ, yaw, buttons });
  }

  drainRemote(nowMs = performance.now()): NetCommand[] {
    const incoming = this.transport.receive(nowMs).filter((c) => c.playerId !== this.playerId);
    for (const cmd of incoming) this.lastAckSeq = Math.max(this.lastAckSeq, cmd.seq);
    return incoming;
  }
}
