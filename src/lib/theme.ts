// How Hearth Live Messenger looks: light, dark or black, an accent colour, and the chat wallpaper. The rules follow the Android app (ui/theme/Theme.kt and
// ui/chat/Wallpaper.kt): a whole colour scheme grown from one accent, and Black as the dark scheme on pure black for OLED screens.

import { BIG_DOODLES, FILL_DOODLES } from './doodleShapes';
import { PALETTES, TINTED, type PaletteName } from './palette';
import { loadPhoto } from './wallpaper';

export type ThemeMode = 'system' | 'light' | 'dark' | 'black';
/** What lies under the doodles: the chat's own colour (the theme's and the accent's), a stronger wash of the accent, or a photo. */
export type WallpaperChoice = 'default' | 'accent' | 'photo';

/** Hearth's own blue plus a handful of others. A custom colour can be typed in as well. */
export const ACCENTS: Array<{ name: string; hex: string | null }> = [
  { name: 'Hearth default', hex: null },
  { name: 'Blue', hex: '#2f66e8' },
  { name: 'Teal', hex: '#0fa08f' },
  { name: 'Green', hex: '#22b03c' },
  { name: 'Yellow', hex: '#ffbe00' },
  { name: 'Orange', hex: '#f4600c' },
  { name: 'Red', hex: '#e0352f' },
  { name: 'Pink', hex: '#e0407f' },
  { name: 'Purple', hex: '#7a35e8' },
  { name: 'Graphite', hex: '#566b7e' },
];

export const WALLPAPERS: Array<{ id: WallpaperChoice; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'accent', label: 'Accent colour' },
];

/** "#rgb" or "#rrggbb" (the # is optional) as a lower case "#rrggbb", or null when it is not a colour. */
export function parseHex(text: string): string | null {
  let t = text.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) t = t.replace(/./g, (c) => c + c);
  return /^[0-9a-f]{6}$/.test(t) ? `#${t}` : null;
}

export const accentName = (hex: string): string => ACCENTS.find((a) => a.hex === hex)?.name ?? 'Custom';

function toHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
/** CSS colour from hue (degrees), saturation and lightness (0 to 1). */
const hsl = (h: number, s: number, l: number): string => `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(clamp(s) * 100)}% ${Math.round(clamp(l) * 100)}%)`;

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** Text on top of a colour: dark on light colours, white on dark ones. */
export const onColor = (hex: string): string => (luminance(hex) > 0.45 ? '#1b1411' : '#ffffff');

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Hearth's own blue sits at this hue; an accent turns every blue by its distance from here. */
const HEARTH_HUE = 199;

const squares = (c: string): number[] => [1, 3, 5].map((i) => (parseInt(c.slice(i, i + 2), 16) / 255) ** 2);
const weigh = (v: number[]): number => 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
const brightness = (hex: string): number => weigh(squares(hex));

/**
 * A turned colour brought closer to the brightness the eye sees in the blue it replaces, so words stay readable on it: purple, blue and red get
 * lighter, yellow and green a little darker. Not all of the way, which turns red to salmon and yellow to brown. Squares stand in for the exact sRGB curve, which every
 * Hearth app can work out the same way.
 */
