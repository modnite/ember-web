# Deploy

The site is static. Caddy on the OMV box serves `/opt/ember-web/site` on port 8093 and proxies `/api` and `/ws` to Hearth. `lan-caddy` routes `hearth.cdsrv.com` to that port, and `ember.cdsrv.com`, the address from before the move. A Cloudflare tunnel public hostname for each points to `https://localhost:443` with No TLS Verify on.

```bash
npm run build
tar czf ember-web-dist.tgz -C dist .
scp ember-web-dist.tgz cdsrv:/tmp/
ssh cdsrv 'cd /opt/ember-web && rm -rf site/* && tar xzf /tmp/ember-web-dist.tgz -C site'
```

Check that `sw.js` and `manifest.webmanifest` are served with `Cache-Control: no-store`.

The Caddy config for the box is in `deploy/Caddyfile`. Noto emoji pictures are copied in at build time.

On the old address `/sw.js` is `public/moved/sw.js`, which removes the installed app's worker there and sends open pages to the new address. Every other page is redirected. `/api` and `/ws` keep working on both.
