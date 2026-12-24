import { useCall } from './call';
import { realtime } from './realtime';
import { STORED } from './storedNames';

/** After this long without a touch, a key or the mouse this browser says it is idle; the server turns the person Away once every one of their devices is. */
export const IDLE_AFTER = 20 * 60_000;
const KEY = `${STORED}.seen`;

export const isIdle = (last: number, now: number, inCall: boolean): boolean => !inCall && now - last >= IDLE_AFTER;

let started = false;
/** Watch for activity in any tab of this browser. */
export function watchIdle(): void {
  if (started) return;
  started = true;
  let last = Date.now();
  let told = false;
  let shared = 0;
  const say = (): void => {
    const idle = isIdle(last, Date.now(), useCall.getState().phase !== 'idle');
    if (idle !== told) { told = idle; realtime.send({ t: 'presence.idle', idle }); }
  };
  const seen = (): void => {
    last = Date.now();
    if (last - shared > 10_000) { shared = last; try { localStorage.setItem(KEY, String(last)); } catch { /* this tab alone then */ } }
    if (told) say();
  };
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'focus']) window.addEventListener(e, seen, { passive: true, capture: true });
  window.addEventListener('storage', (e) => { if (e.key === KEY) { last = Math.max(last, Number(e.newValue) || 0); if (told) say(); } });
  window.setInterval(say, 30_000);
  realtime.on((f) => { if (f.t === 'ready' && told) realtime.send({ t: 'presence.idle', idle: true }); });
}