function asBright(hex: string, like: string): string {
  const v = squares(hex);
  const have = weigh(v);
  const want = brightness(like);
  if (have <= 0 || have >= 1) return hex;
  const t = (0.6 * (want - have)) / (1 - have);
  const out = have < want ? v.map((x) => x + (1 - x) * t) : v.map((x) => x * Math.cbrt(want / have));
  return `#${out.map((x) => Math.round(Math.sqrt(clamp(x)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

function retint(hex: string, hue: number, saturation: number): string {
  const [h, s, l] = toHsl(hex);
  if (s < 0.06) return hex;
  return asBright(hslToHex((((h + hue - HEARTH_HUE) % 360) + 360) % 360, clamp(s * saturation), l), hex);
}

/** Words and icons on the bar, badges and buttons, as wordsOn in HearthPalette.kt: a near-black of the same hue on the bright ones, where white is too faint. */
const wordsOn = (back: string, hue: number, saturation: number): string => (brightness(back) > 0.26 ? retint('#041b29', hue, saturation) : '#ffffff');

/** The palette for a theme and an accent (null is Hearth blue), worked out the way the Android app does it. */
export function paletteFor(name: PaletteName, accent: string | null): Record<string, string> {
  const base = PALETTES[name];
  if (!accent) return base;
  const [h, s] = toHsl(accent);
  if (Math.abs(h - HEARTH_HUE) < 3 && s > 0.4) return base;
  // Greens and yellows read far louder than blue at the same saturation, so they are calmed.
  const calm = h >= 50 && h <= 170 ? 0.7 : 1;
  const sat = Math.min(1.2, Math.max(0.2, s / 0.55)) * calm;
  const out = { ...base };
  for (const k of TINTED) out[k] = retint(base[k]!, h, sat);
  out.OnBar = wordsOn(out.BarBottom!, h, sat);
  return out;
}

/** "OutTop" is "--h-out-top" in the stylesheet. */
const cssName = (k: string): string => `--h-${k.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`;
export const paletteVars = (p: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(p).map(([k, v]) => [cssName(k), v]));

const enc = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

const BIG_CELL = 70;
const BIG_ROW = 63;
const FILL_CELL = 17.5;

/** A number from 0 up to 1 that is always the same for the same row, column and purpose (the Android app computes the identical one). */
export function doodleUnit(row: number, col: number, salt: number): number {
  let h = (Math.imul(row, 374761393) + Math.imul(col, 668265263) + Math.imul(salt, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h & 0x7fffffff) % 10000) / 10000;
}

export interface Placed {
  x: number;
  y: number;
  r: number;
  turn: number;
  kind: number;
  fade: number;
}

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/**
 * Where the large icons go. Rows are staggered, then every icon is moved a good way off its spot and pushed clear of the ones already placed,
 * so nothing lines up. The kind is chosen at random from those not used near it, so one icon never turns up close to itself. With `wrap` the
 * picture joins up with itself at the edges (a tile). Rows and columns must both be even then.
 */
export function layoutBig(rows: number, cols: number, wrap: boolean, kinds: number): Placed[] {
  const placed: Array<Placed | null> = new Array<Placed | null>(rows * cols).fill(null);
  const w = cols * BIG_CELL;
  const h = rows * BIG_ROW;
  const near = (r: number, c: number): { p: Placed; dx: number; dy: number } | null => {
    let rr = r;
    let cc = c;
    let dx = 0;
    let dy = 0;
    if (wrap) {
      rr = mod(r, rows);
      cc = mod(c, cols);
      dx = Math.floor(c / cols) * w;
      dy = Math.floor(r / rows) * h;
    } else if (r < 0 || c < 0 || r >= rows || c >= cols) return null;
    const p = placed[rr * cols + cc];
    return p ? { p, dx, dy } : null;
  };
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let x = (col + 0.5 + 0.5 * (row & 1)) * BIG_CELL + (doodleUnit(row, col, 2) - 0.5) * 0.5 * BIG_CELL;
      let y = (row + 0.5) * BIG_ROW + (doodleUnit(row, col, 3) - 0.5) * 0.5 * BIG_ROW;
      const r = 12 + 4 * doodleUnit(row, col, 4);
      const used = new Set<number>();
      for (let dr = -3; dr <= 3; dr++) {
        for (let dc = -3; dc <= 3; dc++) {
          const n = near(row + dr, col + dc);
          if (!n) continue;
          used.add(n.p.kind);
          if (Math.abs(dr) > 2 || Math.abs(dc) > 2) continue;
          const nx = n.p.x + n.dx;
          const ny = n.p.y + n.dy;
          const d = Math.hypot(x - nx, y - ny);
          const least = r + n.p.r + 5;
          if (d < least) {
            const a = doodleUnit(row, col, 9) * Math.PI * 2;
            const ux = d < 0.01 ? Math.cos(a) : (x - nx) / d;
            const uy = d < 0.01 ? Math.sin(a) : (y - ny) / d;
            x += ux * (least - d);
            y += uy * (least - d);
          }
        }
      }
      const free: number[] = [];
      for (let k = 0; k < kinds; k++) if (!used.has(k)) free.push(k);
      const pool = free.length ? free : Array.from({ length: kinds }, (_, k) => k);
      placed[row * cols + col] = {
        x, y, r,
        turn: (doodleUnit(row, col, 5) - 0.5) * 70,
        kind: pool[Math.min(pool.length - 1, Math.floor(doodleUnit(row, col, 6) * pool.length))]!,
        fade: 0.8 + 0.2 * doodleUnit(row, col, 7),
      };
    }
  }
  return placed as Placed[];
}

/** The small shape of a place (most are dots), or null when a large icon is too close. `bigs` are the large icons in range of it. */
export function fillDoodle(row: number, col: number, bigs: Placed[], kinds: number): Placed | null {
  const x = (col + 0.5) * FILL_CELL + (doodleUnit(row, col, 12) - 0.5) * 0.8 * FILL_CELL;
  const y = (row + 0.5) * FILL_CELL + (doodleUnit(row, col, 13) - 0.5) * 0.8 * FILL_CELL;
  const r = 2.5 + 3 * doodleUnit(row, col, 14);
  for (const b of bigs) if (Math.hypot(x - b.x, y - b.y) < b.r * 1.3 + r + 2) return null;
  const pick = doodleUnit(row, col, 16);
  const kind = pick < 0.35 ? 0 : 1 + Math.min(kinds - 2, Math.floor(doodleUnit(row, col, 17) * (kinds - 1)));
  return { x, y, r, turn: doodleUnit(row, col, 15) * 360, kind, fade: 0.7 + 0.3 * doodleUnit(row, col, 18) };
}

/**
 * The doodles as a tile: large outline icons with small dots, rings and sparkles filling every gap between them, the way the big messengers
 * draw their backgrounds. Each shape is written once and used where it is placed. The tile is larger than a chat window, so the picture does not
 * visibly repeat, and it joins up with itself at the edges when a screen is larger still.
 */
export function doodleTile(accent: string, dark: boolean): string {
  const bigCols = 22;
  const bigRows = 20;
  const w = BIG_CELL * bigCols;
  const h = BIG_ROW * bigRows;
  const base = dark ? 0.26 : 0.22;
  const bigs = layoutBig(bigRows, bigCols, true, BIG_DOODLES.length);
  // Every large icon (and its copies one tile away) by place, so a small shape only looks at the ones near it.
  const bucket = new Map<string, Placed[]>();
  const key = (x: number, y: number): string => `${Math.floor(x / BIG_CELL)},${Math.floor(y / BIG_ROW)}`;
  for (const b of bigs) {
    for (const dx of [0, -w, w]) {
      for (const dy of [0, -h, h]) {
        const q = { ...b, x: b.x + dx, y: b.y + dy };
        if (q.x < -BIG_CELL * 2 || q.x > w + BIG_CELL * 2 || q.y < -BIG_ROW * 2 || q.y > h + BIG_ROW * 2) continue;
        const k = key(q.x, q.y);
        const list = bucket.get(k);
        if (list) list.push(q);
        else bucket.set(k, [q]);
      }
    }
  }
  const nearBigs = (x: number, y: number): Placed[] => {
    const out: Placed[] = [];
    const cx = Math.floor(x / BIG_CELL);
    const cy = Math.floor(y / BIG_ROW);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(bucket.get(`${cx + i},${cy + j}`) ?? []));
    return out;
  };
  const defs = [...BIG_DOODLES.map((d, i) => `<path id="b${i}" d="${d}" vector-effect="non-scaling-stroke"/>`), ...FILL_DOODLES.map((d, i) => `<path id="f${i}" d="${d}" vector-effect="non-scaling-stroke"/>`)].join('');
  // Shapes are grouped by how faint they are, so the line width and opacity are written once per group instead of once per shape.
  const groups = new Map<string, string>();
  const put = (id: string, p: Placed, width: number): void => {
    for (const dx of [0, -w, w]) {
      for (const dy of [0, -h, h]) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x < -p.r * 1.5 || x > w + p.r * 1.5 || y < -p.r * 1.5 || y > h + p.r * 1.5) continue;
        const g = `${width}/${(Math.round(p.fade * 5) / 5).toFixed(1)}`;
        groups.set(g, (groups.get(g) ?? '') + `<use href="#${id}" transform="translate(${Math.round(x)} ${Math.round(y)}) rotate(${Math.round(p.turn)}) scale(${p.r.toFixed(1)})"/>`);
      }
    }
  };
  for (const b of bigs) put(`b${b.kind}`, b, 1.9);
  for (let row = 0; row < h / FILL_CELL; row++) {
    for (let col = 0; col < w / FILL_CELL; col++) {
      const x = (col + 0.5) * FILL_CELL;
      const y = (row + 0.5) * FILL_CELL;
      const p = fillDoodle(row, col, nearBigs(x, y), FILL_DOODLES.length);
      if (p) put(`f${p.kind}`, p, 1.5);
    }
  }
  const body = [...groups.entries()].map(([g, uses]) => {
    const [width, fade] = g.split('/');
    return `<g stroke-width="${width}" stroke-opacity="${(base * Number(fade)).toFixed(3)}">${uses}</g>`;
  }).join('');
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke="${accent}" stroke-linecap="round" stroke-linejoin="round"><defs>${defs}</defs>${body}</svg>`);
}

