import { expect, test, type Page } from '@playwright/test';

async function openChat(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Weekend plans/ }).click();
  await expect(page.getByRole('log')).toBeVisible();
}

/** From Settings to the chat again: on a computer it is still open beside them. */
async function backToChat(page: Page): Promise<void> {
  if (await page.getByRole('log').isVisible()) return;
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: /Chats$/ }).click();
  await page.locator('.row', { hasText: 'Weekend plans' }).first().click();
}

const panel = (page: Page) => page.getByRole('region', { name: 'Emoji, GIFs and stickers' });
const toggle = (page: Page) => page.getByRole('button', { name: /Emoji, GIFs and stickers|Keyboard/ }).first();

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('ember.appearanceSetup', 'done')));

test('emoji pictures in messages, the emoji grid and jumbo emoji', async ({ page }, info) => {
  await openChat(page);
  await toggle(page).click();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('searchbox', { name: 'Search emoji' }).fill('heart');
  await panel(page).locator('.emoji-grid button').first().click();
  const box = page.getByRole('textbox', { name: 'Message' });
  await expect(box).toHaveValue(/.+/);
  await page.screenshot({ path: `test-results/${info.project.name}-panel-emoji.png` });
  await box.fill('');
  // Typing again closes the panel, like the messengers.
  await expect(panel(page)).toBeHidden();
  await box.fill('see you 😀😀 soon');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const bubble = page.locator('.bubble .text', { hasText: 'see you' }).last();
  await expect(bubble.locator('img.emoji')).toHaveCount(2);
  await expect.poll(() => bubble.locator('img.emoji').first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await box.fill('🎉');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.bubble .text.jumbo img.emoji').last()).toBeVisible();
  await page.screenshot({ path: `test-results/${info.project.name}-emoji-messages.png` });
});

test('stickers and GIFs: add, keep, send, and show without a bubble', async ({ page }, info) => {
  await openChat(page);
  await toggle(page).click();
  await panel(page).getByRole('tab', { name: 'Stickers' }).click();
  await panel(page).getByRole('tab', { name: 'Favourites' }).click();
  await panel(page).locator('input[type=file]').setInputFiles('tests/fixtures/face.png');
  const tile = panel(page).getByRole('button', { name: 'Sticker', exact: true }).first();
  await expect(tile).toBeVisible();
  await page.screenshot({ path: `test-results/${info.project.name}-panel-stickers.png` });
  // A click shows it large and sends nothing. Back leads to the same shelf, Send sends it.
  let sent = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && /\/rooms\/[^/]+\/stickers$/.test(r.url())) sent += 1; });
  await tile.click();
  const look = panel(page).getByRole('group', { name: 'Preview' });
  await expect.poll(() => look.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await page.screenshot({ path: `test-results/${info.project.name}-look-sticker.png` });
  await look.getByRole('button', { name: 'Back' }).click();
  await expect(look).toBeHidden();
  expect(sent).toBe(0);
  await tile.click();
  await look.getByRole('button', { name: 'Send' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('.bubble.sticker').last()).toBeVisible();
  expect(sent).toBe(1);

  await toggle(page).click();
  await panel(page).getByRole('tab', { name: 'GIFs' }).click();
  await panel(page).locator('input[type=file]').setInputFiles('tests/fixtures/spin.gif');
  await expect(panel(page).getByRole('button', { name: 'GIF', exact: true }).first()).toBeVisible();
  await page.screenshot({ path: `test-results/${info.project.name}-panel-gifs.png` });
  await panel(page).getByRole('button', { name: 'GIF', exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/${info.project.name}-look-gif.png` });
  await look.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('img[alt^="gif-"]').last()).toBeVisible();

  // The sticker can be saved again from the chat.
  await page.locator('.bubble.sticker').last().click({ button: 'right' });
  await expect(page.getByText(/favourites/i).first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/${info.project.name}-sticker-menu.png` });
});

test('GIF search goes through the server and says whose search it is', async ({ page }) => {
  await page.route('**/api/gifs/status*', (r) => r.fulfill({ json: { enabled: true, provider: 'klipy', placeholder: 'Search KLIPY' } }));
  await page.route('**/api/gifs/trending*', (r) => r.fulfill({ json: { items: [], results: [], next: null } }));
  await openChat(page);
  await toggle(page).click();
  await panel(page).getByRole('tab', { name: 'GIFs' }).click();
  await expect(panel(page).getByPlaceholder('Search KLIPY')).toBeVisible();
});

