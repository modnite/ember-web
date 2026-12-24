import { create } from 'zustand';
import { STORED } from './storedNames';

/** One window on the page: the list, or a chat by its id. */
export interface Win { id: string; x: number; y: number; w: number; h: number; z: number; min: boolean; max: boolean }
export const LIST = 'list';
/** Smallest sizes, and the bar of put-away windows at the bottom. */
const LEAST = { w: 360, h: 380 };
const LEAST_LIST = { w: 290, h: 380 };
const KEY = `${STORED}.desk`;

export interface Area { w: number; h: number }
export const area = (): Area => ({ w: window.innerWidth, h: window.innerHeight });

/** Keep a window's size within the page and its title bar where it can be reached. */
export function fit(win: Win, a: Area): Win {
  const least = win.id === LIST ? LEAST_LIST : LEAST;
  const w = Math.round(Math.max(Math.min(win.w, a.w), Math.min(least.w, a.w)));
  const h = Math.round(Math.max(Math.min(win.h, a.h), Math.min(least.h, a.h)));
  return { ...win, w, h, x: Math.round(Math.max(120 - w, Math.min(win.x, a.w - 120))), y: Math.round(Math.max(0, Math.min(win.y, a.h - 40))) };
}

/** Where a new chat window goes: right of the list, each one a little further down and across, starting over when it runs off the page. */
export function place(id: string, wins: Win[], a: Area): Win {
  if (id === LIST) return { id, x: 28, y: 24, w: 340, h: Math.min(820, a.h - 48), z: 1, min: false, max: false };
  const list = wins.find((w) => w.id === LIST);
  const left = list && list.x < a.w / 2 ? list.x + list.w + 24 : 24;
  const room = a.w - left - 24;
  const w = Math.min(580, Math.max(LEAST.w, room));
  const h = Math.min(720, a.h - 48);
  const taken = (x: number, y: number): boolean => wins.some((o) => o.id !== LIST && !o.min && Math.abs(o.x - x) < 12 && Math.abs(o.y - y) < 12);
  // A second chat stands beside the first when there is space for both.
  if (room >= w * 2 + 24 && taken(left, 24) && !taken(left + w + 24, 24)) return { id, x: left + w + 24, y: 24, w, h, z: 1, min: false, max: false };
  let x = left;
  let y = 24;
  for (let i = 1; i < 16 && taken(x, y); i++) {
    x = Math.min(left + 32 * i, Math.max(left, a.w - w));
    y = 24 + ((28 * i) % Math.max(56, a.h - 220));
  }
  return fit({ id, x, y, w, h, z: 1, min: false, max: false }, a);
}

const top = (wins: Win[]): number => wins.reduce((z, w) => Math.max(z, w.z), 0) + 1;

function load(): Win[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Win[];
    const good = saved.filter((w) => typeof w?.id === 'string' && [w.x, w.y, w.w, w.h, w.z].every(Number.isFinite));
    if (good.some((w) => w.id === LIST)) return good.map((w) => fit(w, area()));
  } catch { /* start afresh */ }
  return [place(LIST, [], area())];
}

interface Desk {
  wins: Win[];
  open: (id: string) => void;
  close: (id: string) => void;
  focus: (id: string) => void;
  change: (id: string, p: Partial<Win>) => void;
  refit: () => void;
}

export const useDesk = create<Desk>((set) => ({
  wins: load(),
  open: (id) => set((s) => ({ wins: s.wins.some((w) => w.id === id) ? s.wins.map((w) => (w.id === id ? { ...w, min: false, z: top(s.wins) } : w)) : [...s.wins, { ...place(id, s.wins, area()), z: top(s.wins) }] })),
  close: (id) => set((s) => ({ wins: s.wins.filter((w) => w.id !== id || id === LIST) })),
  focus: (id) => set((s) => { const z = top(s.wins); const w = s.wins.find((x) => x.id === id); return !w || w.z === z - 1 ? s : { wins: s.wins.map((x) => (x.id === id ? { ...x, z } : x)) }; }),
  change: (id, p) => set((s) => ({ wins: s.wins.map((w) => (w.id === id ? fit({ ...w, ...p }, area()) : w)) })),
  refit: () => set((s) => ({ wins: s.wins.map((w) => fit(w, area())) })),
}));

let saving: number | undefined;
useDesk.subscribe((s) => {
  window.clearTimeout(saving);
  saving = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(s.wins)); } catch { /* not kept */ } }, 300);
});

/** The window in front that is not put away, or null. */
export const front = (wins: Win[]): Win | null => wins.filter((w) => !w.min).reduce<Win | null>((a, w) => (!a || w.z > a.z ? w : a), null);
