/**
 * One backup per account, shared by every client and kept on the Hearth server. Signing in with a password puts it back without being asked: the
 * keys that open encrypted chats, files and voice notes, and in a new browser the look of the app. Each client changes only its own part
 * (`webSettings` here) and passes the rest on untouched. The same rules as backup_sync.rs in the desktop app:
 * a backup that does not open is never buried under a newer one, and this browser keeps its own private key.
 */
import { create } from 'zustand';
import { api } from './api';
import { NeedsPassword, backupKeyId, backupName, backupsOf, openBackup, openWithPassphrase, parseBackup, randomKey, sealBackup, unwrapKey, wrapKey, type Content, type Envelope } from './backupFormat';
import { base64ToBytes, bytesToBase64 } from './crypto';
import { exportKeys, takeKeys } from './group';
import { usePrefs, type Prefs } from './prefs';
import { STORED } from './storedNames';

export type BackupNow = 'idle' | 'working' | 'restoring' | 'failed' | 'needsPassword';
interface Account { key?: string; envelope?: Envelope; envelopeIsNew?: boolean; settingsRestored?: boolean; at?: number }
interface Kept { settingsOf?: string; enabled: boolean; accounts: Record<string, Account> }

const KEY = `${STORED}.backup`;
const DAY = 24 * 3600_000;
/** Never removes files a person's own schedule may still want (30 is the most it can keep). */
const KEEP = 30;
/** These belong to one browser and mean nothing in another. */
const HERE_ONLY: Array<keyof Prefs> = ['micId', 'camId', 'speakerId', 'wallpaperPhoto', 'messageSound', 'callSound'];

export const useBackup = create<{ now: BackupNow; at: number; enabled: boolean }>(() => ({ now: 'idle', at: 0, enabled: true }));

function read(): Kept {
  try { return { enabled: true, accounts: {}, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>) }; } catch { return { enabled: true, accounts: {} }; }
}
function edit(f: (k: Kept) => void): void {
  const k = read();
  f(k);
  try { localStorage.setItem(KEY, JSON.stringify(k)); } catch { /* kept for this visit only */ }
}

let user = '';
/** The password that was just typed, until the backup is dealt with. */
let typed = '';
const mine = (): Account => read().accounts[user] ?? {};
const change = (p: Account): void => { edit((k) => { k.accounts[user] = { ...k.accounts[user], ...p }; }); if (p.at) useBackup.setState({ at: p.at }); };

/**
 * Whose settings this browser has: put back from their backup or already saved in it. They stay here after signing out, so signing in again must
 * not put a backup's older ones over them.
 */
const settled = (): void => edit((k) => { k.settingsOf = user; });
const settingsHere = (): boolean => { const { settingsOf } = read(); return settingsOf === undefined ? !!mine().settingsRestored : settingsOf === user; };

let line: Promise<unknown> = Promise.resolve();
/** One thing at a time. */
function inTurn<T>(f: () => Promise<T>): Promise<T> {
  const next = line.then(f, f);
  line = next.catch(() => undefined);
  return next;
}

async function newest(): Promise<string | null> {
  const [name] = backupsOf((await api.backups()).files);
  return name ? await api.backup(name) : null;
}

interface Opened { content: Content; key: Uint8Array; envelope?: Envelope }

async function open(text: string, password?: string): Promise<Opened> {
  const file = parseBackup(text);
  const kept = mine().key;
  let key = kept ? base64ToBytes(kept) : null;
  if (key && file.keyId !== (await backupKeyId(key))) key = null;
  if (file.keyed === true) {
    if (!key && file.pw) {
      if (!password) throw new NeedsPassword();
      key = await unwrapKey(file.pw, password);
    }
    // Older ones were sealed under a key that the server keeps for the account.
    key ??= base64ToBytes((await api.backupKey()).key);
    const content = await openBackup(file, key);
    if (!file.pw && content.createdWith === 'Hearth Live Messenger') delete content.settings;
    // That server key is never used for a new backup.
    return { content, key: file.pw ? key : randomKey(), envelope: file.pw };
  }
  const content = file.encrypted ? await openWithPassphrase(file, password ?? '') : (JSON.parse(file.data ?? '{}') as Content);
  return { content, key: randomKey() };
}

function look(): Partial<Prefs> {
  const { set: _s, ...all } = usePrefs.getState();
  void _s;
  const out: Partial<Prefs> = { ...all };
  for (const k of HERE_ONLY) delete out[k];
  if (out.wallpaper === 'photo') delete out.wallpaper;
  return out;
}

function merged(base: Content): Content {
  return {
    ...base,
    server: location.origin,
    userId: user,
    createdWith: base.createdWith ?? 'Hearth Live Messenger',
    e2eeKeys: { ...(base.e2eeKeys as Record<string, string> | undefined), ...exportKeys() },
    webSettings: look(),
  };
}

async function write(base: Content): Promise<void> {
  const { key, envelope } = mine();
  if (!key || !envelope) throw new NeedsPassword();
  await api.putBackup(backupName(), await sealBackup(merged(base), base64ToBytes(key), envelope));
  change({ envelopeIsNew: false, at: Date.now() });
  settled();
  const old = await api.backups().then((l) => backupsOf(l.files).slice(KEEP)).catch(() => []);
  for (const name of old) await api.deleteBackup(name).catch(() => undefined);
}

