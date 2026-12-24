/** Whether notifications leave out what the message says. The service worker can't read the page's settings, so it is kept in a cache they share. */
const STORE = 'hearth-settings';
const KEY = '/hide-text';

export async function hideText(on: boolean): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const c = await caches.open(STORE);
    if (on) await c.put(KEY, new Response('1')); else await c.delete(KEY);
  } catch { /* no storage in this browser: notifications stay as they were */ }
}

export const textHidden = async (): Promise<boolean> => { try { return !!(await (await caches.open(STORE)).match(KEY)); } catch { return false; } };
