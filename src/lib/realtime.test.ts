import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Realtime } from './realtime';

class FakeSocket {
  static OPEN = 1; static CONNECTING = 0;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { FakeSocket.all.push(this); }
  send(t: string): void { this.sent.push(t); }
  /** Like a dead connection: closing starts, and the close event doesn't come. */
  close(): void { this.readyState = 2; }
  ready(): void { this.readyState = 1; this.hear({ t: 'ready' }); }
  hear(f: object): void { this.onmessage?.({ data: JSON.stringify(f) }); }
}

let rt: Realtime;
beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  rt = new Realtime();
  rt.start();
  FakeSocket.all[0]!.ready();
});
afterEach(() => { rt.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('leaves a dead connection behind when a message was announced', () => {
  rt.check();
  vi.advanceTimersByTime(5_000);
  expect(FakeSocket.all).toHaveLength(2);
  const got: string[] = [];
  rt.on((f) => got.push(f.t));
  FakeSocket.all[1]!.ready();
  FakeSocket.all[0]!.hear({ t: 'message' });
  expect(got).toEqual(['ready']);
  expect(rt.connected).toBe(true);
});

it('keeps a connection that answers', () => {
  rt.check();
  FakeSocket.all[0]!.hear({ t: 'pong' });
  vi.advanceTimersByTime(20_000);
  expect(FakeSocket.all).toHaveLength(1);
});

it('notices by itself within half a minute', () => {
  vi.advanceTimersByTime(30_000);
  expect(FakeSocket.all).toHaveLength(2);
});

it('checks when the page is looked at again', () => {
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(5_000);
  expect(FakeSocket.all).toHaveLength(2);
});
