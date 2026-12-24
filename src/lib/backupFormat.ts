/**
 * The account's backup file, as every Hearth client reads and writes it (docs/BACKUPS.md of the Android app, backup.rs of the desktop app). It is
 * JSON, compressed and sealed with AES-256-GCM under a random key. That key travels in the file as `pw`, sealed under the account password with
 * Argon2id, so the server can't open it. The field `ember_backup` is part of the format and stays as it is.
 */
import type { ArgonParams } from './argonWasm';
import { deriveArgon } from './argon';
import { base64ToBytes, bytesToBase64 } from './crypto';

export interface Envelope { kdf: string; m: number; t: number; p: number; salt: string; nonce: string; ct: string }
export interface BackupFile { ember_backup: number; encrypted?: boolean; keyed?: boolean; keyId?: string; gzip?: boolean; salt?: string; rounds?: number; nonce?: string; data?: string; pw?: Envelope }
export type Content = Record<string, unknown>;

/** The password is not the one this backup was made under. */
export class NeedsPassword extends Error {}

const COST: ArgonParams = { t: 3, m: 64 * 1024, p: 1, dkLen: 32 };
const own = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);
export const randomKey = (n = 32): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

const aes = (key: Uint8Array): Promise<CryptoKey> => crypto.subtle.importKey('raw', own(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
const seal = async (key: Uint8Array, nonce: Uint8Array, plain: Uint8Array): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: own(nonce) }, await aes(key), own(plain)));
const unseal = async (key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: own(nonce) }, await aes(key), own(sealed)));

const through = async (bytes: Uint8Array, change: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([own(bytes)]).stream().pipeThrough(change as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());

/** The first four bytes of the key's SHA-256, which is how a file says which key sealed it. */
export async function backupKeyId(key: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', own(key))).subarray(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const between = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.trunc(Number(v) || 0)));
const derive = (password: string, salt: Uint8Array, cost: ArgonParams): Promise<Uint8Array> => deriveArgon(new TextEncoder().encode(password), salt, cost);

export async function wrapKey(key: Uint8Array, password: string, cost: ArgonParams = COST): Promise<Envelope> {
  const salt = randomKey(16);
  const nonce = randomKey(12);
  const ct = await seal(await derive(password, salt, cost), nonce, key);
  return { kdf: 'argon2id', m: cost.m, t: cost.t, p: cost.p, salt: bytesToBase64(salt), nonce: bytesToBase64(nonce), ct: bytesToBase64(ct) };
}

export async function unwrapKey(e: Envelope, password: string): Promise<Uint8Array> {
  if (e.kdf !== 'argon2id') throw new Error('This backup uses a password scheme this version does not know.');
  const key = await derive(password, base64ToBytes(e.salt), { m: between(e.m, 8, 1 << 20), t: between(e.t, 1, 20), p: between(e.p, 1, 8), dkLen: 32 });
  try {
    return await unseal(key, base64ToBytes(e.nonce), base64ToBytes(e.ct));
  } catch {
    throw new NeedsPassword('That is not the password this backup was made under.');
  }
}

export function parseBackup(text: string): BackupFile {
  let f: unknown;
  try { f = JSON.parse(text); } catch { f = null; }
  if (!f || typeof f !== 'object' || !(f as BackupFile).ember_backup) throw new Error('This is not a Hearth backup.');
  return f as BackupFile;
}

export async function sealBackup(content: Content, key: Uint8Array, envelope: Envelope): Promise<string> {
  const nonce = randomKey(12);
  const data = await seal(key, nonce, await through(new TextEncoder().encode(JSON.stringify(content)), new CompressionStream('gzip')));
  const file: BackupFile = { ember_backup: 3, encrypted: true, keyed: true, keyId: await backupKeyId(key), gzip: true, nonce: bytesToBase64(nonce), data: bytesToBase64(data), pw: envelope };
  return JSON.stringify(file);
}

/** What is in a backup sealed under [key]. */
export async function openBackup(f: BackupFile, key: Uint8Array): Promise<Content> {
  const plain = await unseal(key, base64ToBytes(f.nonce ?? ''), base64ToBytes(f.data ?? '')).catch(() => { throw new Error('This backup is damaged.'); });
  return JSON.parse(new TextDecoder().decode(f.gzip ? await through(plain, new DecompressionStream('gzip')) : plain)) as Content;
}

/** The oldest kind: sealed under a passphrase, which may well be the password. */
export async function openWithPassphrase(f: BackupFile, phrase: string): Promise<Content> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(phrase), 'PBKDF2', false, ['deriveBits']);
  const key = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: own(base64ToBytes(f.salt ?? '')), iterations: f.rounds || 200_000 }, base, 256));
  try {
    return JSON.parse(new TextDecoder().decode(await unseal(key, base64ToBytes(f.nonce ?? ''), base64ToBytes(f.data ?? '')))) as Content;
  } catch {
    throw new NeedsPassword('That is not the password this backup was made under.');
  }
}

const SHARED = /^(ember-backup-.*\.embkup|hearth-backup-.*\.hbkup)$/;
/** Newest first by the server's clock: the names carry each device's own time. */
export const backupsOf = (files: Array<{ name: string; modifiedAt: number }>): string[] => files.filter((f) => SHARED.test(f.name)).sort((a, b) => b.modifiedAt - a.modifiedAt || (a.name < b.name ? 1 : -1)).map((f) => f.name);

/** The name every released client recognises for a synced backup. */
export function backupName(d = new Date()): string {
  const n = (v: number, w = 2): string => String(v).padStart(w, '0');
  return `ember-backup-${n(d.getFullYear(), 4)}${n(d.getMonth() + 1)}${n(d.getDate())}-${n(d.getHours())}${n(d.getMinutes())}${n(d.getSeconds())}.embkup`;
}
