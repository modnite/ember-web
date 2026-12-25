import { describe, expect, it } from 'vitest';
import { heldBack, Uplink, type Sending } from './uplink';

const NEED = 2_300_000;
/** Looks every 2 s from [from] up to [to] and says when the way of sending changed. */
function run(u: Uplink, from: number, to: number, kbps: number, heldBack: boolean, two = true): Array<[number, Sending]> {
  const changes: Array<[number, Sending]> = [];
  for (let at = from; at < to; at += 2) {
    const before = u.sending;
    const now = u.look({ at, available: kbps * 1000, heldBack, two });
    if (now !== before) changes.push([at, now]);
  }
  return changes;
}

describe('how my camera goes out', () => {
  it('leaves a good line alone', () => {
    expect(run(new Uplink(NEED), 0, 120, 4000, false)).toEqual([]);
  });

  it('sends one picture on a slow line, not before the line is known', () => {
    expect(run(new Uplink(NEED), 0, 60, 900, true)).toEqual([[16, 'one']]);
  });

  it('is not fooled by a picture that needs little', () => {
    expect(run(new Uplink(NEED), 0, 120, 900, false)).toEqual([]);
  });

  it('keeps every size in a group, and goes back to them when a third person comes', () => {
    const u = new Uplink(NEED);
    expect(run(u, 0, 60, 900, true, false)).toEqual([]);
    expect(run(u, 60, 80, 900, true)).toEqual([[66, 'one']]);
    expect(run(u, 80, 90, 900, true, false)).toEqual([[80, 'all']]);
  });

  it('goes back on a good line, and waits longer each time that fails', () => {
    const u = new Uplink(NEED);
    run(u, 0, 20, 900, true);
    expect(run(u, 20, 60, 3000, false)).toEqual([[36, 'all']]);
    expect(run(u, 60, 80, 900, true)).toEqual([[66, 'one']]);
    expect(run(u, 80, 140, 3000, false)).toEqual([[100, 'all']]);
  });

  it('forgets the old line after a move to another network', () => {
    const u = new Uplink(NEED);
    run(u, 0, 20, 900, true);
    u.newLine(20);
    expect(run(u, 20, 60, 3000, false)).toEqual([[40, 'all']]);
  });

  it('sees when the big picture is starved', () => {
    const held = (rate: number, reason?: string): boolean => heldBack([{ biggest: false, rate: 30 }, { biggest: true, rate, reason }]);
    expect([held(11, 'none'), held(30, 'bandwidth'), held(29), held(5, 'cpu')]).toEqual([true, true, false, false]);
  });
});
