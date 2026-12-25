import { describe, expect, it } from 'vitest';
import { changed, Motion } from './shareFit';

describe('what moves in a shared screen', () => {
  it('a short scroll is still a page', () => {
    const m = new Motion();
    m.note(0, false);
    expect(m.moving).toBe(false);
    for (let t = 150; t <= 750; t += 150) m.note(t, true);
    expect(m.moving).toBe(false);
    for (let t = 900; t <= 1650; t += 150) m.note(t, false);
    m.note(1800, true);
    expect(m.moving).toBe(false);
  });
  it('a video moves until it stops', () => {
    const m = new Motion();
    for (let t = 0; t <= 1500; t += 150) m.note(t, t % 300 === 0);
    expect(m.moving).toBe(true);
    m.note(2200, false);
    expect(m.moving).toBe(false);
  });
  it('a pointer is not movement', () => {
    const page = new Uint8ClampedArray(240 * 135 * 4).fill(255);
    const pointer = page.slice().fill(0, 0, 100 * 4);
    expect(changed(page, pointer, false)).toBe(false);
    expect(changed(page, page.slice().fill(0, 0, 1000 * 4), false)).toBe(true);
    expect(changed(page, page.slice().fill(0, 0, 200 * 4), true)).toBe(true);
  });
});
