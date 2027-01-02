import type { Message } from './types';

/**
 * What is held of a chat while someone reads it. Two stretches at most, each without holes: the newest messages, where live ones are added,
 * and the stretch on screen when the reader has scrolled so far up that it no longer touches the newest ones. Neither grows past KEEP: what is
 * added at one end pushes out what is furthest away at the other. The other apps do the same (Held.kt on Android, reading.rs on the desktop).
 */
export interface Held {
  /** The messages on screen, oldest first. */
  shown: Message[];
  /** What is on screen goes back to the first message of the chat. */
  start: boolean;
  /** The newest messages, while the reader is further back than they go. */
  newest?: Message[];
}

/** How many messages are fetched at a time, and how many stay of a chat that is closed. */
export const CHUNK = 50;
/** The most that is held of one stretch. */
export const KEEP = 200;

/** `b` wins where both have a message. */
export function merge(a: Message[], b: Message[]): Message[] {
  const all = new Map(a.map((m) => [m.id, m]));
  for (const m of b) all.set(m.id, m);
  return [...all.values()].sort((x, y) => x.createdAt - y.createdAt);
}

export const newestOf = (h: Held): Message[] => h.newest ?? h.shown;
const onNewest = (h: Held, f: (list: Message[]) => Message[]): Held => (h.newest ? { ...h, newest: f(h.newest) } : { ...h, shown: f(h.shown) });

/** Back to the newest messages. Whether they go back to the start is found out again when scrolling up. */
export const toNewest = (h: Held): Held => (h.newest ? { shown: h.newest, start: false } : h);
/** Lets go of the oldest messages. Only for a reader at the newest ones. */
export const trimmed = (h: Held, keep = KEEP): Held => (h.newest || h.shown.length <= keep ? h : { shown: h.shown.slice(-keep), start: false });
/** The chat went off the screen: only the newest few stay, so it opens at once the next time. */
export const closed = (h: Held): Held => trimmed(toNewest(h), CHUNK);

export const added = (h: Held, m: Message): Held => onNewest(h, (list) => merge(list, [m]));
/** Changes a message wherever it is held. One that is not held is not added: it would sit alone, with a hole between it and the rest. */
export function changed(h: Held, id: string, f: (m: Message) => Message): Held {
  const swap = (list: Message[]): Message[] => (list.some((m) => m.id === id) ? list.map((m) => (m.id === id ? f(m) : m)) : list);
  return { ...h, shown: swap(h.shown), ...(h.newest ? { newest: swap(h.newest) } : {}) };
}

/**
 * The newest page from the server. When it does not reach back to what is held, too much was missed in between: the old messages stay only for
 * whoever is reading them.
 */
export function withNewest(h: Held, page: Message[], more: boolean, reading: boolean): Held {
  const first = page[0];
  if (!first) return h;
  const list = newestOf(h);
  const old = list.filter((m) => m.createdAt < first.createdAt);
  if (old.length === 0 || !more || list.some((m) => m.id === first.id)) {
    const all = merge(list, page);
    return h.newest ? { ...h, newest: all } : { shown: all, start: !more || (h.start && list.length > 0) };
  }
  const rest = merge(list.slice(old.length), page);
  if (h.newest) return { ...h, newest: rest };
  return reading ? { shown: old, start: h.start, newest: rest } : { shown: rest, start: false };
}

/** A page from before the oldest message on screen. */
export function withOlder(h: Held, page: Message[], more: boolean): Held {
  const all = merge(page, h.shown);
  if (h.newest || all.length <= KEEP) return { ...h, shown: all.slice(0, KEEP), start: !more };
  // the reader leaves the newest messages behind
  return { shown: all.slice(0, KEEP), start: !more, newest: h.shown.slice(-CHUNK) };
}

/** One stretch of the two when they touch. */
function joined(shown: Message[], start: boolean, newest: Message[], more: boolean): Held | null {
  const end = shown[shown.length - 1];
  if (!end) return { shown: newest, start: false };
  if (more && (!newest[0] || end.createdAt < newest[0].createdAt)) return null;
  const goesBack = !newest[0] || shown[0]!.createdAt < newest[0].createdAt ? start : false;
  return trimmed({ shown: merge(shown, newest), start: goesBack });
}

/** A page from after the newest message on screen, while that is in the past. */
export function withNewer(h: Held, page: Message[], more: boolean): Held {
  if (!h.newest) return h;
  const all = merge(h.shown, page);
  return joined(all, h.start, h.newest, more) ?? { ...h, shown: all.slice(-KEEP), start: h.start && all.length <= KEEP };
}

/** The stretch around one message, to show it. */
export function at(h: Held, page: Message[], older: boolean, newer: boolean): Held {
  const newest = newestOf(h);
  return joined(page, !older, newest, newer) ?? { shown: page, start: !older, newest };
}
