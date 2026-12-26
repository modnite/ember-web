import { describe, expect, it } from 'vitest';
import { HeldCameras, HeldPeople } from './heldCamera';

describe('a camera that is sent anew', () => {
  it('keeps the old picture until the new one is there', () => {
    const h = new HeldCameras<string>();
    expect(h.look('a', 0, { is: 'on', track: 'old' })).toEqual({ track: 'old' });
    expect(h.look('a', 1_000, { is: 'none' })).toEqual({ track: 'old', again: 2_000 });
    expect(h.look('a', 2_500, { is: 'coming' })).toEqual({ track: 'old', again: 3_500 });
    expect(h.look('a', 3_000, { is: 'on', track: 'new' })).toEqual({ track: 'new' });
    expect(h.look('a', 9_000, { is: 'none' })).toEqual({ track: 'new', again: 2_000 });
  });

  it('goes off when the camera was turned off', () => {
    const h = new HeldCameras<string>();
    h.look('a', 0, { is: 'on', track: 'old' });
    h.look('a', 1_000, { is: 'none' });
    expect(h.look('a', 3_000, { is: 'none' })).toEqual({});
    expect(h.look('a', 3_100, { is: 'coming' })).toEqual({});
  });

  it('goes off at once when the person switched it off on a track that stays', () => {
    const h = new HeldCameras<string>();
    h.look('a', 0, { is: 'on', track: 'old' });
    expect(h.look('a', 10, { is: 'muted' })).toEqual({});
    expect(h.look('a', 20, { is: 'none' })).toEqual({});
  });

  it('forgets who left', () => {
    const h = new HeldCameras<string>();
    h.look('a', 0, { is: 'on', track: 'old' });
    h.keepOnly(new Set(['b']));
    expect(h.look('a', 10, { is: 'none' })).toEqual({});
  });
});

describe('my own line was gone', () => {
  it('starts the wait for their picture afresh', () => {
    const h = new HeldCameras<string>();
    h.look('a', 0, { is: 'on', track: 'old' });
    h.look('a', 1_000, { is: 'none' });
    h.renew();
    expect(h.look('a', 20_000, { is: 'coming' })).toEqual({ track: 'old', again: 5_000 });
  });
});

describe('someone who comes straight back', () => {
  const a = { identity: 'a' };
  const b = { identity: 'b' };
  it('keeps their place', () => {
    const h = new HeldPeople<{ identity: string }>();
    expect(h.look(0, [a, b]).people).toEqual([a, b]);
    expect(h.look(100, [b])).toEqual({ people: [a, b], again: 2_000 });
    expect(h.look(900, [b, a])).toEqual({ people: [a, b], again: undefined });
  });
  it('goes when they stay away', () => {
    const h = new HeldPeople<{ identity: string }>();
    h.look(0, [a, b]);
    h.look(100, [b]);
    expect(h.look(2_100, [b]).people).toEqual([b]);
  });
});