test('a GIF from the search shows large, and the one that was shown is sent', async ({ page }) => {
  const picture = (name: string) => ({ url: `/${name}.gif`, width: 120, height: 90 });
  await page.route('**/api/gifs/status*', (r) => r.fulfill({ json: { enabled: true, provider: 'klipy', placeholder: 'Search KLIPY' } }));
  await page.route('**/api/gifs/trending*', (r) => r.fulfill({ json: { items: [{ id: 'look1', title: 'spin', preview: picture('small'), full: { ...picture('full'), mime: 'image/gif' } }], page: 1, hasNext: false } }));
  let fetched = 0;
  await page.route(/\/(small|full)\.gif$/, (r) => { if (r.request().url().includes('full')) fetched += 1; return r.fulfill({ path: 'tests/fixtures/spin.gif', contentType: 'image/gif' }); });
  await openChat(page);
  await toggle(page).click();
  await panel(page).getByRole('tab', { name: 'GIFs' }).click();
  await panel(page).getByRole('button', { name: 'spin' }).click();
  const look = panel(page).getByRole('group', { name: 'Preview' });
  await expect(look.locator('img')).toHaveAttribute('src', /^blob:/);
  await page.keyboard.press('Escape');
  await expect(look).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'spin' }).click();
  await expect(look.locator('img')).toHaveAttribute('src', /^blob:/);
  await look.getByRole('button', { name: 'Send' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('img[alt="gif-look1.gif"]').last()).toBeVisible();
  expect(fetched).toBe(2);
});

test('more reactions from the emoji grid', async ({ page }) => {
  await openChat(page);
  const last = page.locator('.bubble').last();
  await last.click({ button: 'right' });
  await page.getByRole('button', { name: 'More reactions' }).click();
  await page.getByRole('searchbox', { name: 'Search emoji' }).fill('fire');
  await page.locator('.emoji-grid button').first().click();
  await expect(page.locator('.reactions .reaction img.emoji').last()).toBeVisible();
});

test('appearance: black theme, accent colour and wallpaper apply and stay', async ({ page }, info) => {
  await openChat(page);
  await page.goto('/#/settings');
  const root = page.locator('html');
  await page.getByRole('button', { name: /^Theme/ }).click();
  await page.getByRole('radio', { name: /^Black/ }).click();
  await expect(root).toHaveAttribute('data-black', '1');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())).toBe('#000000');
  await page.getByRole('button', { name: /^Accent colour/ }).click();
  await page.getByRole('radio', { name: 'Blue' }).click();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim())).not.toBe('');
  await expect(page.getByRole('button', { name: /^Accent colour/ })).toContainText('Blue');
  await page.getByRole('button', { name: /^Chat wallpaper/ }).click();
  await expect(page.getByRole('button', { name: /^Chat wallpaper/ })).toContainText('with doodles');
  await page.getByRole('radio', { name: 'Accent colour' }).click();
  await page.getByRole('switch', { name: 'Doodles' }).uncheck();
  await page.locator('#wall-dim').fill('30');
  await expect(page.getByText('Dimming: 30%')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: /^Chat wallpaper/ })).toContainText('Accent colour, no doodles');
  await page.screenshot({ path: `test-results/${info.project.name}-appearance.png` });
  await page.reload();
  await expect(root).toHaveAttribute('data-black', '1');
  await expect(page.getByRole('button', { name: /^Accent colour/ })).toContainText('Blue');
  await backToChat(page);
  await expect.poll(() => page.locator('.messages').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('rgba(0, 0, 0, 0.3)');
  await expect.poll(() => page.locator('.messages').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgb(0, 0, 0)');
  await page.screenshot({ path: `test-results/${info.project.name}-black-chat.png` });
  // back to the defaults for the next test
  await page.evaluate(() => localStorage.removeItem('ember.prefs'));
});

