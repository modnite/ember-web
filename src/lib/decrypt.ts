import {
  decryptText,
  decryptWithRoomKey,
  isEncrypted,
  isEncryptedV2,
  roomKeyFromGroup,
  type GroupKeys,
} from './crypto';

export interface DecryptResult {
  text: string;
  locked: boolean;
  failed: boolean;
}

/**
 * Decrypt a chat body, whichever scheme it used. v2 (group key) is preferred;
 * v1 (passphrase) still decrypts older history. `locked` means "we don't have
 * the key yet", which is different from `failed` (we do, but it didn't open).
 */
export function decryptBody(
  roomId: string,
  body: string,
  groupKey: Uint8Array | null,
  keys: GroupKeys | null,
  older: Record<string, Uint8Array> = {},
): DecryptResult {
  if (!body) return { text: '', locked: false, failed: false };

  if (isEncryptedV2(body)) {
    // "enc:v2:<key id>:…": an older message may be under an older key.
    const use = older[body.split(':')[2] ?? ''] ?? groupKey;
    if (!use) return { text: '', locked: true, failed: false };
    try {
      return {
        text: decryptWithRoomKey(roomKeyFromGroup(use, roomId, 'chat'), body),
        locked: false,
        failed: false,
      };
    } catch {
      return { text: '', locked: false, failed: true };
    }
  }

  if (isEncrypted(body)) {
    if (!keys) return { text: '', locked: true, failed: false };
    try {
      return { text: decryptText(keys, roomId, body), locked: false, failed: false };
    } catch {
      return { text: '', locked: false, failed: true };
    }
  }

  return { text: body, locked: false, failed: false };
}
