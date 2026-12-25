import { expect, test, type Page } from '@playwright/test';

// Needs the dev server (HEARTH_URL), so the page can import the call store as a module. A poster image stands in for the video.
async function signIn(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('ember.appearanceSetup', 'done'));
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /New chat/ })).toBeVisible();
}

async function fakeCall(page: Page, n: number, minimized = false): Promise<void> {
  await page.evaluate(async ({ n, minimized }) => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path); // eslint-disable-line
    const { useCall } = await load('/src/lib/call.ts');
    const { useStore } = await load('/src/lib/store.ts');
    while (!useStore.getState().rooms.length) await new Promise((r) => setTimeout(r, 50)); // the chats come in after the sign-in
    const colors = ['#2a6', '#a42', '#46b', '#b84', '#7a3', '#d37', '#389', '#c52', '#5a8'];
    const track = (i: number) => {
      const c = document.createElement('canvas');
      c.width = 640; c.height = 480;
      const g = c.getContext('2d')!;
      g.fillStyle = colors[i % colors.length]!; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText('P' + i + ' LEFT', 20, 80); g.fillText('RIGHT', 480, 460);
      const url = c.toDataURL();
      return { attach: (el: HTMLVideoElement) => { el.poster = url; return el; }, detach: () => undefined };
    };
    const people = Array.from({ length: n }, (_, i) => ({ identity: `u${i}:d`, userId: `u${i}`, name: i === 0 ? 'Me' : `Person ${i}`, isLocal: i === 0, micOn: i % 3 !== 2, camOn: true, speaking: i === 1, camera: track(i) as never }));
    useCall.setState({ phase: 'connected', roomId: (await load('/src/lib/store.ts')).useStore.getState().rooms[0]!.id, startedAt: Date.now() - 65000, people, minimized, micOn: true, camOn: true, canFlip: true });
  }, { n, minimized });
}

for (const n of [2, 3, 5, 7]) {
  test(`call layout with ${n} people`, async ({ page }, info) => {
    await signIn(page);
    await fakeCall(page, n);
    await expect(page.locator('.tile')).toHaveCount(n);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/${info.project.name}-call-${n}.png` });
    const tiles = await page.locator('.tile').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    for (const [w, h] of tiles) { expect(w!).toBeGreaterThan(140); expect(h!).toBeGreaterThan(140); }
  });
}

test('mute somebody for yourself on their picture', async ({ page }, info) => {
  await signIn(page);
  await fakeCall(page, 3);
  await expect(page.locator('.tile-mute')).toHaveCount(2); // never on your own
  const tile = page.locator('.tile').nth(1);
  if (info.project.name === 'desktop') await tile.hover();
  const mute = tile.getByRole('button', { name: 'Mute Person 1 for me' });
  await expect(mute).toHaveCSS('opacity', '1');
  await page.screenshot({ path: `test-results/${info.project.name}-call-mute.png` });
  await mute.click();
  // the press reaches the sound, not the tile's own menu under it
  await expect(page.locator('.call-panel.person')).toHaveCount(0);
  expect(await page.evaluate(async (path) => ((await import(/* @vite-ignore */ path)) as { isMutedForMe: (id: string) => boolean }).isMutedForMe('u1:d'), '/src/lib/call.ts')).toBe(true);
});

test('fit or fill, and the small window', async ({ page }, info) => {
  await signIn(page);
  await fakeCall(page, 3);
  const first = page.locator('.tile').nth(1);
  await expect(first).not.toHaveClass(/contain/);
  await page.getByRole('button', { name: 'Call settings' }).click();
  await page.getByRole('radio', { name: 'Fit', exact: true }).click();
  await expect(first).toHaveClass(/contain/);
  await page.getByRole('radio', { name: 'Fill', exact: true }).click();
  await expect(first).not.toHaveClass(/contain/);
  await page.locator('.call-away').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Back to chats', exact: true }).click();
  await expect(page.locator('.call.mini')).toBeVisible();
  await expect(page.getByRole('button', { name: /New chat/ })).toBeVisible();
  await page.screenshot({ path: `test-results/${info.project.name}-call-mini.png` });
  await page.locator('.mini-view').click();
  await expect(page.locator('.tiles')).toBeVisible();
});

for (const [width, height] of [[1366, 768], [1280, 720], [390, 844], [844, 390]]) {
  test(`share stage retains presenter camera at ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width: width!, height: height! });
    await signIn(page);
    await fakeCall(page, 3);
    await page.evaluate(async () => {
      const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
      const { useCall } = await load('/src/lib/call.ts');
      useCall.setState((s: any) => ({ people: s.people.map((p: any, i: number) => i === 1 ? { ...p, screen: p.camera } : p) }));
    });
    await expect(page.locator('.tile')).toHaveCount(4);
    await expect(page.locator('.tiles')).toHaveClass(/focused/);
    await page.locator('.tile').first().dblclick();
    await expect(page.locator('.tiles')).not.toHaveClass(/focused/);
    await page.locator('.tile').first().dblclick();
    await expect(page.locator('.tiles')).toHaveClass(/focused/);
    await page.screenshot({ path: `test-results/${info.project.name}-share-${width}x${height}.png` });
  });
}

for (const [width, height] of [[390, 664], [844, 390]]) {
  test(`decoded video fills tiles through focus and minimize at ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width: width!, height: height! });
    await signIn(page);
    await fakeCall(page, 2);
    await page.evaluate(async () => {
      const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
      const { useCall } = await load('/src/lib/call.ts');
      const video = () => ({ attach: (el: HTMLVideoElement) => {
        el.src = '/tests/call-video.mp4'; el.loop = true; void el.play(); return el;
      }, detach: (el: HTMLVideoElement) => { el.pause(); el.removeAttribute('src'); el.load(); } });
      useCall.setState((s: any) => ({ people: s.people.map((p: any) => ({ ...p, camera: video() })) }));
    });
    const picturesFill = async () => {
      await expect.poll(() => page.locator('.tile video').evaluateAll((els) => els.every((v) => (v as HTMLVideoElement).readyState >= 2 && !(v as HTMLVideoElement).paused))).toBe(true);
      const sizes = await page.locator('.tile video').evaluateAll((els) => els.map((v) => {
        const a = v.getBoundingClientRect(), b = v.parentElement!.getBoundingClientRect();
        return Math.max(Math.abs(a.x-b.x), Math.abs(a.y-b.y), Math.abs(a.width-b.width), Math.abs(a.height-b.height));
      }));
      for (const difference of sizes) expect(difference).toBeLessThan(2);
    };
    await picturesFill();
    await page.locator('.tile').nth(1).dblclick();
    await picturesFill();
    await page.screenshot({ path: `test-results/${info.project.name}-decoded-focus-${width}.png` });
    await page.getByRole('button', { name: 'Back to chats', exact: true }).click();
    const mini = page.locator('.call.mini');
    await expect(mini.locator('video')).toHaveJSProperty('paused', false);
    const card = await mini.boundingBox();
    expect(card!.width).toBeLessThanOrEqual(241);
    expect(card!.height).toBeLessThan(height! - 90);
    await page.screenshot({ path: `test-results/${info.project.name}-decoded-mini-${width}.png` });
    await mini.locator('.mini-actions').getByRole('button', { name: 'Return to the call' }).click();
    await picturesFill();
  });
}
