/// <reference path="../src/lib/pip.d.ts" />
import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { fakeCall, signIn } from './fakeCall';

// The small call window of its own. Only Chrome and Edge have it, and only with a screen: run this with --headed (xvfb-run in a container).
const FLOATS = (page: Page): Promise<boolean> => page.evaluate(() => !!window.documentPictureInPicture);

test.setTimeout(25_000);
test('a call that stays on top goes on in its own window', async ({ page, context }, info) => {
  await page.addInitScript(() => {
    const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
    navigator.mediaSession.setActionHandler = (action, handler) => {
      if ((action as string) === 'enterpictureinpicture') (window as unknown as { __left: unknown }).__left = handler;
      else set(action, handler);
    };
  });
  await signIn(page);
  await fakeCall(page, 2);
  await page.getByRole('button', { name: 'Call settings' }).click();
  const row = page.getByRole('switch', { name: 'Keep on top' });
  if (!await FLOATS(page) || info.project.use.headless !== false) {
    if (!await FLOATS(page)) await expect(row).toHaveCount(0);
    test.skip(true, 'needs a browser with a window');
  }
  await page.screenshot({ path: `test-results/${info.project.name}-keep-on-top.png` });
  let opened = context.waitForEvent('page');
  await row.click();
  let float = await opened;
  await expect(float.locator('.call.mini.floating')).toBeVisible();
  await expect(page.locator('.call')).toHaveCount(0); // the page has the chats again
  await float.waitForTimeout(300);
  if (process.env.SHOT) execSync(`import -window root ${process.env.SHOT}`); // Playwright can't photograph this window
  const fills = await float.evaluate(() => { const r = document.querySelector('.call')!.getBoundingClientRect(); return [r.width - innerWidth, r.height - innerHeight]; });
  expect(fills).toEqual([0, 0]);

  // back into the page
  await float.getByRole('button', { name: 'Return to the call' }).last().click();
  await expect(page.locator('.call .tile')).toHaveCount(2);
  await expect.poll(() => float.isClosed()).toBe(true);

  // it is remembered: leaving the call screen floats it again, and closing the window leaves it in the corner
  opened = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Back to chats' }).click();
  float = await opened;
  await expect(float.locator('.call.mini')).toBeVisible();
  await page.evaluate(() => window.documentPictureInPicture!.window!.close());
  await expect(page.locator('.call.mini')).toBeVisible();

  // the browser floats it when its tab is left; back in the tab the call is as it was
  await page.getByRole('button', { name: 'Return to the call' }).first().click();
  opened = context.waitForEvent('page');
  await page.evaluate(() => { (window as unknown as { __left: () => void }).__left(); });
  float = await opened;
  await expect(float.locator('.call.mini')).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.call .tile')).toHaveCount(2);
  await expect.poll(() => float.isClosed()).toBe(true);

  // the call ends: the window goes
  opened = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Back to chats' }).click();
  float = await opened;
  await page.evaluate(async () => {
    const load = (path: string): Promise<any> => import(/* @vite-ignore */ path); // eslint-disable-line
    (await load('/src/lib/call.ts')).useCall.setState({ phase: 'idle', roomId: null, people: [], minimized: false });
  });
  await expect.poll(() => float.isClosed()).toBe(true);
});
