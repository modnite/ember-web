import { expect, type Page } from '@playwright/test';

// Needs the dev server (HEARTH_URL), so the page can import the call store as a module. A poster image stands in for the video.
export async function signIn(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('ember.appearanceSetup', 'done'));
  await page.goto('/');
  await page.getByPlaceholder('Hearth username').fill(process.env.HEARTH_USER ?? 'me');
  await page.getByPlaceholder('Password').fill(process.env.HEARTH_PASS ?? 'password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /New chat/ })).toBeVisible();
}

export async function fakeCall(page: Page, n: number, minimized = false): Promise<void> {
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
