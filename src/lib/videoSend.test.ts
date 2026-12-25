import { describe, expect, it } from 'vitest';
import { videoBits, videoShortSide, videoShrinks, videoSize } from './videoSend';

describe('the size and weight of a sent video', () => {
  it('uses the numbers of the Android app', () => {
    expect([videoShortSide('standard'), videoShortSide('hd')]).toEqual([720, 1080]);
    expect([videoBits('standard'), videoBits('hd')]).toEqual([2_000_000, 6_000_000]);
  });
  it('brings the short side down, never up, and stays even', () => {
    expect(videoSize(3840, 2160, 720)).toEqual([1280, 720]);
    expect(videoSize(1080, 1920, 720)).toEqual([720, 1280]);
    expect(videoSize(640, 360, 720)).toEqual([640, 360]);
    expect(videoSize(1357, 763, 720).every((n) => n % 2 === 0)).toBe(true);
  });
  it('leaves a light video alone', () => {
    expect(videoShrinks(1_000_000, 10, 'standard')).toBe(false);
    expect(videoShrinks(20_000_000, 10, 'standard')).toBe(true);
    expect(videoShrinks(7_000_000, 10, 'hd')).toBe(false);
    expect(videoShrinks(100, 0, 'standard')).toBe(true);
  });
});