async function ownKey(password: string): Promise<void> {
  const key = mine().key ? base64ToBytes(mine().key!) : randomKey();
  change({ key: bytesToBase64(key), envelope: await wrapKey(key, password), envelopeIsNew: true });
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
const sorted = (_k: string, v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);

/** Bring the server's copy up to date. False: the newest one can't be opened here, so it was left alone. */
async function save(): Promise<boolean> {
  if (!mine().key || !mine().envelope) return false;
  const text = await newest();
  if (!text) { await write({}); return true; }
  let o: Opened;
  try { o = await open(text); } catch { return false; }
  const { envelopeIsNew, envelope } = mine();
  // The password was changed on another device: its envelope is the one that opens now.
  if (!envelopeIsNew && o.envelope && !same(o.envelope, envelope)) change({ key: bytesToBase64(o.key), envelope: o.envelope });
  const next = merged(o.content);
  // Which address it was last written from is no reason to write it again.
  if (!envelopeIsNew && o.envelope && same({ ...next, server: 0 }, { ...o.content, server: 0 })) { change({ at: Date.now() }); settled(); return true; }
  await write(o.content);
  return true;
}

async function putBack(sealed: string, password: string): Promise<void> {
  await inTurn(async () => {
    const before = look();
    const text = await newest();
    if (!text) { await ownKey(password); await write({}); return; }
    useBackup.setState({ now: 'restoring' });
    // Long enough to read.
    const [o] = await Promise.all([open(text, sealed), new Promise((r) => setTimeout(r, 1000))]);
    await takeKeys((o.content.e2eeKeys ?? {}) as Record<string, string>, typeof o.content.e2eeSecret === 'string' ? o.content.e2eeSecret : '');
    if (!settingsHere() && o.content.webSettings) {
      // Whatever was changed here while this was going on stays as it was just set.
      const now = look();
      usePrefs.getState().set(Object.fromEntries(Object.entries(o.content.webSettings).filter(([k]) => same(now[k as keyof Prefs], before[k as keyof Prefs]))) as Partial<Prefs>);
    }
    settled();
    if (o.envelope && sealed === password) change({ key: bytesToBase64(o.key), envelope: o.envelope, envelopeIsNew: false });
    else change({ key: bytesToBase64(o.key), envelope: await wrapKey(o.key, password), envelopeIsNew: true });
    await save();
  });
}

async function attempt(sealed: string, onKeys: () => void): Promise<void> {
  try {
    await putBack(sealed, typed);
    typed = '';
    useBackup.setState({ now: 'idle' });
    onKeys();
  } catch (e) {
    if (e instanceof NeedsPassword) { useBackup.setState({ now: 'needsPassword' }); throw e; }
    const off = (e as { status?: number }).status === 404;
    useBackup.setState({ now: off ? 'idle' : 'failed' });
  }
}

let keysCame: () => void = () => undefined;

/** Call once somebody is signed in. [password] is there when it was just typed. [onKeys] hears that encrypted chats may open now. */
export async function backupSignedIn(userId: string, password: string | undefined, onKeys: () => void): Promise<void> {
  user = userId;
  keysCame = onKeys;
  const { enabled } = read();
  useBackup.setState({ now: 'idle', at: mine().at ?? 0, enabled });
  if (!enabled || !crypto.subtle || typeof CompressionStream === 'undefined') return;
  if (password) {
    typed = password;
    await attempt(password, onKeys).catch(() => undefined);
  } else if (Date.now() - (mine().at ?? 0) > DAY) {
    await inTurn(save).catch(() => undefined);
  }
}

/** Another go after a failure. */
export const tryAgain = (): Promise<void> => attempt(typed, keysCame).catch(() => undefined);

/** The password the account had when the backup was made. Throws when that one does not open it either. */
export const restoreWith = (earlier: string): Promise<void> => attempt(earlier, keysCame);

/** Leave the backup that will not open and begin a new one. The old file stays on the server. */
export async function startFresh(): Promise<void> {
  const password = typed;
  useBackup.setState({ now: 'idle' });
  await inTurn(async () => { await ownKey(password); await write({}); });
  typed = '';
}

export async function backupPasswordChanged(password: string): Promise<void> {
  if (!read().enabled) return;
  await inTurn(async () => { await ownKey(password); await save(); }).catch(() => undefined);
}

/** By hand. Says whether it worked. */
export async function backUpNow(): Promise<'done' | 'cannotOpen' | 'noPassword'> {
  if (!mine().key) return 'noPassword';
  useBackup.setState({ now: 'working' });
  try { return (await inTurn(save)) ? 'done' : 'cannotOpen'; } finally { useBackup.setState({ now: 'idle' }); }
}

export function keepInSync(on: boolean): void {
  edit((k) => { k.enabled = on; });
  useBackup.setState({ enabled: on });
}

/** Nothing of the account stays in this browser after signing out, only whose settings it has. */
export function forgetBackup(): void {
  if (user && settingsHere()) settled();
  edit((k) => { delete k.accounts[user]; });
  user = typed = '';
  useBackup.setState({ now: 'idle', at: 0 });
}
