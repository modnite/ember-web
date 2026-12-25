import { expect, test, type Page } from '@playwright/test';

/** Files dragged in from the computer's folders. True when the page took the drop, so the browser doesn't open the file. */
function drop(page: Page, on: string, files: { name: string; type: string }[]): Promise<boolean> {
  return page.locator(on).first().evaluate((el, list) => {
    const data = new DataTransfer();
    for (const f of list) data.items.add(new File(['x'], f.name, { type: f.type }));
    const send = (type: string) => !el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    return send('dragover') && send('drop');
  }, files);
}

test('files dropped on a chat wait to be sent, and beside it nothing happens', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ember.appearanceSetup', 'done'));
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Weekend plans/ }).click();
  await expect(page.getByRole('log')).toBeVisible();

  expect(await drop(page, 'body', [{ name: 'stray.txt', type: 'text/plain' }])).toBe(true);
  await expect(page.getByText('stray.txt')).toHaveCount(0);

  expect(await drop(page, '.chat', [{ name: 'one.txt', type: 'text/plain' }, { name: 'two.pdf', type: 'application/pdf' }])).toBe(true);
  await expect(page.getByText('one.txt')).toBeVisible();
  await expect(page.getByText('two.pdf')).toBeVisible();

  expect(await drop(page, '.chat', [{ name: 'a.png', type: 'image/png' }, { name: 'b.png', type: 'image/png' }])).toBe(true);
  await expect(page.getByRole('dialog', { name: 'Send' })).toBeVisible();
});
