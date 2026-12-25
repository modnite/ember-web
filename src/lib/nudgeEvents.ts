/** A line in a chat saying someone nudged. Several in a row from one person are one line with a count ("Alex sent a nudge ×5"). */
export interface RoomEvent {
  id: string;
  text: string;
  at: number;
  /** For a nudge: who sent it and how many the line stands for. */
  who?: string;
  count?: number;
}

/** The same person nudging again within a minute of their last nudge raises the count of that line and moves it down to now, also when others nudged in between. */
export const NUDGE_MERGE_MS = 60_000;
const MAX_EVENTS = 30;

/** `events` is oldest first. `name` is what the line says ("You", "Alex"), `n` how many nudges came in together. */
export function addNudgeEvent(events: RoomEvent[], who: string, name: string, now: number, id: string, n = 1): RoomEvent[] {
  const last = events.filter((e) => e.who === who && e.count).pop();
  const going = last && now - last.at < NUDGE_MERGE_MS ? last : null;
  const count = (going?.count ?? 0) + n;
  const line = { id: going?.id ?? id, text: count > 1 ? `${name} sent a nudge ×${count}` : `${name} sent a nudge`, at: now, who, count };
  return [...events.filter((e) => e !== going), line].slice(-MAX_EVENTS);
}
