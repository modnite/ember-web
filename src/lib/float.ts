import { create } from 'zustand';
import { setMinimized, useCall } from './call';
import { usePrefs } from './prefs';

/** The call in a small window of its own that stays above every other window (Chrome and Edge on a computer). */
export const canFloat = (): boolean => !!window.documentPictureInPicture;

export const useFloat = create<{ win: Window | null }>()(() => ({ win: null }));

/** Set when the browser floated the call because its tab was left. Coming back puts the call as it was. */
let undo: (() => void) | null = null;

const inCall = (): boolean => { const { phase } = useCall.getState(); return phase === 'connected' || phase === 'connecting'; };

/** The new window starts empty: it gets the page's styles and its look. */
function dress(win: Window): void {
  const doc = win.document;
  for (const el of document.querySelectorAll<HTMLElement>('style, link[rel="stylesheet"]')) {
    const copy = doc.importNode(el, true);
    if (el instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = el.href;
    doc.head.append(copy);
  }
  for (const a of document.documentElement.attributes) doc.documentElement.setAttribute(a.name, a.value);
  doc.title = document.title;
}

/** Only works right after a click, or when the browser asks for it. False when the browser says no. */
export async function openFloat(): Promise<boolean> {
  if (useFloat.getState().win) return true;
  try {
    const win = await window.documentPictureInPicture!.requestWindow({ width: 340, height: 260 });
    if (!inCall()) { win.close(); return false; }
    dress(win);
    win.addEventListener('pagehide', () => { undo = null; useFloat.setState({ win: null }); });
    useFloat.setState({ win });
    setMinimized(true);
    return true;
  } catch {
    return false;
  }
}

export function closeFloat(): void {
  const { win } = useFloat.getState();
  if (!win) return;
  win.close();
  useFloat.setState({ win: null });
}

/** Back to the chats: the call goes on in its own window when that is wanted, or else in the corner of the page. */
export function leaveCallScreen(): void {
  setMinimized(true);
  if (usePrefs.getState().keepOnTop && canFloat()) void openFloat();
}

export function returnToCall(): void {
  closeFloat();
  setMinimized(false);
  window.focus();
}

/** Floats the call when its tab is left, where the browser offers that, and tidies up when the call ends. */
export function watchFloat(): void {
  if (!canFloat()) return;
  let offered = false;
  const look = (): void => {
    if (!inCall()) closeFloat();
    const want = inCall() && usePrefs.getState().keepOnTop;
    if (want === offered) return;
    offered = want;
    try {
      navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, want ? () => {
        if (useFloat.getState().win) return;
        const { minimized } = useCall.getState();
        void openFloat().then((open) => { if (open) undo = () => setMinimized(minimized); });
      } : null);
    } catch { /* this browser only floats it on a click */ }
  };
  useCall.subscribe(look);
  usePrefs.subscribe(look);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !undo) return;
    const back = undo;
    closeFloat();
    back();
  });
}
