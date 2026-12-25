import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, expect, test, vi } from 'vitest';

// jsdom's has no stream().
vi.stubGlobal('Blob', NodeBlob);

const files: Array<{ name: string; text: string }> = [];
vi.mock('./api', () => ({
  api: {
    backups: async () => ({ files: files.map((f, i) => ({ name: f.name, size: f.text.length, modifiedAt: i + 1 })) }),
    backup: async (name: string) => files.find((f) => f.name === name)!.text,
    putBackup: async (name: string, text: string) => { files.push({ name, text }); },
    deleteBackup: async () => undefined,
  },
}));
vi.mock('./group', () => ({ exportKeys: () => ({}), takeKeys: async () => undefined }));

import { backupSignedIn, forgetBackup } from './backupSync';
import { usePrefs } from './prefs';

beforeEach(() => { files.length = 0; localStorage.clear(); });

test('signing in again keeps the settings changed since the backup', async () => {
  usePrefs.getState().set({ doodles: true, sendHd: false });
  await backupSignedIn('u1', 'secret password', () => undefined);
  expect(files.length).toBe(1);
  usePrefs.getState().set({ doodles: false, sendHd: true });
  forgetBackup();
  await backupSignedIn('u1', 'secret password', () => undefined);
  expect(usePrefs.getState()).toMatchObject({ doodles: false, sendHd: true });
}, 30_000);

test('a new browser takes the settings from the backup', async () => {
  usePrefs.getState().set({ doodles: false, sendHd: true });
  await backupSignedIn('u1', 'secret password', () => undefined);
  localStorage.clear();
  usePrefs.getState().set({ doodles: true, sendHd: false });
  await backupSignedIn('u1', 'secret password', () => undefined);
  expect(usePrefs.getState()).toMatchObject({ doodles: false, sendHd: true });
}, 30_000);
