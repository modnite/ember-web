/**
 * What is done to a photo before it goes, kept apart from the picture itself so everything can be undone. The Android and desktop apps have
 * the same rules (PhotoEdit.kt and photo_edit.rs): change all three together.
 *
 * Points are in the picture's own space: its longer side is 1 long, whatever its size in pixels. The "frame" is the picture after turning
 * and flipping, straightened and enlarged just enough to have no empty corners; the crop is a part of the frame, from 0 to 1.
 */
import { finished, photoEdge, photoJpeg, type Quality } from './photo';

export interface Pt { x: number; y: number }
export interface Box { l: number; t: number; r: number; b: number }
export const FULL: Box = { l: 0, t: 0, r: 1, b: 1 };

/** x' = a·x + c·y + e, y' = b·x + d·y + f, the order canvases use. */
export type Affine = [number, number, number, number, number, number];
export const apply = (m: Affine, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
/** m after o. */
export const times = (m: Affine, o: Affine): Affine => [m[0] * o[0] + m[2] * o[1], m[1] * o[0] + m[3] * o[1], m[0] * o[2] + m[2] * o[3], m[1] * o[2] + m[3] * o[3], m[0] * o[4] + m[2] * o[5] + m[4], m[1] * o[4] + m[3] * o[5] + m[5]];
export function inverse([a, b, c, d, e, f]: Affine): Affine {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
export const lengthen = (m: Affine): number => Math.hypot(m[0], m[1]);
export const move = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];
export const scale = (x: number, y = x): Affine => [x, 0, 0, y, 0, 0];
export const turn = (degrees: number): Affine => { const r = (degrees * Math.PI) / 180; return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]; };

export type HideKind = 'pixels' | 'blur' | 'black';
export type Mark =
  /** Lines drawn on the picture: a pen stroke, an arrow (shaft and head), a box or a ring. */
  | { kind: 'ink'; lines: Pt[][]; closed: boolean; width: number; color: string; marker?: boolean }
  /** A covered part: four corners. */
  | { kind: 'hide'; corners: Pt[]; how: HideKind }
  /** Words, always upright, centred on `at`. `size` is the letter size. */
  | { kind: 'words'; at: Pt; text: string; size: number; color: string; boxed: boolean };

export interface PhotoEdit {
  /** The picture's size, the longer side 1. */
  w: number;
  h: number;
  /** Quarter turns clockwise, then a flip left to right, then the straightening, clockwise. */
  quarter: number;
  flip: boolean;
  angle: number;
  crop: Box;
  marks: Mark[];
}
export const plainEdit = (pw: number, ph: number): PhotoEdit => { const long = Math.max(pw, ph); return { w: pw / long, h: ph / long, quarter: 0, flip: false, angle: 0, crop: FULL, marks: [] }; };
export const frameW = (e: PhotoEdit): number => (e.quarter % 2 === 0 ? e.w : e.h);
export const frameH = (e: PhotoEdit): number => (e.quarter % 2 === 0 ? e.h : e.w);
export const untouched = (e: PhotoEdit): boolean => e.quarter === 0 && !e.flip && e.angle === 0 && !e.marks.length && e.crop.l === 0 && e.crop.t === 0 && e.crop.r === 1 && e.crop.b === 1;

/** From the picture's space to the frame's, both with the same unit. */
export function toFrame(e: PhotoEdit): Affine {
  const r = (Math.abs(e.angle) * Math.PI) / 180;
  const fw = frameW(e);
  const fh = frameH(e);
  const cover = Math.cos(r) + Math.max(fw / fh, fh / fw) * Math.sin(r);
  return [move(fw / 2, fh / 2), scale(cover), turn(e.angle), scale(e.flip ? -1 : 1, 1), turn(90 * e.quarter), move(-e.w / 2, -e.h / 2)].reduce(times);
}
/** Seen in a mirror, a turn goes the other way. */
export const turnLeft = (e: PhotoEdit): PhotoEdit => ({ ...e, quarter: (e.quarter + (e.flip ? 1 : 3)) % 4, crop: { l: e.crop.t, t: 1 - e.crop.r, r: e.crop.b, b: 1 - e.crop.l } });
export const flipped = (e: PhotoEdit): PhotoEdit => ({ ...e, flip: !e.flip, angle: e.angle === 0 ? 0 : -e.angle, crop: { ...e.crop, l: 1 - e.crop.r, r: 1 - e.crop.l } });

