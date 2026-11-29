/**
 * A chat is muted while `until` is in the future, and for ever when it is -1 (muted until
 * turned off). `null`, absent, or a moment already past means not muted. One helper, so a
 * new surface cannot quietly treat the -1 sentinel as unmuted.
 */
export function isMuted(until: number | null | undefined, now: number = Date.now()): boolean {
  return until === -1 || (typeof until === 'number' && until > now);
}