test('videos go out smaller, whole or without their sound', async ({ page }) => {
  await openChat(page);
  type Sent = { id: string; name: string; size: number; mime: string };
  const last = (): Promise<Sent | null> => page.evaluate(async () => {
    const { rooms } = await (await fetch('/api/rooms')).json();
    const a = rooms.find((r: { name: string }) => r.name === 'Weekend plans').lastMessage?.attachments?.[0];
    return a ? { id: a.id, name: a.filename, size: a.size, mime: a.mime } : null;
  });
  const send = async (before: () => Promise<void>): Promise<Sent> => {
    const old = (await last())?.id;
    await page.locator('input[type=file][accept="image/*,video/*"]').first().setInputFiles('tests/fixtures/big.mp4'); // 2.7 MB
    await expect(page.getByRole('button', { name: 'Send in HD' })).toBeVisible();
    await before();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(async () => { const a = await last(); return a && a.id !== old ? a.name : ''; }, { timeout: 40_000 }).toBe('big.mp4');
    await expect(page.getByText(/^Compressing/)).toHaveCount(0);
    return (await last())!;
  };
  const whole = await send(async () => undefined);
  expect(whole.mime).toBe('video/mp4');
  expect(whole.size).toBeLessThan(1_000_000);
  const silent = await send(() => page.getByRole('button', { name: /sound/i }).first().click());
  expect(silent.size).toBeLessThan(whole.size);
});

test('photos go out as Standard (2048) or HD (up to 4096)', async ({ page }) => {
  await openChat(page);
  const widthOfLast = async (): Promise<number> => {
    const img = page.locator('.bubble img[src*="/api/attachments/"]').last();
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    return img.evaluate((i: HTMLImageElement) => i.naturalWidth);
  };
  const send = async (): Promise<void> => {
    await page.locator('input[type=file][accept="image/*,video/*"]').first().setInputFiles('tests/fixtures/big.jpg');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  };
  // The setting follows the account, so an earlier run may have left it on.
  const hd = async (on: boolean): Promise<void> => {
    await page.goto('/#/settings');
    const row = page.getByRole('switch', { name: 'Send photos and videos in HD' });
    await page.waitForTimeout(1500);
    await row.setChecked(on);
    await backToChat(page);
  };
  await hd(false);
  await send();
  await expect.poll(widthOfLast, { timeout: 30_000 }).toBe(2048);
  await hd(true);
  await send();
  await expect.poll(widthOfLast, { timeout: 30_000 }).toBe(3000);
  await hd(false);
  await page.evaluate(() => localStorage.removeItem('ember.prefs'));
});

