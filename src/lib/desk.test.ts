import { describe, expect, it } from 'vitest';
import { fit, front, LIST, place, type Win } from './desk';

const big = { w: 1600, h: 900 };
const small = { w: 1000, h: 640 };
const win = (p: Partial<Win>): Win => ({ id: 'a', x: 0, y: 0, w: 500, h: 500, z: 1, min: false, max: false, ...p });

describe('windows on the page', () => {
  it('puts the first chat beside the list and the second beside the first when both fit', () => {
    const list = place(LIST, [], big);
    const a = place('a', [list], big);
    const b = place('b', [list, a], big);
    expect(a.x).toBeGreaterThanOrEqual(list.x + list.w);
    expect(b.x).toBeGreaterThanOrEqual(a.x + a.w);
    expect(b.x + b.w).toBeLessThanOrEqual(big.w);
  });
  it('never opens a window exactly on another, and keeps every title bar on the page', () => {
    const wins = [place(LIST, [], small)];
    for (const id of ['a', 'b', 'c', 'd']) wins.push(place(id, wins, small));
    const spots = wins.map((w) => `${w.x},${w.y}`);
    expect(new Set(spots).size).toBe(spots.length);
    for (const w of wins) { expect(w.y).toBeLessThan(small.h - 39); expect(w.x).toBeLessThan(small.w - 100); }
  });
  it('brings a window back when the page gets smaller', () => {
    const w = fit(win({ x: 1500, y: 800, w: 900, h: 880 }), small);
    expect(w.x).toBeLessThanOrEqual(small.w - 120);
    expect(w.h).toBeLessThanOrEqual(small.h);
  });
  it('knows which window is in front', () => {
    expect(front([win({ id: 'a', z: 3, min: true }), win({ id: 'b', z: 2 })])?.id).toBe('b');
  });
});
