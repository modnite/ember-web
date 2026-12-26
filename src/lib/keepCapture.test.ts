import { afterEach, expect, test, vi } from 'vitest';
import { keepCapture } from './keepCapture';

const at = new Date(2026, 11, 26, 20, 5, 9);
const touch = (yes: boolean): void => { vi.stubGlobal('matchMedia', () => ({ matches: yes })); };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('a video just taken is saved to the device under a name of its own', () => {
  touch(true);
  URL.createObjectURL = () => 'blob:x';
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
  expect(keepCapture([new File(['x'], 'video.mov', { type: 'video/quicktime' }), new File(['x'], 'image', { type: 'image/jpeg' }), new File([], 'nothing.jpg')], at)).toBe(2);
  expect(saved).toEqual(['Hearth-20261226-200509.mov', 'Hearth-20261226-200509-2.jpg']);
});

test('a file picked on a computer is there already', () => {
  touch(false);
  expect(keepCapture([new File(['x'], 'a.jpg')], at)).toBe(0);
});
