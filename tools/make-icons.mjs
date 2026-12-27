// Renders public/icon.svg into the PNG icons a browser and an installed web app need.
//   HEARTH_CHROMIUM=<path to Chromium> node tools/make-icons.mjs
// Both svgs come from tools/app-icon/make.mjs in hearth-live-messenger: change the drawing there, not here.
// favicon.svg is the simpler drawing for tiny sizes. The svg keeps its tile in <rect id="tile"> and the drawing in <g id="art">, both in a 256 x 256 box.
// After changing the icon, raise the ?v= number in index.html so browsers drop the one they saved.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync('public/icon.svg', 'utf8');
const tiny = readFileSync('public/favicon.svg', 'utf8');
const colour = /<rect id="tile"[^>]*fill="([^"]+)"/.exec(svg)?.[1];
if (!colour || !svg.includes('<g id="art"')) throw new Error('public/icon.svg needs #tile and #art');

// Phones cut their own shape out of the last two, so their tile fills the square. art: size of the drawing;
// a maskable icon must keep it inside the middle 80%, and sits a little lower because it is often cut round.
const icons = [
  { name: 'favicon-32', size: 32, from: tiny },
  { name: 'icon-192', size: 192 },
  { name: 'icon-512', size: 512 },
  { name: 'maskable-512', size: 512, art: 0.82 },
  { name: 'apple-touch-icon', size: 180, art: 1 },
];

const browser = await chromium.launch({ executablePath: process.env.HEARTH_CHROMIUM });
const page = await browser.newPage();
for (const { name, size, art, from = svg } of icons) {
  const drawn = art === undefined ? from : from
    .replace(/<rect id="tile"[^>]*>/, `<rect width="256" height="256" fill="${colour}"/><g transform="translate(${128 + (name.startsWith('maskable') ? 2 : 0)} ${128 + (name.startsWith('maskable') ? 3 : 0)}) scale(${art}) translate(-128 -128)">`)
    .replace('</svg>', '</g></svg>');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${drawn}`);
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true });
  console.log(name, size);
}
await browser.close();
