import { expect, test } from '@playwright/test';

test('new install previews and retains choices, then skips welcome on reload', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Make it yours' })).toBeVisible();
  await page.getByRole('button', { name: /^Theme/ }).click();
  await page.getByRole('radio', { name: /^Dark/ }).click();
  await page.getByRole('button', { name: /^Accent colour/ }).click();
  await page.getByRole('radio', { name: 'Blue' }).click();
  await expect(page.getByRole('button', { name: /^Accent colour/ })).toContainText('Blue');
  await page.screenshot({ path: `test-results/${info.project.name}-first-look.png`, fullPage: true });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByPlaceholder('Hearth username')).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder('Hearth username')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ember.prefs')!).theme)).toBe('dark');
});

test('Skip restores defaults after preview changes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Theme/ }).click();
  await page.getByRole('radio', { name: /^Black/ }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(page.getByPlaceholder('Hearth username')).toBeVisible();
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('ember.prefs')!));
  expect(prefs.theme).toBe('system');
  expect(prefs.accent).toBe('');
});

test('existing appearance is retained without welcome', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ember.prefs', JSON.stringify({theme: 'black', accent: '#008080'})));
  await page.goto('/');
  await expect(page.getByPlaceholder('Hearth username')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Make it yours' })).toHaveCount(0);
});
