import { describe, expect, it } from 'vitest';
import { changed, fitSmall, Motion, twoFit } from './shareFit';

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

it('sends the small size only where the line has room for both', async () => {
  expect([twoFit(3e6, true), twoFit(2e6, true), twoFit(3e6, false), twoFit(4e6, false)]).toEqual([true, false, false, true]);
  const run = async (small: boolean, whole: boolean, two: boolean): Promise<boolean> => {
    const p = { encodings: [{ rid: 'q', active: small }, { rid: 'h', active: whole }] };
    await fitSmall({ getParameters: () => p, setParameters: async () => undefined } as unknown as RTCRtpSender, two);
    return p.encodings[0].active;
  };
  expect(await run(true, true, false)).toBe(false);
  expect(await run(false, true, true)).toBe(true);
  // everybody gets the small one
  expect(await run(true, false, false)).toBe(true);
});
