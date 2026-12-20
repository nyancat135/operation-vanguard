/* Operation Nightfall multiplayer transport (1v1).

   Two ways to link two players:
   1. "cloud": PeerJS free public room service + WebRTC data channel. A short
      room code is the peer id, so the game needs no server of its own.
   2. "manual": invite-code fallback. The host copies one invite code (SDP offer
      with ICE candidates), the guest pastes it and gets a reply code to send
      back. No signaling server is needed.

   Messages are small JSON strings: { t: 'type', ... }. */
import Peer from 'peerjs';

const PREFIX = 'onf1v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FATAL_PEER_ERRORS = new Set(['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible', 'invalid-id', 'invalid-key', 'ssl-unavailable']);
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function makeRoomCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function normalizeCode(v) {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64decode(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function packSdp(kind, sdp) {
  return (kind === 'offer' ? 'NF1O.' : 'NF1A.') + b64encode(JSON.stringify({ sdp }));
}

function unpackSdp(code) {
  const raw = String(code || '').replace(/\s+/g, '');
  let kind = null;
  let body = '';
  if (raw.startsWith('NF1O.')) { kind = 'offer'; body = raw.slice(5); }
  else if (raw.startsWith('NF1A.')) { kind = 'answer'; body = raw.slice(5); }
  else return null;
  try {
    const data = JSON.parse(b64decode(body));
    if (!data || typeof data.sdp !== 'string') return null;
    return { kind, sdp: data.sdp };
  } catch (e) {
    return null;
  }
}

export class Net {
  constructor(handlers = {}) {
    this.h = handlers; // onOpen(), onMessage(msg), onClosed(info), onStatus(state, text)
    this.role = null;
    this.method = 'cloud';
    this.code = '';
    this.open = false;
    this.gen = 0;
    this.peer = null;
    this.conn = null;
    this.pc = null;
    this.dc = null;
    this._sendRaw = null;
  }

  _closeOld() {
    const peer = this.peer;
    const conn = this.conn;
    const pc = this.pc;
    const dc = this.dc;
    this.peer = null;
    this.conn = null;
    this.pc = null;
    this.dc = null;
    this._sendRaw = null;
    this.open = false;
    try { if (dc) dc.close(); } catch (e) { /* ignore */ }
    try { if (conn) conn.close(); } catch (e) { /* ignore */ }
    try { if (peer) peer.destroy(); } catch (e) { /* ignore */ }
    try { if (pc) pc.close(); } catch (e) { /* ignore */ }
  }

  dispose(notify = true) {
    if (notify && this.open && this._sendRaw) {
      try { this._sendRaw(JSON.stringify({ t: 'bye' })); } catch (e) { /* ignore */ }
    }
    this.gen += 1;
    this._closeOld();
  }

  send(msg) {
    if (!this.open || !this._sendRaw) return false;
    try { return this._sendRaw(JSON.stringify(msg)); } catch (e) { return false; }
  }

  _data(gen, raw) {
    if (gen !== this.gen) return;
    let msg = raw;
    if (typeof raw === 'string') {
      try { msg = JSON.parse(raw); } catch (e) { return; }
    }
    if (msg && typeof msg === 'object' && this.h.onMessage) this.h.onMessage(msg);
  }

  _opened(gen) {
    if (gen !== this.gen || this.open) return;
    this.open = true;
    if (this.h.onOpen) this.h.onOpen();
  }

  _lost(gen, reason) {
    if (gen !== this.gen || !this.open) return;
    this.open = false;
    if (this.h.onClosed) this.h.onClosed({ reason });
  }

  _status(gen, state, text = '') {
    if (gen !== this.gen) return;
    if (this.h.onStatus) this.h.onStatus(state, text);
  }

  /* ---------------- Cloud rooms (PeerJS public service) ---------------- */

  host(code) {
    this._closeOld();
    const gen = ++this.gen;
    this.role = 'host';
    this.method = 'cloud';
    this.code = normalizeCode(code) || makeRoomCode();
    this._hostCloud(gen, 0);
  }

  _hostCloud(gen, retries) {
    if (gen !== this.gen) return;
    const code = this.code;
    let peer;
    try {
      peer = new Peer(PREFIX + code, { debug: 0 });
    } catch (e) {
      this._status(gen, 'blocked', 'Room service not reachable.');
      return;
    }
    this.peer = peer;
    peer.on('open', () => {
      if (gen !== this.gen) return;
      this._status(gen, 'hosting', this.code);
    });
    peer.on('connection', (conn) => {
      if (gen !== this.gen) { try { conn.close(); } catch (e) { /* ignore */ } return; }
      if (this.conn && this.conn.open) { try { conn.close(); } catch (e) { /* ignore */ } return; }
      this._bindCloudConn(gen, conn);
    });
    peer.on('disconnected', () => {
      if (gen !== this.gen) return;
      // Keep the room alive: the signaling link reconnects, the data link stays up.
      try { peer.reconnect(); } catch (e) { /* ignore */ }
      this._status(gen, 'reconnecting', this.code);
    });
    peer.on('error', (err) => {
      if (gen !== this.gen) return;
      const type = err && err.type;
      if (type === 'unavailable-id') {
        if (retries < 6) {
          try { peer.destroy(); } catch (e) { /* ignore */ }
          // Keep the same code for the first retries (reconnect needs the same code).
          if (retries >= 3) this.code = makeRoomCode();
          setTimeout(() => { if (gen === this.gen) this._hostCloud(gen, retries + 1); }, 500);
        } else {
          this._status(gen, 'blocked', 'Room code busy.');
        }
        return;
      }
      if (FATAL_PEER_ERRORS.has(type)) {
        this._status(gen, 'blocked', 'Room service not reachable.');
        return;
      }
      if (!this.open && type) this._status(gen, 'error', String(type));
    });
  }

  join(code) {
    this._closeOld();
    const gen = ++this.gen;
    this.role = 'guest';
    this.method = 'cloud';
    this.code = normalizeCode(code);
    let peer;
    try {
      peer = new Peer(undefined, { debug: 0 });
    } catch (e) {
      this._status(gen, 'blocked', 'Room service not reachable.');
      return;
    }
    this.peer = peer;
    peer.on('open', () => {
      if (gen !== this.gen) return;
      this._status(gen, 'joining', this.code);
      const conn = peer.connect(PREFIX + this.code, { reliable: true });
      this._bindCloudConn(gen, conn);
    });
    peer.on('error', (err) => {
      if (gen !== this.gen) return;
      const type = err && err.type;
      if (type === 'peer-unavailable') {
        if (this.open) this._lost(gen, 'closed');
        else this._status(gen, 'notfound', this.code);
        return;
      }
      if (FATAL_PEER_ERRORS.has(type)) this._status(gen, 'blocked', 'Room service not reachable.');
    });
  }

  _bindCloudConn(gen, conn) {
    this.conn = conn;
    conn.on('open', () => {
      if (gen !== this.gen) return;
      this._sendRaw = (s) => {
        if (conn.open) { conn.send(s); return true; }
        return false;
      };
      this._opened(gen);
    });
    conn.on('data', (d) => this._data(gen, d));
    conn.on('close', () => {
      if (gen !== this.gen) return;
      if (this.open) this._lost(gen, 'closed');
      else if (this.role === 'guest') this._status(gen, 'notfound', this.code);
    });
    conn.on('error', () => {
      if (gen !== this.gen) return;
      if (this.open) this._lost(gen, 'error');
    });
  }

  /* ---------------- Invite-code fallback (no signaling server) ---------------- */

  _waitIce(gen, pc) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') { resolve(); return; }
      let done = false;
      let timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        pc.removeEventListener('icegatheringstatechange', onState);
        clearTimeout(timer);
        resolve();
      };
      const onState = () => {
        if (gen !== this.gen || pc.iceGatheringState === 'complete') finish();
      };
      timer = setTimeout(finish, 4000);
      pc.addEventListener('icegatheringstatechange', onState);
    });
  }

  _wirePc(gen, pc) {
    pc.onconnectionstatechange = () => {
      if (gen !== this.gen) return;
      const st = pc.connectionState;
      if (st === 'connected') this._status(gen, 'linked', '');
      else if (st === 'disconnected') this._status(gen, 'weak', '');
      else if (st === 'failed') {
        if (this.open) this._lost(gen, 'failed');
        else this._status(gen, 'failed', 'Could not connect. Check both codes and try again.');
      }
    };
  }

  _bindDc(gen, dc) {
    this.dc = dc;
    dc.onopen = () => {
      if (gen !== this.gen) return;
      this._sendRaw = (s) => {
        if (dc.readyState === 'open') { dc.send(s); return true; }
        return false;
      };
      this._opened(gen);
    };
    dc.onmessage = (e) => this._data(gen, e.data);
    dc.onclose = () => { if (gen === this.gen && this.open) this._lost(gen, 'closed'); };
    dc.onerror = () => { if (gen === this.gen && this.open) this._lost(gen, 'error'); };
  }

  /* Host step 1: make the invite code to send to the guest. */
  async manualHost() {
    this._closeOld();
    const gen = ++this.gen;
    this.role = 'host';
    this.method = 'manual';
    this.code = makeRoomCode();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this._wirePc(gen, pc);
    const dc = pc.createDataChannel('nightfall', { ordered: true });
    this._bindDc(gen, dc);
    const offer = await pc.createOffer();
    if (gen !== this.gen) return null;
    await pc.setLocalDescription(offer);
    await this._waitIce(gen, pc);
    if (gen !== this.gen || !pc.localDescription) return null;
    return packSdp('offer', pc.localDescription.sdp);
  }

  /* Host step 2: paste the reply code from the guest. */
  async manualHostAccept(replyCode) {
    const gen = this.gen;
    const data = unpackSdp(replyCode);
    if (!data || data.kind !== 'answer') throw new Error('BAD REPLY CODE');
    if (!this.pc) throw new Error('NO INVITE CODE');
    await this.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
    if (gen !== this.gen) return;
    this._status(gen, 'connecting', '');
  }

  /* Guest: paste the invite code from the host and get the reply code. */
  async manualGuestAnswer(offerCode) {
    this._closeOld();
    const gen = ++this.gen;
    this.role = 'guest';
    this.method = 'manual';
    this.code = '';
    const data = unpackSdp(offerCode);
    if (!data || data.kind !== 'offer') {
      this.gen += 1;
      this._status(gen, 'error', 'That is not a valid invite code.');
      return null;
    }
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this._wirePc(gen, pc);
    pc.ondatachannel = (e) => { if (gen === this.gen) this._bindDc(gen, e.channel); };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      const answer = await pc.createAnswer();
      if (gen !== this.gen) return null;
      await pc.setLocalDescription(answer);
      await this._waitIce(gen, pc);
      if (gen !== this.gen || !pc.localDescription) return null;
      return packSdp('answer', pc.localDescription.sdp);
    } catch (e) {
      if (gen === this.gen) this._status(gen, 'error', 'Could not read that invite code.');
      return null;
    }
  }
}
