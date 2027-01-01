import { canSealCalls } from './callKey';
import { deviceId } from './device';

export type Frame = { t: string } & Record<string, unknown>;
type Listener = (frame: Frame) => void;
type StateListener = (connected: boolean) => void;

/**
 * The one WebSocket to the Hearth server (`/ws`). It reconnects by itself with a growing pause, tells the app when it is up or down, and hands
 * every frame to the listeners. A phone that wakes up (visibilitychange, online) reconnects at once instead of waiting out the pause: browsers
 * on iOS suspend sockets of pages in the background, so this is what keeps a chat current after switching apps.
 */
export class Realtime {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private stateListeners = new Set<StateListener>();
  private retry = 0;
  private timer: number | null = null;
  /** When the current socket attempt started, so a stuck CONNECTING can be abandoned. */
  private openedAt = 0;
  private wanted = false;
  private pingTimer: number | null = null;
  private checkTimer: number | null = null;
  /** Counts what came in, so a check can tell whether anything did. */
  private heard = 0;
  connected = false;

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onState(fn: StateListener): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  start(): void {
    this.wanted = true;
    this.open();
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    window.addEventListener('pageshow', this.wake);
  }

  stop(): void {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    window.removeEventListener('pageshow', this.wake);
    if (this.timer !== null) window.clearTimeout(this.timer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    if (this.checkTimer !== null) window.clearTimeout(this.checkTimer);
    this.timer = this.pingTimer = this.checkTimer = null;
    this.ws?.close();
    this.ws = null;
    this.set(false);
  }

  send(frame: Frame): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(frame));
  }

  private wake = (): void => {
    if (!this.wanted || document.visibilityState === 'hidden') return;
    if (this.ws?.readyState === WebSocket.OPEN) return this.check();
    // A socket parked in CONNECTING is the one state that never recovers on its own: the browser
    // gave up on the handshake but never fired close, so open() would keep declining to make a new
    // one and the app would sit on "Connecting" until it was force-closed. If the attempt is stale,
    // throw it away and start a fresh one.
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING && Date.now() - this.openedAt > 3000) {
      try {
        this.ws.close();
      } catch {
        /* already gone */
      }
      this.ws = null;
    }
    this.retry = 0;
    this.open();
  };

  /**
   * Is a connection that looks open still carrying anything? After a sleep or a change of network it can be dead without the browser
   * noticing for minutes, and messages then show long after their notification (push has a connection of its own). The server answers a
   * ping at once; without an answer the connection is left behind and a new one opened.
   */
  check(): void {
    const ws = this.ws;
    if (!this.wanted || this.checkTimer !== null) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) return this.open();
    const before = this.heard;
    this.send({ t: 'ping' });
    this.checkTimer = window.setTimeout(() => {
      this.checkTimer = null;
      if (this.ws !== ws || this.heard !== before) return;
      // close() on a dead connection waits for an answer that never comes, so don't wait for its close event.
      this.ws = null;
      ws.close();
      this.set(false);
      this.retry = 0;
      this.open();
    }, ANSWER_MS);
  }

  private set(v: boolean): void {
    if (this.connected === v) return;
    this.connected = v;
    for (const fn of this.stateListeners) fn(v);
  }

  private open(): void {
    if (!this.wanted) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${location.host}/ws?device=${encodeURIComponent(deviceId())}${canSealCalls() ? '&callKeys=1' : ''}`);
    this.ws = ws;
    this.openedAt = Date.now();
    // A handshake that never completes must not hang the app: give up and let the retry take over.
    window.setTimeout(() => {
      if (this.ws === ws && ws.readyState === WebSocket.CONNECTING) ws.close();
    }, HANDSHAKE_MS);
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.heard++;
      let frame: Frame;
      try {
        frame = JSON.parse(String(e.data)) as Frame;
      } catch {
        return;
      }
      if (frame.t === 'ready') {
        this.retry = 0;
        this.set(true);
      }
      for (const fn of this.listeners) fn(frame);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.set(false);
      if (!this.wanted) return;
      const wait = Math.min(15_000, 600 * 2 ** this.retry++);
      this.timer = window.setTimeout(() => this.open(), wait);
    };
    ws.onerror = () => ws.close();
    // A socket that stalls without closing (a phone changing networks) is noticed by a ping the server answers.
    if (this.pingTimer === null) this.pingTimer = window.setInterval(() => { if (this.ws?.readyState === WebSocket.OPEN) this.check(); }, 25_000);
  }
}

/** How long the server may take to answer a ping. */
const ANSWER_MS = 5_000;
/** How long a new connection may take to open. On a busy server 3 seconds was too short: it was given up and tried again, over and over. */
const HANDSHAKE_MS = 10_000;

export const realtime = new Realtime();