/** The largest crop of a ratio (longer side to shorter, lying the way the frame lies) around the middle; null is the whole frame. */
export function cropTo(e: PhotoEdit, ratio: number | null): PhotoEdit {
  if (ratio === null) return { ...e, crop: FULL };
  const want = frameW(e) >= frameH(e) ? ratio : 1 / ratio;
  const have = frameW(e) / frameH(e);
  const cw = have > want ? want / have : 1;
  const ch = have > want ? 1 : have / want;
  return { ...e, crop: { l: (1 - cw) / 2, t: (1 - ch) / 2, r: (1 + cw) / 2, b: (1 + ch) / 2 } };
}

/** Which part of the crop is held: -1 the left/top side, 1 the right/bottom side, 0 neither; both 0 moves it. */
export interface Grip { x: -1 | 0 | 1; y: -1 | 0 | 1 }
const between = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

/** The crop after dragging a grip by (dx, dy) of the frame. A ratio (width to height, in frame parts) is kept when given. */
export function dragCrop(c: Box, grip: Grip, dx: number, dy: number, ratio: number | null): Box {
  const least = 0.08;
  if (grip.x === 0 && grip.y === 0) {
    const x = between(dx, -c.l, 1 - c.r);
    const y = between(dy, -c.t, 1 - c.b);
    return { l: c.l + x, t: c.t + y, r: c.r + x, b: c.b + y };
  }
  let { l, t } = c;
  let { r, b } = c;
  if (grip.x < 0) l = between(l + dx, 0, r - least);
  if (grip.x > 0) r = between(r + dx, l + least, 1);
  if (grip.y < 0) t = between(t + dy, 0, b - least);
  if (grip.y > 0) b = between(b + dy, t + least, 1);
  if (ratio === null) return { l, t, r, b };
  // The side that was dragged leads; the other follows, as far as the frame goes.
  const midX = (c.l + c.r) / 2;
  const midY = (c.t + c.b) / 2;
  const roomW = grip.x < 0 ? c.r : grip.x > 0 ? 1 - c.l : 2 * Math.min(midX, 1 - midX);
  const roomH = grip.y < 0 ? c.b : grip.y > 0 ? 1 - c.t : 2 * Math.min(midY, 1 - midY);
  const w = Math.min(grip.x !== 0 ? r - l : (b - t) * ratio, roomW, roomH * ratio);
  const h = w / ratio;
  l = grip.x < 0 ? c.r - w : grip.x > 0 ? c.l : midX - w / 2;
  t = grip.y < 0 ? c.b - h : grip.y > 0 ? c.t : midY - h / 2;
  return { l, t, r: l + w, b: t + h };
}

/** An arrow from one point to its tip, with a head that suits its thickness. */
export function arrow(from: Pt, to: Pt, width: number): Pt[][] {
  const dir = Math.atan2(to.y - from.y, to.x - from.x);
  const head = Math.min(Math.max(width * 3.6, 0.02), Math.max(Math.hypot(to.x - from.x, to.y - from.y) * 0.6, width));
  const barb = (a: number): Pt => ({ x: to.x - head * Math.cos(dir + a), y: to.y - head * Math.sin(dir + a) });
  return [[from, to], [barb(0.6), to, barb(-0.6)]];
}
/** The four corners of the box between two opposite ones. */
export const corners = (a: Pt, b: Pt): Pt[] => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
export const ring = (a: Pt, b: Pt): Pt[] => Array.from({ length: 64 }, (_, i) => { const r = (i * Math.PI) / 32; return { x: (a.x + b.x) / 2 + ((b.x - a.x) / 2) * Math.cos(r), y: (a.y + b.y) / 2 + ((b.y - a.y) / 2) * Math.sin(r) }; });

/** How many cells the longer side of a picture has under Pixels and Blur: coarse enough that letters and faces cannot be made out. */
export const HIDE_CELLS = 48;
/** The colours to draw with, the same on every client. */
export const INK = ['#ffffff', '#1b1f23', '#e5383b', '#ff9f1c', '#ffd60a', '#2e9e4a', '#2f93c4', '#8a5cc2'];
/** Slider places (0 to 100) to sizes in the picture's space, before a crop makes them smaller. */
export const inkWidth = (place: number): number => 0.003 + (0.022 * place) / 100;
export const wordSize = (place: number): number => 0.025 + (0.125 * place) / 100;
export const wordPlace = (size: number): number => between(Math.round(((size - 0.025) / 0.125) * 100), 0, 100);

