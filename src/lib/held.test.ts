import { describe, expect, it } from 'vitest';
import type { Message } from './types';
import { added, at, changed, closed, KEEP, toNewest, withNewer, withNewest, withOlder, type Held } from './held';

const some = (from: number, to: number): Message[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: `m${from + i}`, roomId: 'r', userId: 'u', body: '', createdAt: from + i, attachments: [], reactions: [] }) as unknown as Message);
const span = (h: Held): number[] => [h.shown[0]!.createdAt, h.shown.at(-1)!.createdAt, h.shown.length];

/** The same cases as reading.rs on the desktop and HeldTest on Android. */
describe('a chat is held in part', () => {
  it('lets go of the newest while scrolling up, and of the oldest on the way back', () => {
    let h: Held = { shown: some(951, 1000), start: false };
    for (let top = 951; top > 1; top -= 50) {
      h = withOlder(h, some(top - 50, top - 1), top > 51);
      expect(h.shown.length).toBeLessThanOrEqual(KEEP);
      expect(h.shown[0]!.createdAt).toBe(top - 50);
    }
    expect(h.start).toBe(true);
    h = added(h, some(1001, 1001)[0]!);
    expect(span(h)).toEqual([1, 200, 200]);
    for (let end = 200; h.newest; end += 50) {
      h = withNewer(h, some(end + 1, end + 50), true);
      expect(h.shown.length).toBeLessThanOrEqual(KEEP);
      expect(h.shown.every((m, i) => i === 0 || m.createdAt === h.shown[i - 1]!.createdAt + 1)).toBe(true);
    }
    expect(span(h)).toEqual([802, 1001, 200]);
    expect(h.start).toBe(false);
  });

  it('keeps a short chat whole', () => {
    const h = withOlder({ shown: some(51, 100), start: false }, some(1, 50), false);
    expect(h.start && !h.newest).toBe(true);
    expect(span(h)).toEqual([1, 100, 100]);
    expect(span(closed(h))).toEqual([51, 100, 50]);
  });

  it('goes to a message', () => {
    const h = at({ shown: some(951, 1000), start: false }, some(1, 40), false, true);
    expect(h.start && !!h.newest).toBe(true);
    expect(span(at(h, some(930, 979), true, true))).toEqual([930, 1000, 71]);
    expect(span(toNewest(h))).toEqual([951, 1000, 50]);
  });

  it('keeps the reader in place when too much was missed, and nobody else', () => {
    const h = added({ shown: some(1, 100), start: true }, some(200, 200)[0]!);
    const read = withNewest(h, some(151, 200), true, true);
    expect(span(read)).toEqual([1, 100, 100]);
    expect(span(toNewest(read))).toEqual([151, 200, 50]);
    expect(span(withNewest(h, some(151, 200), true, false))).toEqual([151, 200, 50]);
    expect(span(withNewest({ shown: some(1, 100), start: true }, some(71, 120), true, true))).toEqual([1, 120, 120]);
  });

  it('changes a message in either stretch, and adds none', () => {
    const h = at({ shown: some(90, 100), start: false }, some(1, 10), false, true);
    const x = (m: Message): Message => ({ ...m, body: 'x' });
    expect(changed(h, 'm5', x).shown[4]!.body).toBe('x');
    expect(changed(h, 'm95', x).newest![5]!.body).toBe('x');
    expect(changed(h, 'm50', x)).toEqual(h);
  });
});
