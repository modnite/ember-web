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
    expect(run(new Uplink(NEED), 0, 60, 900, true)).toEqual([[36, 'one']]);
  });

  it('is not fooled by a picture that needs little', () => {
    expect(run(new Uplink(NEED), 0, 120, 900, false)).toEqual([]);
  });

  it('keeps every size in a group, and goes back to them when a third person comes', () => {
    const u = new Uplink(NEED);
    expect(run(u, 0, 60, 900, true, false)).toEqual([]);
    expect(run(u, 60, 90, 900, true)).toEqual([[76, 'one']]);
    expect(run(u, 90, 100, 900, true, false)).toEqual([[90, 'all']]);
  });

  it('changes once each way at most, until the line is a different one', () => {
    const u = new Uplink(NEED);
    run(u, 0, 50, 900, true);
    expect(run(u, 50, 200, 3000, false)).toEqual([[116, 'all']]);
    expect(run(u, 200, 900, 900, true)).toEqual([]);
    u.newLine(900);
    expect(run(u, 900, 960, 900, true)).toEqual([[936, 'one']]);
  });

  it('sees when the big picture is starved', () => {
    const held = (rate: number, reason?: string): boolean => heldBack([{ biggest: false, rate: 30 }, { biggest: true, rate, reason }]);
    expect([held(11, 'none'), held(30, 'bandwidth'), held(29), held(5, 'cpu')]).toEqual([true, true, false, false]);
  });
});
