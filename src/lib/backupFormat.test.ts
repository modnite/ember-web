// @vitest-environment node
import { expect, test } from 'vitest';
import { deriveArgon } from './argon';
import { NeedsPassword, backupKeyId, backupsOf, openBackup, parseBackup, randomKey, sealBackup, unwrapKey, wrapKey } from './backupFormat';

const cost = { m: 1024, t: 2, p: 1, dkLen: 32 };

test('the same password makes the same key as on Android and the desktop', async () => {
  const k = await deriveArgon(new TextEncoder().encode('correct horse'), Uint8Array.from({ length: 16 }, (_, i) => i), cost);
  expect([...k].map((b) => b.toString(16).padStart(2, '0')).join('')).toBe('77237b8a217dfd77699617e3893817f9fa215bff881849f3c007154da0b4788d');
});

test('a backup opens with its password and only with it', async () => {
  const key = randomKey();
  const file = parseBackup(await sealBackup({ e2eeKeys: { a: 'b' }, stickers: ['é'] }, key, await wrapKey(key, 'hunter2', cost)));
  expect(file).toMatchObject({ ember_backup: 3, encrypted: true, keyed: true, gzip: true, keyId: await backupKeyId(key) });
  await expect(unwrapKey(file.pw!, 'wrong')).rejects.toBeInstanceOf(NeedsPassword);
  expect(await openBackup(file, await unwrapKey(file.pw!, 'hunter2'))).toEqual({ e2eeKeys: { a: 'b' }, stickers: ['é'] });
  await expect(openBackup(file, randomKey())).rejects.toThrow('damaged');
});

test('the newest backup is the one the server got last, and archives are not backups', () => {
  expect(backupsOf([{ name: 'ember-backup-20270101-000000.embkup', modifiedAt: 1 }, { name: 'ember-archive-20261224-000000.zip', modifiedAt: 9 }, { name: 'ember-backup-20261224-000000.embkup', modifiedAt: 5 }])).toEqual(['ember-backup-20261224-000000.embkup', 'ember-backup-20270101-000000.embkup']);
});
