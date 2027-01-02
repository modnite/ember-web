import type { GifPage, GifStatus } from './online';
import type { MyStickers, StickerPack } from './stickers';
import { deviceId } from './device';
import type {
  AuthConfig, CallKeyNow, CallToken, CallWrap, Contacts, E2eeDevice, E2eeWrap, FriendCode, LinkPreview, LookupResult, Message, Room, RoomMediaItem, SearchResult, ServerInfo,
  TwoStepStatus, User,
} from './types';

export type { E2eeWrap } from './types';

/** The server said no, or could not be reached. The message is meant to be shown to a person. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: Record<string, unknown>) {
    super(message);
  }
}

let authLost: (() => void) | null = null;
/** Called when a request that needs a session comes back 401, so the app can return to the sign-in screen. */
export function onAuthLost(fn: () => void): void {
  authLost = fn;
}

function friendly(e: unknown): string {
  if (e instanceof TypeError) return 'Cannot reach the server. Check your connection.';
  return e instanceof Error ? e.message : 'Something went wrong.';
}

export async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) headers.set('content-type', 'application/json');
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, credentials: 'include' });
  } catch (e) {
    throw new ApiError(0, friendly(e));
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* not JSON: the status text is used */
  }
  if (!res.ok) {
    // 401 on a sign-in attempt is a wrong password, not a lost session.
    if (res.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) authLost?.();
    throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `Something went wrong (${res.status}).`, data);
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body ?? {}) });
const patch = (body: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(body) });
const del = (): RequestInit => ({ method: 'DELETE' });
const q = encodeURIComponent;

