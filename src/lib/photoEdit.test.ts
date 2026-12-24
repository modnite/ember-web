import { describe, expect, it } from 'vitest';
import { apply, cropTo, dragCrop, flipped, frameH, frameW, FULL, inverse, plainEdit, toFrame, turnLeft, untouched, wordPlace, wordSize, type Pt } from './photoEdit';

const near = (a: Pt, x: number, y: number): void => { expect(a.x).toBeCloseTo(x, 4); expect(a.y).toBeCloseTo(y, 4); };

describe('photo editing', () => {
  const e = plainEdit(2000, 1000);
  it('turns and flips', () => {
    near(apply(toFrame(e), { x: 0.2, y: 0.1 }), 0.2, 0.1);
    const left = turnLeft(e);
    expect([frameW(left), frameH(left)]).toEqual([0.5, 1]);
    near(apply(toFrame(left), { x: 0, y: 0 }), 0, 1); // the top left corner is now at the bottom left
    near(apply(toFrame(flipped(e)), { x: 0, y: 0 }), 1, 0);
    expect([1, 2, 3].reduce(turnLeft, turnLeft(e))).toEqual(e);
    expect(untouched(flipped(flipped(e)))).toBe(true);
  });
  it('leaves no empty corners when straightened', () => {
    for (const angle of [-45, -10, 3, 45]) {
      const back = inverse(toFrame({ ...e, angle }));
      for (const c of [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }, { x: 0, y: 0.5 }]) {
        const p = apply(back, c);
        expect(p.x).toBeGreaterThan(-1e-6); expect(p.x).toBeLessThan(1 + 1e-6);
        expect(p.y).toBeGreaterThan(-1e-6); expect(p.y).toBeLessThan(0.5 + 1e-6);
      }
    }
  });
  it('keeps the shape of a crop while it is dragged', () => {
    const c = cropTo(e, 1).crop;
    expect((c.r - c.l) * frameW(e)).toBeCloseTo((c.b - c.t) * frameH(e), 5);
    const d = dragCrop(c, { x: 1, y: 1 }, -0.2, 0, 0.5);
    expect((d.r - d.l) / (d.b - d.t)).toBeCloseTo(0.5, 5);
    const moved = dragCrop({ l: 0.1, t: 0.1, r: 0.5, b: 0.5 }, { x: 0, y: 0 }, 5, -5, null);
    expect(moved.r).toBeCloseTo(1, 5);
    expect(moved.t).toBeCloseTo(0, 5);
    expect(dragCrop(FULL, { x: -1, y: 0 }, 5, 0, null).l).toBeCloseTo(0.92, 5);
  });
  it('knows the slider place of a letter size', () => { for (const p of [0, 37, 100]) expect(wordPlace(wordSize(p))).toBe(p); });
});
