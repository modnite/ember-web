import { describe, expect, it } from 'vitest';
import { barAt } from './scrollbars';

describe('the bar drawn in Firefox', () => {
  it('is not there when everything is in sight', () => {
    expect(barAt(400, 400, 0)).toBeNull();
    expect(barAt(400, 401, 0)).toBeNull();
  });
  it('is as long as the part in sight and runs from edge to edge', () => {
    expect(barAt(404, 808, 0)).toEqual({ y: 2, height: 200 });
    expect(barAt(404, 808, 404)).toEqual({ y: 202, height: 200 });
  });
  it('stays long enough to grab, and inside the box when scrolled past an end', () => {
    expect(barAt(404, 100_000, 0)!.height).toBe(28);
    expect(barAt(404, 808, -50)!.y).toBe(2);
    expect(barAt(404, 808, 900)!.y).toBe(202);
  });
});