test('drawers: one at a time, no nudge in the attach drawer while the message box has it, shut by Escape, the dimmed chat and a pull', async ({ page }) => {
  await openChat(page);
  const drawer = page.locator('.drawer');
  await page.getByRole('button', { name: 'Attach' }).click();
  const attach = page.getByRole('group', { name: 'Attach' });
  await expect(attach.getByRole('button', { name: 'File' })).toBeVisible();
  await expect(attach.getByRole('button', { name: 'Nudge' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Nudge' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await page.getByRole('button', { name: 'Emoji, GIFs and stickers' }).click();
  await expect(page.getByRole('tab', { name: 'GIFs' })).toBeVisible();
  await page.getByRole('button', { name: 'Attach' }).click();
  await expect(attach).toBeVisible();
  await expect(page.getByRole('tab', { name: 'GIFs' })).toHaveCount(0);
  await page.locator('.drawer-dim').click({ position: { x: 20, y: 200 } });
  await expect(drawer).toHaveCount(0);
  await page.getByRole('button', { name: 'Emoji, GIFs and stickers' }).click();
  await page.waitForTimeout(300);
  const grab = (await page.locator('.drawer-grab').boundingBox())!;
  await page.mouse.move(grab.x + grab.width / 2, grab.y + 8);
  await page.mouse.down();
  await page.mouse.move(grab.x + grab.width / 2, grab.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect(drawer).toHaveCount(0);
});

test('nudge: the button sends one, and a nudge from someone else shakes the chat and says so', async ({ page, request }) => {
  await openChat(page);
  if (!(await page.getByRole('button', { name: 'Nudge' }).first().isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Attach' }).click();
    await page.getByRole('button', { name: 'Nudge' }).click();
  } else {
    await page.getByRole('button', { name: 'Nudge' }).click();
  }
  // Your own nudge answers at once: the line appears and your chat shakes.
  await expect(page.getByText('You sent a nudge')).toBeVisible({ timeout: 800 });
  await expect(page.locator('.chat')).toHaveClass(/shake/, { timeout: 800 });
  // Another tap straight away counts too (no waiting out a cool-down).
  await page.getByRole('button', { name: 'Nudge' }).first().click();
  await expect(page.getByText('You sent a nudge ×2')).toBeVisible({ timeout: 800 });
  // A message sent after the nudge arrives below it, not above it.
  const tag = `after the nudge ${Date.now()}`;
  await page.getByRole('textbox', { name: 'Message' }).fill(tag);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(tag).last()).toBeVisible();
  const order = await page.evaluate((t) => {
    const log = document.querySelector('[role="log"]')!;
    const all = [...log.querySelectorAll('.event, .bubble .text')];
    const n = all.findIndex((e) => e.textContent?.startsWith('You sent a nudge'));
    const m = all.findIndex((e) => e.textContent?.includes(t));
    return { n, m };
  }, tag);
  expect(order.n).toBeGreaterThanOrEqual(0);
  expect(order.m).toBeGreaterThan(order.n);
  // someone else nudges the same group (a second account on the scratch server)
  const other = await request.post('/api/auth/login', { data: { username: process.env.HEARTH_OTHER ?? 'mira', password: process.env.HEARTH_OTHER_PASS ?? process.env.HEARTH_PASS ?? 'password123' } });
  test.skip(!other.ok(), 'no second account on this server');
  const rooms = (await (await request.get('/api/rooms')).json()) as { rooms: Array<{ id: string; name: string }> };
  const room = rooms.rooms.find((r) => r.name === 'Weekend plans')!;
  const res = await request.post(`/api/rooms/${room.id}/nudge`);
  expect(res.ok()).toBe(true);
  await expect(page.getByText(/sent a nudge/).last()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.chat')).toHaveClass(/shake/);
});

test('search: message text is found and opens at the message', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /New chat/ })).toBeVisible();
  const id = await page.evaluate(async () => (await (await fetch('/api/rooms')).json()).rooms.find((r: { name: string }) => r.name === 'Weekend plans').id);
  await page.request.post(`/api/rooms/${id}/messages`, { data: { body: 'The bakery opens at nine' } });
  await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill('bakery');
  const hit = page.getByRole('region', { name: 'Messages' }).getByRole('button').first();
  await expect(hit).toContainText('bakery');
  await hit.click();
  await expect(page.locator('.bubble-row.flash')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.bubble-row.flash')).toContainText('bakery');
});

async function touch(page: Page, selector: string, steps: Array<{ type: 'pointerdown' | 'pointermove' | 'pointerup'; dx?: number; wait?: number }>): Promise<void> {
  const box = await page.locator(selector).last().boundingBox();
  const x = box!.x + 20;
  const y = box!.y + box!.height / 2;
  for (const s of steps) {
    await page.locator(selector).last().evaluate((el, a) => {
      el.dispatchEvent(new PointerEvent(a.type, { pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true, cancelable: true, clientX: a.x + (a.dx ?? 0), clientY: a.y }));
    }, { type: s.type, x, y, dx: s.dx });
    if (s.wait) await page.waitForTimeout(s.wait);
  }
}

test('message interactions: actions, reply from the menu, select several, swipe to reply, quick forward', async ({ page }, info) => {
  const tag = info.project.name;
  await openChat(page);
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill(`first test line ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await box.fill(`second test line ${tag}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const second = page.locator('.bubble', { hasText: `second test line ${tag}` }).last();
  await expect(second).toBeVisible();

  // The right button opens what can be done with the message.
  await second.locator('.text').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Reply', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More reactions' })).toBeVisible();
  await page.screenshot({ path: `test-results/${info.project.name}-message-menu.png` });
  await page.getByRole('menuitem', { name: 'Reply', exact: true }).click();
  await expect(page.locator('.reply-bar')).toContainText(`second test line ${tag}`);
  await page.getByRole('button', { name: 'Cancel reply' }).click();

  // Long press picks it; a tap on another one adds it.
  await touch(page, `.bubble:has-text("second test line ${tag}")`, [{ type: 'pointerdown', wait: 1000 }, { type: 'pointerup' }]);
  await expect(page.getByRole('toolbar', { name: 'Selected messages' })).toContainText('1 selected');
  await page.locator('.bubble', { hasText: `first test line ${tag}` }).last().locator('.text').click();
  await expect(page.getByRole('toolbar', { name: 'Selected messages' })).toContainText('2 selected');
  await page.screenshot({ path: `test-results/${info.project.name}-message-selected.png` });
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('toolbar', { name: 'Selected messages' })).toHaveCount(0);

  // Swipe to the right replies.
  await touch(page, `.bubble:has-text("second test line ${tag}")`, [{ type: 'pointerdown' }, { type: 'pointermove', dx: 40 }, { type: 'pointermove', dx: 130 }, { type: 'pointerup', dx: 130 }]);
  await expect(page.locator('.reply-bar')).toContainText(`second test line ${tag}`);
  await page.getByRole('button', { name: 'Cancel reply' }).click();

  // Pictures have a forward button beside them.
  await page.locator('input[type=file][accept="image/*,video/*"]').first().setInputFiles('tests/fixtures/face.png');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const fwd = page.getByRole('button', { name: 'Forward', exact: true }).last();
  await expect(fwd).toBeVisible();
  await fwd.click();
  await expect(page.getByText('Forward to')).toBeVisible();
});