export const api = {
  // ---- the server and the account
  info: () => req<ServerInfo>('/api/server/info'),
  authConfig: () => req<AuthConfig>('/api/auth/config'),
  me: () => req<{ user: User; admin?: boolean }>('/api/auth/me'),
  login: (username: string, password: string, code?: string) =>
    req<{ user: User }>('/api/auth/login', json(code ? { username, password, code } : { username, password })),
  register: (invite: string, username: string, displayName: string, password: string) =>
    req<{ user: User }>('/api/auth/register', json({ invite, username, displayName, password })),
  logout: () => req<{ ok: true }>('/api/auth/logout', json({})),
  updateMe: (p: Partial<Pick<User, 'displayName' | 'statusMessage'>> & { voiceNotes?: boolean }) => req<{ user: User }>('/api/auth/me', patch(p)),
  uploadAvatar: (file: Blob) => {
    const body = new FormData();
    body.append('file', file, 'avatar');
    return req<{ user: User }>('/api/auth/avatar', { method: 'POST', body });
  },
  removeAvatar: () => req<{ user: User }>('/api/auth/avatar', del()),
  changeUsername: (username: string, password: string) => req<{ user: User }>('/api/auth/username', json({ username, password })),
  changePassword: (current: string, next: string) => req<{ ok: true }>('/api/auth/change-password', json({ current, next })),
  twoStep: () => req<TwoStepStatus>('/api/auth/2fa'),
  twoStepSetup: () => req<{ secret: string; uri: string }>('/api/auth/2fa/setup', json({})),
  twoStepEnable: (code: string) => req<{ recovery: string[] }>('/api/auth/2fa/enable', json({ code })),
  twoStepDisable: (password: string, code: string) => req<{ ok: true }>('/api/auth/2fa/disable', json({ password, code })),

  // ---- people
  users: () => req<{ users: User[] }>('/api/users'),
  contacts: () => req<Contacts>('/api/contacts'),
  addContact: (who: string | { code: string }) => req<{ ok: true }>('/api/contacts', json(typeof who === 'string' ? { username: who } : who)),
  acceptContact: (id: string) => req<{ ok: true }>(`/api/contacts/${id}/accept`, json({})),
  removeContact: (id: string) => req<{ ok: true }>(`/api/contacts/${id}`, del()),
  lookup: (query: string) => req<LookupResult>(`/api/users/lookup?q=${q(query)}`),
  friendCode: () => req<FriendCode>('/api/friend-code'),
  newFriendCode: () => req<FriendCode>('/api/friend-code', json({})),
  blocks: () => req<{ blocked: User[] }>('/api/blocks'),
  block: (userId: string) => req<{ ok: true }>('/api/blocks', json({ userId })),
  unblock: (userId: string) => req<{ ok: true }>(`/api/blocks/${userId}`, del()),

  // ---- chats
  rooms: () => req<{ rooms: Room[] }>('/api/rooms'),
  openDm: (userId: string) => req<{ room: Room }>(`/api/users/${userId}/dm`, json({})),
  createRoom: (name: string, memberIds: string[], encrypted = false, topic = '') => req<{ room: Room }>('/api/rooms', json({ name, memberIds, encrypted, topic })),
  renameRoom: (id: string, name: string) => req<{ room: Room }>(`/api/rooms/${id}`, patch({ name })),
  setEncrypted: (id: string, encrypted: boolean) => req<{ room: Room }>(`/api/rooms/${id}`, patch({ encrypted })),
  addMembers: (id: string, userIds: string[]) =>
    req<{ room: Room; added: string[]; skipped: { id: string; reason: string }[] }>(`/api/rooms/${id}/members`, json({ userIds })),
  removeMember: (id: string, userId: string) => req<{ room: Room }>(`/api/rooms/${id}/members/${userId}`, del()),
  leaveRoom: (id: string) => req<{ ok: true }>(`/api/rooms/${id}/leave`, json({})),
  deleteChat: (id: string) => req<{ ok: true }>(`/api/rooms/${id}/delete`, json({})),
  archiveRoom: (id: string, archived: boolean) => req<{ room: Room }>(`/api/rooms/${id}/archive`, json({ archived })),
  /** Mute push and sound for this chat until `until`, or unmute with null. */
  setMuted: (id: string, until: number | null) => req<{ room: Room }>(`/api/rooms/${id}/mute`, json({ until })),
  setNotifyLevel: (id: string, level: 'all' | 'mentions' | 'none') => req<{ room: Room }>(`/api/rooms/${id}/notify`, json({ level })),
  /** Hand a group to another member; only its maker may. */
  setOwner: (id: string, userId: string) => req<{ room: Room }>(`/api/rooms/${id}/owner`, json({ userId })),
  uploadRoomAvatar: (id: string, file: Blob) => {
    const body = new FormData();
    body.append('file', file, 'group');
    return req<{ room: Room }>(`/api/rooms/${id}/avatar`, { method: 'POST', body });
  },
  removeRoomAvatar: (id: string) => req<{ room: Room }>(`/api/rooms/${id}/avatar`, del()),
  /** Everything shared in a room, newest first, a page at a time. */
  roomMedia: (id: string, before?: number) => req<{ media: RoomMediaItem[] }>(`/api/rooms/${id}/media${before ? `?before=${before}` : ''}`),
  markRead: (id: string) => req<{ ok: true }>(`/api/rooms/${id}/read`, json({})),

  // ---- messages
  messages: (roomId: string, before?: number) => req<{ messages: Message[] }>(`/api/rooms/${roomId}/messages${before ? `?before=${before}` : ''}`),
  /** The page `before` or `after` a time, or the one `around` a message. Servers before 1.14.0 only go back, and don't say what lies on either side.
   *  One more than a page, as the message it is read from comes along again. */
  messagePage: (roomId: string, at: string, limit = 51) => req<{ messages: Message[]; older?: boolean; newer?: boolean }>(`/api/rooms/${roomId}/messages?limit=${limit}&${at}`),
  sendMessage: (roomId: string, body: string, replyTo?: string) => req<{ message: Message }>(`/api/rooms/${roomId}/messages`, json({ body, ...(replyTo ? { replyTo } : {}) })),
  editMessage: (id: string, body: string) => req<{ message: Message }>(`/api/messages/${id}`, patch({ body })),
  deleteMessage: (id: string) => req<{ ok: true }>(`/api/messages/${id}`, del()),
  react: (id: string, emoji: string) => req<{ message: Message }>(`/api/messages/${id}/reactions`, json({ emoji })),
  // ---- stickers and GIFs
  myStickers: () => req<MyStickers>('/api/stickers/me'),
  stickerPacks: () => req<{ packs: StickerPack[] }>('/api/stickers/packs'),
  stickerPack: (id: string) => req<{ pack: StickerPack }>(`/api/stickers/packs/${id}`),
  addPack: (id: string) => req<unknown>(`/api/stickers/me/packs/${id}`, { method: 'PUT' }),
  removePack: (id: string) => req<unknown>(`/api/stickers/me/packs/${id}`, del()),
  orderPacks: (packs: string[]) => req<unknown>('/api/stickers/me/order', { method: 'PUT', body: JSON.stringify({ packs }) }),
  addStickerFav: (id: string) => req<unknown>(`/api/stickers/me/favourites/${id}`, { method: 'PUT' }),
  removeStickerFav: (id: string) => req<unknown>(`/api/stickers/me/favourites/${id}`, del()),
  usedSticker: (id: string) => req<unknown>(`/api/stickers/me/recents/${id}`, json({})),
  addMySticker: (blob: Blob, name: string) => {
    const body = new FormData();
    body.append('file', blob, name);
    return req<unknown>('/api/stickers/me/mine', { method: 'POST', body });
  },
  removeMySticker: (id: string) => req<unknown>(`/api/stickers/me/mine/${id}`, del()),
  addSignalPack: (id: string, key: string, title: string) => req<unknown>(`/api/stickers/me/signal/${id}`, { method: 'PUT', body: JSON.stringify({ key, title }) }),
  removeSignalPack: (id: string) => req<unknown>(`/api/stickers/me/signal/${id}`, del()),
  sendSticker: (roomId: string, stickerId: string, replyTo?: string) => req<unknown>(`/api/rooms/${roomId}/stickers`, json({ stickerId, replyTo })),
  gifStatus: () => req<GifStatus>('/api/gifs/status'),
  gifSearch: (words: string, page: number) => req<GifPage>(`/api/gifs/search?q=${q(words)}&page=${page}`),
  gifTrending: (page: number) => req<GifPage>(`/api/gifs/trending?page=${page}`),
  pinHistory: (roomId: string) => req<{ items: { message: Message; closedAt: number }[]; closed: string[] }>(`/api/rooms/${roomId}/pin-history`),
  closePin: (roomId: string, messageId: string) => req<{ closed: string[] }>(`/api/rooms/${roomId}/pin-history`, json({ messageId })),
  forgetPin: (roomId: string, messageId?: string) => req<unknown>(`/api/rooms/${roomId}/pin-history${messageId ? `/${messageId}` : ''}`, { method: 'DELETE' }),
  pin: (id: string) => req<{ ok: true }>(`/api/messages/${id}/pin`, json({})),
  forward: (id: string, roomId: string) => req<{ message: Message }>(`/api/messages/${id}/forward`, json({ roomId })),
  search: (query: string) => req<{ results: SearchResult[] }>(`/api/search?q=${q(query)}`),
  preview: (url: string) => req<{ preview: LinkPreview | null }>('/api/preview', json({ url })),
  upload: (roomId: string, file: { blob: Blob; filename: string; encrypted?: boolean; envelope?: string }, body = '') => {
    const form = new FormData();
    form.append('file', file.blob, file.filename);
    if (body) form.append('body', body);
    if (file.encrypted) {
      form.append('encrypted', '1');
      form.append('envelope', file.envelope ?? '');
    }
    return req<{ message: Message }>(`/api/rooms/${roomId}/attachments`, { method: 'POST', body: form });
  },

  // ---- calls
  callToken: (roomId: string, keys: { callKeys: 1; keyDevice: string; publicKey: string } | null) => req<CallToken>(`/api/rooms/${roomId}/call/token`, json({ device: deviceId(), ...keys })),
  /** Everyone to wrap the call's key for. */
  callDevices: (roomId: string) => req<{ devices: { id: string; publicKey: string }[] }>(`/api/rooms/${roomId}/call/devices`),
  callKey: (roomId: string, keyDevice: string) => req<CallKeyNow>(`/api/rooms/${roomId}/call/key?keyDevice=${q(keyDevice)}`),
  putCallKey: (roomId: string, body: { keyDevice: string; keyId: string; wraps: Array<CallWrap & { device: string }> }) => req<CallKeyNow>(`/api/rooms/${roomId}/call/key`, json(body)),

  // ---- end-to-end encryption
  // ---- the account's backup
  backups: () => req<{ files: Array<{ name: string; size: number; modifiedAt: number }> }>('/api/backup/files'),
  backup: async (name: string): Promise<string> => { const r = await fetch(`/api/backup/files/${q(name)}`, { credentials: 'include' }); if (!r.ok) throw new ApiError(r.status, 'The backup could not be read.'); return r.text(); },
  putBackup: (name: string, body: string) => req<unknown>(`/api/backup/files/${q(name)}`, { method: 'PUT', body: new Blob([body], { type: 'application/octet-stream' }), headers: { 'content-type': 'application/octet-stream' } }),
  deleteBackup: (name: string) => req<unknown>(`/api/backup/files/${q(name)}`, del()),
  backupKey: () => req<{ key: string }>('/api/backup/key'),
  createInvite: () => req<{ code: string }>('/api/invites', json({})),
  forgetAllPins: () => req<unknown>('/api/pin-history', del()),
  e2eeRegisterDevice: (device: string, publicKey: string) => req<{ wraps: E2eeWrap[]; hasGroupKey: boolean }>('/api/e2ee/device', json({ deviceId: device, publicKey })),
  e2eeWraps: (device: string) => req<{ wraps: E2eeWrap[] }>(`/api/e2ee/wraps?deviceId=${q(device)}`),
  e2eeDevices: () => req<{ devices: E2eeDevice[] }>('/api/e2ee/devices'),
  e2eeWrap: (input: { senderDevice: string; recipientDevice: string; keyId: string; wrapped: { v: number; eph: string; n: string; ct: string } }) =>
    req<{ ok: true }>('/api/e2ee/wrap', json(input)),

  // ---- push
  pushKey: () => req<{ enabled: boolean; key: string }>('/api/push/key'),
  pushStatus: (endpoint: string) => req<{ enabled: boolean; registered: boolean; count: number }>(`/api/push/status?endpoint=${encodeURIComponent(endpoint)}`),
  pushSubscribe: (subscription: PushSubscriptionJSON) => req<{ ok: true }>('/api/push/subscribe', json({ subscription })),
  pushUnsubscribe: (endpoint: string) => req<{ ok: true }>('/api/push/unsubscribe', json({ endpoint })),
  pushTest: () => req<{ sent: number; failed: number; pruned: number; error?: string }>('/api/push/test', json({})),

  // ---- crash reports
  crashReport: (body: Record<string, unknown>) => req<{ ok: true }>('/api/crash-reports', json(body)),
};

/** The URL of a picture on the server (avatars, attachments): same origin, so the session cookie goes with it. */
export const fileUrl = (path?: string | null): string | undefined => (path ? path : undefined);
export const attachmentUrl = (id: string): string => `/api/attachments/${id}`;
