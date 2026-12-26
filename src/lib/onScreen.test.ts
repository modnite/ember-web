import { beforeEach, expect, it, vi } from 'vitest';

const { sent, on } = vi.hoisted(() => ({ sent: [] as unknown[], on: [] as ((f: { t: string }) => void)[] }));
vi.mock('./realtime', () => ({ realtime: { send: (f: unknown) => sent.push(f), on: (fn: (f: { t: string }) => void) => on.push(fn) } }));
import { watchOnScreen } from './onScreen';

let focused = true;
beforeEach(() => { sent.length = 0; vi.spyOn(document, 'hasFocus').mockImplementation(() => focused); });

it('tells the server when Hearth is in front, and again after a reconnect', () => {
  watchOnScreen();
  on.forEach((f) => f({ t: 'ready' }));
  expect(sent).toEqual([{ t: 'presence.visibility', visible: true }]);
  focused = false; // another window went in front
  window.dispatchEvent(new Event('blur'));
  window.dispatchEvent(new Event('blur'));
  expect(sent.slice(1)).toEqual([{ t: 'presence.visibility', visible: false }]);
  on.forEach((f) => f({ t: 'ready' }));
  expect(sent.slice(2)).toEqual([{ t: 'presence.visibility', visible: false }]);
});