// ---- drawing

export type Picture = ImageBitmap | HTMLImageElement | HTMLCanvasElement;
const FONT = "Selawik, 'Segoe UI', system-ui, sans-serif";
/** The picture shrunk to a handful of cells, for the covered parts. */
export function cellsOf(img: Picture, e: PhotoEdit): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(e.w * HIDE_CELLS));
  c.height = Math.max(1, Math.round(e.h * HIDE_CELLS));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** The size of a stretch of words, in the picture's unit. */
export function wordsBox(g: CanvasRenderingContext2D, m: Extract<Mark, { kind: 'words' }>): { w: number; h: number } {
  g.save();
  g.font = `600 100px ${FONT}`;
  const lines = m.text.split('\n');
  const w = Math.max(...lines.map((l) => g.measureText(l || ' ').width));
  g.restore();
  return { w: (w / 100 + 0.6) * m.size, h: (lines.length * 1.25 + 0.3) * m.size };
}

/** Draw the edited picture; `view` brings the frame to the canvas. */
export function paint(g: CanvasRenderingContext2D, img: Picture, cells: HTMLCanvasElement, e: PhotoEdit, view: Affine): void {
  const m = times(view, toFrame(e));
  g.save();
  g.transform(...m);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, e.w, e.h);
  const path = (pts: Pt[], closed: boolean): void => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); if (pts.length === 1) g.lineTo(pts[0]!.x + 0.0001, pts[0]!.y); if (closed) g.closePath(); };
  // Covered parts come first, so nothing drawn is lost under them.
  for (const k of e.marks) {
    if (k.kind !== 'hide') continue;
    g.save();
    path(k.corners, true);
    if (k.how === 'black') { g.fillStyle = '#000'; g.fill(); } else { g.clip(); g.imageSmoothingEnabled = k.how === 'blur'; g.drawImage(cells, 0, 0, e.w, e.h); }
    g.restore();
  }
  for (const k of e.marks) {
    if (k.kind === 'ink') {
      g.lineWidth = k.width;
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = k.color;
      g.globalAlpha = k.marker ? 0.45 : 1;
      for (const l of k.lines) { path(l, k.closed); g.stroke(); }
      g.globalAlpha = 1;
    }
  }
  g.restore();
  for (const k of e.marks) {
    if (k.kind !== 'words' || !k.text) continue;
    const at = apply(m, k.at);
    const size = k.size * lengthen(m);
    const box = wordsBox(g, k);
    const z = lengthen(m);
    g.save();
    g.translate(at.x, at.y);
    if (k.boxed) { g.fillStyle = k.color; g.beginPath(); g.roundRect((-box.w * z) / 2, (-box.h * z) / 2, box.w * z, box.h * z, size * 0.25); g.fill(); } else { g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = size * 0.12; g.shadowOffsetY = size * 0.04; }
    g.fillStyle = k.boxed ? (['#ffffff', '#ffd60a', '#ff9f1c'].includes(k.color) ? '#1b1f23' : '#ffffff') : k.color;
    g.font = `600 ${size}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = k.text.split('\n');
    lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.25));
    g.restore();
  }
}

/** The edited picture as a file. It throws when it cannot be made: the unedited one must never go out in its place. */
export async function renderPhoto(img: Picture, long: number, e: PhotoEdit, name: string, alpha: boolean, quality: Quality): Promise<File> {
  const fw = frameW(e) * (e.crop.r - e.crop.l);
  const fh = frameH(e) * (e.crop.b - e.crop.t);
  const k = Math.min(long * lengthen(toFrame(e)), photoEdge(quality) / Math.max(fw, fh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(fw * k));
  c.height = Math.max(1, Math.round(fh * k));
  const g = c.getContext('2d');
  if (!g) throw new Error('The edited photo could not be made.');
  g.imageSmoothingQuality = 'high';
  paint(g, img, cellsOf(img, e), e, [k, 0, 0, k, -e.crop.l * frameW(e) * k, -e.crop.t * frameH(e) * k]);
  const type = alpha ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type, photoJpeg(quality)));
  if (!blob) throw new Error('The edited photo could not be made.');
  const file = new File([blob], `${name.replace(/\.[^./\\]+$/, '') || 'photo'}.${alpha ? 'png' : 'jpg'}`, { type });
  finished.add(file);
  return file;
}
