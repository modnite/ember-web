import { describe, expect, it } from 'vitest';
import { HeldCameras } from './heldCamera';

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