/** The flat colour of a wallpaper: the chat's own colour, or a wash of the accent that follows the theme (light, dark or black). */
export function washColor(choice: WallpaperChoice, accent: string | null, dark: boolean, black: boolean): string {
  if (choice !== 'accent') return 'var(--chat-bg)';
  const h = accent ? toHsl(accent)[0] : HEARTH_HUE;
  if (!dark) return hsl(h, 0.55, 0.86);
  return black ? hsl(h, 0.35, 0.1) : hsl(h, 0.4, 0.17);
}

/**
 * The CSS of a wallpaper, from the top layer down: the dimming, then the doodles, then a photo, over the flat colour. The doodles take the accent
 * colour. Dimming (0 to 70 percent) darkens everything under it.
 */
export function wallpaperCss(choice: WallpaperChoice, accent: string, dark: boolean, photoUrl: string | null, dim: number, doodles: boolean): { image: string; size: string } {
  const layers: Array<[string, string]> = [];
  const d = Math.min(70, Math.max(0, dim)) / 100;
  if (d > 0) layers.push([`linear-gradient(rgba(0,0,0,${d}), rgba(0,0,0,${d}))`, 'auto']);
  const photo = choice === 'photo' && photoUrl;
  if (doodles && !photo) layers.push([doodleTile(accent, dark), `${BIG_CELL * 22}px ${BIG_ROW * 20}px`]);
  if (photo) layers.push([`url("${photoUrl}")`, 'cover']);
  if (!layers.length) return { image: 'none', size: 'auto' };
  return { image: layers.map((l) => l[0]).join(', '), size: layers.map((l) => l[1]).join(', ') };
}

