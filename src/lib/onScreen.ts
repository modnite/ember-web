import { realtime } from './realtime';

/** Hearth is in front and in use here. A tab behind another window, or a call floating while the page is hidden, is not. */
export const inFront = (d: Pick<Document, 'visibilityState' | 'hasFocus'> = document): boolean => d.visibilityState === 'visible' && d.hasFocus();

let started = false;
/** Tells the server whether this page is in front: it sends no notifications to a person's browsers while one is. */
export function watchOnScreen(): void {
  if (started) return;
  started = true;
  let told: boolean | null = null;
  const say = (): void => {
    const visible = inFront();
    if (visible !== told) { told = visible; realtime.send({ t: 'presence.visibility', visible }); }
  };
  document.addEventListener('visibilitychange', say);
  window.addEventListener('focus', say);
  window.addEventListener('blur', say);
  realtime.on((f) => { if (f.t === 'ready') { told = null; say(); } });
}
