// Served as /sw.js on the old address. It takes the place of the installed app's worker there, tidies up its saved pages, and sends every
// open page to the new address. Settings and keys in the browser's storage are left alone.
const HOME = 'https://hearth.cdsrv.com';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) await caches.delete(name);
    await self.clients.claim();
    const pages = await self.clients.matchAll({ type: 'window' });
    await self.registration.unregister();
    for (const page of pages) {
      const at = new URL(page.url);
      await page.navigate(HOME + at.pathname + at.search + at.hash).catch(() => undefined);
    }
  })());
});