test('Signal sticker packs: search, open a pack, send a sticker', async ({ page }, info) => {
  await openChat(page);
  await toggle(page).click();
  await panel(page).getByRole('tab', { name: 'Stickers' }).click();
  await panel(page).getByRole('tab', { name: 'Get packs' }).click();
  await panel(page).getByText('Signal', { exact: true }).click();
  await panel(page).getByRole('searchbox', { name: 'Search Signal packs' }).fill('scooby');
  const pack = panel(page).locator('.sig-pack').first();
  await expect(pack).toBeVisible({ timeout: 30_000 });
  await expect(pack).toBeEnabled({ timeout: 30_000 });
  await expect.poll(() => pack.locator('img').count(), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: `test-results/${info.project.name}-signal-packs.png` });
  await pack.click();
  await expect(panel(page).getByRole('button', { name: 'Back to the packs' })).toBeVisible();
  const tile = panel(page).locator('.mp-grid.stickers .mp-tile').first();
  await expect.poll(() => tile.locator('img').count(), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: `test-results/${info.project.name}-signal-pack.png` });
  const before = await page.locator('img[alt^="sticker-signal-"]').count();
  await tile.dispatchEvent('click');
  await panel(page).getByRole('group', { name: 'Preview' }).getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('img[alt^="sticker-signal-"]')).toHaveCount(before + 1, { timeout: 30_000 });
  await expect.poll(() => page.locator('img[alt^="sticker-signal-"]').last().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
});

test.describe('without cookies', () => {
  test.use({ serviceWorkers: 'block' });

  test('sign-in explains when the browser does not keep the session cookie', async ({ page }) => {
    // A browser that blocks cookies: the sign-in works but the next request carries no session, so the server answers 401.
    await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' }));
    await page.goto('/');
    await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
    await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('did not keep the sign-in');
    await expect(page.getByRole('alert')).toContainText('Block All Cookies');
    await expect(page.getByPlaceholder('Hearth username')).toBeVisible();
  });
});

