import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Batch, every } from './nudgeFlood';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('counts every one of a flood in few steps', () => {
  const got: number[] = [];
  const b = new Batch(100, (_k, n) => got.push(n));
  for (let i = 0; i < 1000; i += 1) { b.add('r'); vi.advanceTimersByTime(5); }
  vi.advanceTimersByTime(500);
  expect(got[0]).toBe(1);
  expect(got.reduce((a, n) => a + n, 0)).toBe(1000);
  expect(got.length).toBeLessThanOrEqual(52);
});

it('lets one through per period', () => {
  const ok = every(1000);
  expect(ok()).toBe(true);
  expect(ok()).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(ok()).toBe(true);
});