export interface Look {
  theme: ThemeMode;
  /** "#rrggbb", or '' for Hearth Live Messenger's own orange. */
  accent: string;
  wallpaper: WallpaperChoice;
  /** The doodles over a flat colour (not over a photo). */
  doodles: boolean;
  wallpaperDim: number;
}

const OWN: string[] = [];

/** Put the look on the page: the colour scheme, the accent, the wallpaper, and the colour of the browser bar. */
export async function applyLook(look: Look): Promise<void> {
  const root = document.documentElement;
  const dark = look.theme === 'dark' || look.theme === 'black' || (look.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.black = look.theme === 'black' ? '1' : '';
  for (const k of OWN) root.style.removeProperty(k);
  OWN.length = 0;
  const set = (vars: Record<string, string>): void => {
    for (const [k, v] of Object.entries(vars)) {
      root.style.setProperty(k, v);
      OWN.push(k);
    }
  };
  const accent = parseHex(look.accent);
  const name: PaletteName = !dark ? 'light' : look.theme === 'black' ? 'black' : 'dark';
  const palette = paletteFor(name, accent);
  if (accent) set(paletteVars(palette));
  const ink = palette.Accent!;
  const photo = look.wallpaper === 'photo' ? await loadPhoto() : null;
  const w = wallpaperCss(photo ? look.wallpaper : look.wallpaper === 'photo' ? 'default' : look.wallpaper, ink, dark, photo, look.wallpaperDim, look.doodles);
  set({ '--wall-image': w.image, '--wall-size': w.size, '--wall-color': washColor(look.wallpaper === 'photo' ? 'default' : look.wallpaper, accent, dark, look.theme === 'black') });
  // The top of every page is the sky band, so the browser's own bar takes its first colour.
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute('content', palette.Sky2!);
}