test('mentions: @ lists the group members, an email does not, and a mention is highlighted', async ({ page }) => {
  await openChat(page);
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.click();
  await box.pressSequentially('@');
  const list = page.getByRole('listbox', { name: 'Mention someone' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('option')).not.toHaveCount(0);
  await box.pressSequentially('mi');
  await expect(list.getByRole('option')).toHaveCount(1);
  await expect(list.getByRole('option').first()).toContainText('Mira');
  await box.press('Enter');
  await expect(list).toBeHidden();
  await expect(box).toHaveValue('@Mira ');
  // an address with an @ in it never opens the list
  await box.fill('');
  await box.pressSequentially('mail anna@');
  await expect(list).toBeHidden();
  await box.fill('');
  const tag = `hello @Mira ${Date.now()}`;
  await box.fill(tag);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.bubble .mention', { hasText: '@Mira' }).last()).toBeVisible();
});

test('shared pictures, files and voice, and the viewer', async ({ page }) => {
  await openChat(page);
  const phone = await page.getByRole('button', { name: 'More', exact: true }).first().isVisible() && !(await page.getByRole('button', { name: 'Shared', exact: true }).isVisible());
  if (phone) await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.getByText('Shared', { exact: true }).last().click();
  const grid = page.locator('.shared-grid').first();
  await expect(grid).toBeVisible({ timeout: 10_000 });
  await expect(grid.locator('.shared-cell').first()).toBeVisible();
  await grid.locator('.shared-cell').first().click();
  await expect(page.locator('.viewer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Files', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Files', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.shared-grid')).toHaveCount(0, { timeout: 8000 });
});

test('archive from the chat list: right click, archive, find it under Archived, bring it back', async ({ page, request }, info) => {
  // A group of its own, so the three browsers running together do not archive the same chat.
  const login = await request.post('/api/auth/login', { data: { username: process.env.HEARTH_USER ?? 'me', password: process.env.HEARTH_PASS ?? 'password123' } });
  expect(login.ok()).toBe(true);
  const name = `Archive check ${info.project.name} ${Date.now()}`;
  const made = await request.post('/api/rooms', { data: { name, memberIds: [] } });
  expect(made.ok()).toBe(true);
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const row = page.getByRole('button', { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await expect(row).toBeHidden();
  await page.getByRole('button', { name: /^Archived \(/ }).click();
  await expect(row).toBeVisible();
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Unarchive', exact: true }).click();
  await expect(row).toBeHidden();
});

test('desktop app: a chat opens in its own window unless that is switched off, and a chat window shows only the chat', async ({ page, request }) => {
  // Stands in for the desktop shell: it records what the page asks of it.
  await page.addInitScript(() => {
    const w = window as unknown as { __calls: Array<[string, unknown]>; __TAURI_INTERNALS__: unknown };
    w.__calls = [];
    w.__TAURI_INTERNALS__ = { invoke: (c: string, a: unknown) => { w.__calls.push([c, a]); return Promise.resolve(); } };
  });
  const calls = (): Promise<Array<[string, Record<string, string>]>> => page.evaluate(() => (window as unknown as { __calls: Array<[string, Record<string, string>]> }).__calls);
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const row = page.getByRole('button', { name: /Weekend plans/ });
  // On by default: the click asks the shell for a window and the page stays on the list.
  await row.click();
  await expect.poll(async () => (await calls()).filter(([c]) => c === 'open_chat_window').length).toBe(1);
  expect((await calls()).find(([c]) => c === 'open_chat_window')![1].title).toBe('Weekend plans');
  await expect(page.getByRole('log')).toHaveCount(0);
  // The right-click menu offers the window and archiving.
  await row.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Open', exact: true }).click();
  await expect.poll(async () => (await calls()).filter(([c]) => c === 'open_chat_window').length).toBe(2);
  // Switched off: the chat opens in the one window.
  await page.getByRole('button', { name: /Settings/ }).first().click();
  await page.getByRole('switch', { name: 'Chats in their own windows' }).uncheck();
  await page.getByRole('button', { name: /^(\d+ )?Chats$/ }).first().click();
  await row.click();
  await expect(page.getByRole('log')).toBeVisible();
  // A chat window: just the chat, named after it.
  const login = await request.post('/api/auth/login', { data: { username: process.env.HEARTH_USER ?? 'me', password: process.env.HEARTH_PASS ?? 'password123' } });
  expect(login.ok()).toBe(true);
  const rooms = (await (await request.get('/api/rooms')).json()) as { rooms: Array<{ id: string; name: string }> };
  const id = rooms.rooms.find((r) => r.name === 'Weekend plans')!.id;
  await page.goto(`/?solo=1#/chat/${id}`);
  await expect(page.getByRole('log')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('searchbox', { name: 'Search chats and messages' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Sections' })).toHaveCount(0);
  await expect.poll(async () => (await calls()).filter(([c, a]) => c === 'set_window_title' && a.title === 'Weekend plans').length).toBeGreaterThan(0);
});
