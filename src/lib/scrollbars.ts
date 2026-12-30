/** Firefox lets a page colour its scrollbar but not shape it, and hides it on most systems. There Hearth draws the desktop app's slim bar itself,
 *  over the right edge of whatever scrolls; every other browser gets it from the style sheet (::-webkit-scrollbar). */

const SCROLLERS = '.scroll, .messages, .sheet .body, .mp-grid, .mention-list, .pop, .tiles .strip, .call-panel, .lobby, .login-wrap, .shared-body, .v-pages, .v-text';
const EDGE = 2;
const SHORTEST = 28;

/** Where the bar sits in a box `seen` tall that holds `all`, scrolled down by `top`; null when all of it is in sight. */
export function barAt(seen: number, all: number, top: number): { y: number; height: number } | null {
  if (all <= seen + 1 || seen < SHORTEST + 2 * EDGE) return null;
  const room = seen - 2 * EDGE;
  const height = Math.max(SHORTEST, (room * seen) / all);
  return { y: EDGE + (room - height) * Math.min(1, Math.max(0, top / (all - seen))), height };
}

export function drawScrollbars(): void {
  if (CSS.supports('selector(::-webkit-scrollbar)') || !window.matchMedia('(hover: hover)').matches) return;
  const bars = new Map<HTMLElement, HTMLElement>();

  const place = (box: HTMLElement): void => {
    const bar = bars.get(box);
    if (!bar) return;
    const at = barAt(box.clientHeight, box.scrollHeight, box.scrollTop);
    bar.hidden = !at;
    if (!at) return;
    // A sibling of the box, so what covers the box covers its bar too.
    const look = getComputedStyle(box);
    bar.style.position = look.position === 'fixed' ? 'fixed' : 'absolute';
    bar.style.zIndex = look.position === 'static' ? '' : look.zIndex;
    bar.style.left = `${box.offsetLeft + box.clientLeft + box.clientWidth - 5 - EDGE}px`;
    bar.style.top = `${box.offsetTop + box.clientTop + at.y}px`;
    bar.style.height = `${at.height}px`;
    // The call panels are centred by moving them over.
    bar.style.transform = look.transform;
  };

  const sizes = new ResizeObserver((all) => { for (const e of all) place(e.target as HTMLElement); });

  const add = (box: HTMLElement): void => {
    const bar = document.createElement('div');
    bar.className = 'own-bar';
    bar.setAttribute('aria-hidden', 'true');
    box.dataset.bar = '';
    box.parentElement!.append(bar);
    bars.set(box, bar);
    box.addEventListener('scroll', () => place(box), { passive: true });
    box.addEventListener('pointerenter', () => place(box));
    sizes.observe(box);
    let from: { y: number; top: number } | null = null;
    bar.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      from = { y: e.clientY, top: box.scrollTop };
    });
    bar.addEventListener('pointermove', (e) => {
      if (from) box.scrollTop = from.top + ((e.clientY - from.y) * (box.scrollHeight - box.clientHeight)) / (box.clientHeight - 2 * EDGE - bar.offsetHeight);
    });
    const end = (): void => { from = null; };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    bar.addEventListener('wheel', (e) => { box.scrollTop += e.deltaMode ? e.deltaY * 20 : e.deltaY; }, { passive: true });
  };

  let due = 0;
  const look = (): void => {
    due = 0;
    for (const [box, bar] of bars) if (!box.isConnected || !bar.isConnected) { bar.remove(); sizes.unobserve(box); bars.delete(box); }
    for (const box of document.querySelectorAll<HTMLElement>(SCROLLERS)) if (!bars.has(box)) add(box);
    for (const box of bars.keys()) place(box);
  };
  const soon = (): void => { due ||= requestAnimationFrame(look); };
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
  // A picture that comes in makes what it is in taller.
  document.addEventListener('load', soon, true);
  window.addEventListener('resize', soon);
  soon();
}
