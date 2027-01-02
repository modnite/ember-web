import { oneLine } from './formatting';
import { added, at as heldAt, changed, CHUNK, closed, KEEP, toNewest, trimmed, withNewer, withNewest, withOlder, type Held } from './held';
import { create } from 'zustand';
import { api, ApiError, onAuthLost } from './api';
import { PIECES_FROM, SEALED_MAX, uploadInPieces } from './pieces';
import { FADES_MS, kindOf, Outgoing } from './sending';
import { backUpNow, backupSignedIn, forgetBackup } from './backupSync';
import { decryptBody } from './decrypt';
import { encodeEnvelope, encryptWithRoomKey, roomKeyFromGroup, sealBytes } from './crypto';
import { ensureGroupKey, forgetDevice, loadOrCreateDevice, type GroupState } from './group';
import { addNudgeEvent, type RoomEvent } from './nudgeEvents';
import { Batch, every } from './nudgeFlood';
import { eggText } from './easterEgg';
import { adoptFromHash, noteGroup, refreshPortable, startFailover } from './failover';
import { desktopAttention, desktopNotify, desktopShake, desktopUnread, isSoloWindow } from './desktop';
import { lastActivity, messagePreview } from './format';
import { voiceNotesOffLine, withoutHiddenVoiceNotes } from './voiceNotes';
import { realtime, type Frame } from './realtime';
import { playSound } from './sounds';
import { isMuted } from './mute';
import { noteReaction } from './emojiUse';
import { preparePhoto, type Quality } from './photo';
import { prepareVideo } from './videoSend';
import { usePrefs } from './prefs';
import type { ActiveCall, AuthConfig, Contacts, IncomingRing, Message, Room, ServerInfo, User } from './types';

export type Boot = 'loading' | 'signedOut' | 'ready';
export type E2eeStatus = 'unknown' | 'none' | 'waiting' | 'ready';

export interface PendingMessage {
  /** The temporary id the message has in the list until the server answers. */
  id: string;
  state: 'sending' | 'failed';
  text: string;
  replyTo?: string;
  files?: File[];
}

interface State {
  boot: Boot;
  me: User | null;
  info: ServerInfo | null;
  authConfig: AuthConfig | null;
  connected: boolean;
  online: boolean;

  rooms: Room[];
  /** The server's list has arrived at least once. */
  roomsLoaded: boolean;
  users: Record<string, User>;
  contacts: Contacts;
  /** Per chat the part that is on screen: at most a few pages (held.ts). */
  messages: Record<string, Message[]>;
  /** The newest messages of a chat, while its reader is further back than they go. */
  newest: Record<string, Message[] | undefined>;
  /** loading: first page on its way; more: older messages exist; done: that is everything. */
  history: Record<string, 'loading' | 'more' | 'done'>;
  pending: Record<string, PendingMessage>;
  typing: Record<string, Record<string, number>>;
  /** Who is sending what in each chat, until when it shows. */
  sending: Record<string, Record<string, { what: string; until: number }>>;
  events: Record<string, RoomEvent[]>;
  /** When the last nudge arrived in each room, so the open chat can shake. */
  nudgeAt: Record<string, number>;
  activeCalls: Record<string, ActiveCall>;
  ring: IncomingRing | null;
  activeRoomId: string | null;
  replyTo: Record<string, Message | null>;
  editing: Message | null;

  e2ee: { status: E2eeStatus; key: Uint8Array | null; kid: string | null; keys: Record<string, Uint8Array>; busy: boolean };
  toast: { id: number; text: string } | null;

  init: () => Promise<void>;
  signIn: (username: string, password: string, code?: string) => Promise<void>;
  register: (invite: string, username: string, displayName: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  showToast: (text: string) => void;

  loadRooms: () => Promise<void>;
  loadContacts: () => Promise<void>;
  openRoom: (id: string | null) => Promise<void>;
  /** Load a chat that is on screen but not in front, without marking it read. */
  peekRoom: (id: string) => Promise<void>;
  loadOlder: (roomId: string) => Promise<void>;
  loadNewer: (roomId: string) => Promise<void>;
  /** Back to the newest messages, which are held all along. */
  toNewest: (roomId: string) => void;
  /** The reader is at the newest message: what piled up above goes. */
  trim: (roomId: string) => void;
  /** Brings the part of a chat around a message on screen. Answers whether it is there now. */
  goTo: (roomId: string, id: string) => Promise<boolean>;
  /** A chat is on a screen (it can be on two), or no longer. */
  reading: (roomId: string) => () => void;
  sendNudge: (roomId: string) => void;
  /** What the full-screen alarm says, while it shows. */
  alarm: string | null;
  closeAlarm: () => void;
  /** A message to scroll to once its chat is open (from a search result). */
  pendingJump: { roomId: string; id: string } | null;
  setJump: (j: { roomId: string; id: string } | null) => void;
  openDm: (userId: string) => Promise<string>;
  createGroup: (name: string, memberIds: string[], encrypted: boolean) => Promise<string>;
  renameRoom: (id: string, name: string) => Promise<void>;
  addMembers: (id: string, userIds: string[]) => Promise<void>;
  removeMember: (id: string, userId: string) => Promise<void>;
  leaveRoom: (id: string) => Promise<void>;
  archiveRoom: (id: string, archived: boolean) => Promise<void>;
  /** Mute push and sound for a chat until then, or unmute with null. */
  setMuted: (id: string, until: number | null) => Promise<void>;
  /** How much of a chat reaches me: everything, only when named, or nothing. */
  setNotifyLevel: (id: string, level: 'all' | 'mentions' | 'none') => Promise<void>;
  /** Hand a group to another member; only its maker may. */
  setOwner: (id: string, userId: string) => Promise<void>;
  setRoomAvatar: (id: string, file: Blob | null) => Promise<void>;

  send: (roomId: string, text: string) => Promise<void>;
  sendFiles: (roomId: string, files: File[], caption?: string, quality?: Quality) => Promise<void>;
  retry: (roomId: string, tmpId: string) => Promise<void>;
  discard: (roomId: string, tmpId: string) => void;
  edit: (message: Message, text: string) => Promise<void>;
  remove: (message: Message) => Promise<void>;
  react: (message: Message, emoji: string) => Promise<void>;
  pin: (message: Message) => Promise<void>;
  forward: (message: Message, roomId: string) => Promise<void>;
  setReply: (roomId: string, m: Message | null) => void;
  setEditing: (m: Message | null) => void;
  typingNow: (roomId: string) => void;

  addContact: (who: string) => Promise<void>;
  acceptContact: (id: string) => Promise<void>;
  removeContact: (id: string) => Promise<void>;
  updateProfile: (p: { displayName?: string; statusMessage?: string; voiceNotes?: boolean }) => Promise<void>;
  /** Say in the chat, as its newest line, who has voice notes off. False when nobody has. */
  sayVoiceNotesOff: (roomId: string) => boolean;
  setAvatar: (file: Blob | null) => Promise<void>;
  setStatus: (status: 'online' | 'busy' | 'away' | 'invisible') => void;
  /** Remove a direct chat from my own list. */
  deleteChat: (id: string) => Promise<void>;

  setupE2ee: (createIfMissing: boolean) => Promise<void>;
  /** The readable text of a message body (decrypted when it is sealed and the key is here). */
  text: (m: Pick<Message, 'roomId' | 'body'>) => { text: string; locked: boolean; failed: boolean };
}

/** Chats on screen in windows of their own, whichever is in front: all of them catch up after a reconnect. */
export const openChats = new Set<string>();
let toastId = 0;
let tmpCounter = 0;
const TYPING_MS = 5000;
const withoutSender = (all: State['sending'], roomId: string, userId: string): State['sending'] => {
  const { [userId]: _gone, ...left } = all[roomId] ?? {};
  void _gone;
  return { ...all, [roomId]: left };
};
const lastTypingSent: Record<string, number> = {};
/** What this browser is sending or recording, told to the others in the chat. */
export const outgoing = new Outgoing((roomId, what) => realtime.send({ t: 'sending', roomId, what }));

const sortRooms = (rooms: Room[]): Room[] => [...rooms].sort((a, b) => lastActivity(b) - lastActivity(a));

function upsertRoom(rooms: Room[], room: Room): Room[] {
  const i = rooms.findIndex((r) => r.id === room.id);
  if (i < 0) return sortRooms([...rooms, room]);
  const next = [...rooms];
  // A room view from the server does not know about client-side bumps; keep the later nudge.
  next[i] = { ...room, nudgedAt: Math.max(room.nudgedAt ?? 0, rooms[i].nudgedAt ?? 0) };
  return sortRooms(next);
}

function mergeUsers(users: Record<string, User>, list: User[]): Record<string, User> {
  const out = { ...users };
  for (const u of list) out[u.id] = { ...out[u.id], ...u };
  return out;
}

const without = (h: Held, id: string): Held => ({ ...h, shown: h.shown.filter((m) => m.id !== id), ...(h.newest ? { newest: h.newest.filter((m) => m.id !== id) } : {}) });

const errorText = (e: unknown): string => (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong.');

type PresenceChoice = 'online' | 'busy' | 'away' | 'invisible';
/** The status picked on the sign-in page. It is set once the connection is up. */
let signInAs: PresenceChoice | null = null;
export const setSignInAs = (status: PresenceChoice): void => { signInAs = status === 'online' ? null : status; };

export const useStore = create<State>((set, get) => {
  const visible = (): boolean => document.visibilityState === 'visible';

  function setBadge(rooms: Room[]): void {
    const n = rooms
      .filter((r) => !r.archived && !isMuted(r.mutedUntil))
      .reduce((sum, r) => sum + r.unread, 0);
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      if (n > 0) void nav.setAppBadge?.(n);
      else void nav.clearAppBadge?.();
    } catch {
      /* no badge on this browser */
    }
    document.title = n > 0 ? `(${n}) Hearth Live Messenger` : 'Hearth Live Messenger';
    desktopUnread(n);
  }

  // Nudges, any number a second. The count goes up ten times a second at most, the chat shakes and the phone buzzes about once a second, and a run of
  // them is one system notice.
  const shakeDue = every(900);
  const buzzDue = every(1500);
  const noticeDue = every(10_000);
  function nudgeLine(st: State, roomId: string, who: string, name: string, n: number, at: number): Partial<State> {
    return {
      ...(shakeDue() ? { nudgeAt: { ...st.nudgeAt, [roomId]: at } } : {}),
      events: { ...st.events, [roomId]: addNudgeEvent(st.events[roomId] ?? [], who, name, at, `ev${++tmpCounter}`, n) },
    };
  }
  /** Mine, by chat. */
  const nudging = new Batch(100, (roomId, n) => {
    set(nudgeLine(get(), roomId, get().me?.id ?? 'me', 'You', n, Date.now()));
    desktopShake(roomId);
    if (buzzDue()) navigator.vibrate?.([120, 60, 120]);
  });
  /** Other people's, by chat and person. */
  const nudged = new Batch(100, (key, n) => {
    const [roomId, userId] = key.split(' ') as [string, string];
    // A muted chat does not shake the window, chime or buzz; the nudge still lands in the chat as a line.
    const muted = isMuted(get().rooms.find((r) => r.id === roomId)?.mutedUntil);
    const name = get().users[userId]?.displayName ?? 'Someone';
    const at = Date.now();
    const next = nudgeLine(get(), roomId, userId, name, n, at);
    // A nudge is activity: the room moves to the top even with no new message.
    if (get().rooms[0]?.id !== roomId || at - (get().rooms[0]?.nudgedAt ?? 0) > 1000) {
      next.rooms = sortRooms(get().rooms.map((r) => (r.id === roomId ? { ...r, nudgedAt: at } : r)));
    }
    set(next);
    if (muted) return;
    if (!isSoloWindow()) { playSound('nudge'); desktopShake(roomId); }
    if (buzzDue()) navigator.vibrate?.([120, 60, 120, 60, 200]);
    if (noticeDue()) {
      desktopNotify(`${name} sent a nudge`, 'Open Hearth Live Messenger to answer.');
      desktopAttention(true);
    }
  });

  function handleFrame(f: Frame): void {
    const s = get();
    switch (f.t) {
      case 'ready':
        if (signInAs) { get().setStatus(signInAs); signInAs = null; }
        // After every (re)connect: whatever happened while we were away.
        void s.loadRooms();
        for (const id of new Set([...openChats, ...(s.activeRoomId ? [s.activeRoomId] : [])])) void refreshActive(id);
        break;
      case 'message': {
        const m = f.message as Message;
        const mine = m.userId === s.me?.id;
        const viewing = s.activeRoomId === m.roomId && visible();
        set((st) => {
          const rooms = st.rooms.map((r) => (r.id === m.roomId ? { ...r, lastMessage: m, unread: mine || viewing ? r.unread : r.unread + 1 } : r));
          const next: Partial<State> = { ...(st.messages[m.roomId] ? heldIn(st, m.roomId, (h) => (readers.get(m.roomId) ? added(h, m) : trimmed(added(h, m), CHUNK))) : {}), rooms: sortRooms(rooms), users: m.user ? mergeUsers(st.users, [m.user]) : st.users };
          const typing = st.typing[m.roomId];
          if (typing && typing[m.userId]) next.typing = { ...st.typing, [m.roomId]: { ...typing, [m.userId]: 0 } };
          if (m.attachments.length && st.sending[m.roomId]?.[m.userId]) next.sending = withoutSender(st.sending, m.roomId, m.userId);
          return next;
        });
        setBadge(get().rooms);
        if (!mine) {
          if (viewing) void api.markRead(m.roomId).catch(() => undefined);
          else {
            // A muted chat is quiet here too: no sound and no system notice, while the row still counts the message.
            const muted = isMuted(get().rooms.find((r) => r.id === m.roomId)?.mutedUntil);
            // A chat window of the desktop app stays quiet for what arrives: the main window already plays it.
            const hidden = !withoutHiddenVoiceNotes(m, get().me);
            if (!muted && !hidden && usePrefs.getState().sounds && !isSoloWindow()) playSound('message');
            if (!muted && !hidden) {
              // The desktop app: a system notice and a flashing taskbar button (the app itself stays quiet when its window is the one in use).
              const dec = get().text(m);
              const body = dec.locked ? 'Sealed message' : dec.failed ? 'Could not read this message' : eggText(get().me?.id, oneLine(dec.text));
              desktopNotify(m.user?.displayName ?? 'Hearth Live Messenger', usePrefs.getState().showText ? messagePreview(m, body) : 'New message');
              desktopAttention(false);
            }
          }
        }
        break;
      }
      case 'message.updated': {
        const m = f.message as Message;
        set((st) => ({
          ...heldIn(st, m.roomId, (h) => changed(h, m.id, () => m)),
          rooms: st.rooms.map((r) => (r.id === m.roomId && r.lastMessage?.id === m.id ? { ...r, lastMessage: m } : r)),
        }));
        break;
      }
      case 'message.deleted': {
        const roomId = String(f.roomId);
        const id = String(f.id);
        set((st) => ({
          ...heldIn(st, roomId, (h) => changed(h, id, (m) => ({ ...m, deletedAt: Date.now(), body: '', attachments: [] }))),
          rooms: st.rooms.map((r) => (r.id === roomId && r.lastMessage?.id === id ? { ...r, lastMessage: { ...r.lastMessage, deletedAt: Date.now(), body: '', attachments: [] } } : r)),
        }));
        break;
      }
      case 'pins': {
        const roomId = String(f.roomId);
        set((st) => ({ rooms: st.rooms.map((r) => (r.id === roomId ? { ...r, pinned: f.pinned as Message[] } : r)) }));
        break;
      }
      case 'stickers.changed':
        void import('./stickers').then((m) => m.loadStickers(Number(f.rev))).catch(() => undefined);
        break;
      case 'pinHistory':
        if (f.roomId) set((st) => ({ rooms: st.rooms.map((r) => (r.id === f.roomId ? { ...r, pinsClosed: f.closed as string[] } : r)) }));
        break;
      case 'read': {
        const roomId = String(f.roomId);
        const userId = String(f.userId);
        const at = Number(f.at);
        set((st) => ({
          rooms: st.rooms.map((r) => {
            if (r.id !== roomId) return r;
            const reads = [...(r.reads ?? []).filter((x) => x.userId !== userId), { userId, lastReadAt: at }];
            return { ...r, reads, unread: userId === st.me?.id ? 0 : r.unread };
          }),
        }));
        if (userId === s.me?.id) setBadge(get().rooms);
        break;
      }
      case 'typing': {
        const roomId = String(f.roomId);
        const userId = String(f.userId);
        set((st) => ({ typing: { ...st.typing, [roomId]: { ...st.typing[roomId], [userId]: f.typing ? Date.now() + TYPING_MS : 0 } } }));
        break;
      }
      case 'sending': {
        const roomId = String(f.roomId);
        const userId = String(f.userId);
        if (userId === s.me?.id) break;
        if (typeof f.what !== 'string') { set((st) => ({ sending: withoutSender(st.sending, roomId, userId) })); break; }
        const note = { what: f.what, until: Date.now() + FADES_MS };
        set((st) => ({ sending: { ...st.sending, [roomId]: { ...st.sending[roomId], [userId]: note } } }));
        // The end of it can get lost: gone by itself unless it was said again.
        setTimeout(() => { if (get().sending[roomId]?.[userId] === note) set((st) => ({ sending: withoutSender(st.sending, roomId, userId) })); }, FADES_MS);
        break;
      }
      case 'presence': {
        // My own frame says "offline" when I appear offline, so only the automatic Available and Away changes are taken from it.
        const who = f.user as User;
        const mineNow = s.me;
        if (mineNow && who.id === mineNow.id && mineNow.status !== who.status && ['online', 'away', 'offline'].includes(mineNow.status) && ['online', 'away'].includes(who.status)) set({ me: { ...mineNow, status: who.status } });
        if (get().me?.id === who.id && who.voiceNotesOffSince !== undefined) set((st) => ({ me: st.me && { ...st.me, voiceNotesOffSince: who.voiceNotesOffSince } }));
        set((st) => ({ users: mergeUsers(st.users, [f.user as User]), rooms: st.rooms.map((r) => ({ ...r, members: r.members.map((m) => (m.id === (f.user as User).id ? { ...m, ...(f.user as User) } : m)) })) }));
        break;
      }
      case 'room.updated': {
        const room = f.room as Room;
        set((st) => ({ rooms: upsertRoom(st.rooms, room), users: mergeUsers(st.users, room.members) }));
        setBadge(get().rooms);
        break;
      }
      case 'room.removed': {
        const roomId = String(f.roomId);
        set((st) => {
          const { [roomId]: _m, ...messages } = st.messages;
          void _m;
          return { rooms: st.rooms.filter((r) => r.id !== roomId), messages, newest: { ...st.newest, [roomId]: undefined } };
        });
        if (s.activeRoomId === roomId) location.hash = '#/';
        break;
      }
      case 'room.event': {
        const roomId = String(f.roomId);
        set((st) => ({ events: { ...st.events, [roomId]: [...(st.events[roomId] ?? []), { id: `ev${++tmpCounter}`, text: String(f.text ?? ''), at: Date.now() }].slice(-30) } }));
        break;
      }
      case 'nudge': {
        const roomId = String(f.roomId);
        const userId = String(f.userId);
        if (userId === s.me?.id) break;
        nudged.add(`${roomId} ${userId}`, Math.max(1, Number(f.count) || 1));
        break;
      }
      case 'nudge.surprise':
        if (!s.alarm) set({ alarm: String(f.text ?? '').slice(0, 300) || null });
        break;
      case 'contacts.changed':
        void s.loadContacts();
        break;
      case 'call.active': {
        const call = f as unknown as ActiveCall & { t: string };
        set((st) => ({ activeCalls: { ...st.activeCalls, [call.roomId]: call } }));
        break;
      }
      case 'call.end': {
        const roomId = String(f.roomId);
        set((st) => {
          const { [roomId]: _c, ...rest } = st.activeCalls;
          void _c;
          return { activeCalls: rest, ring: st.ring?.roomId === roomId ? null : st.ring };
        });
        break;
      }
      case 'call.ring':
        desktopNotify(`${String(f.fromName)} is calling`, 'Open Hearth Live Messenger to answer.');
        desktopAttention(true);
        set({ ring: { roomId: String(f.roomId), fromUserId: String(f.fromUserId), fromName: String(f.fromName), startedAt: Number(f.startedAt) } });
        break;
      case 'call.ring.stop':
        set((st) => (st.ring?.roomId === String(f.roomId) ? { ring: null } : st));
        break;
      default:
        break;
    }
  }

  /** On how many screens a chat is now. */
  const readers = new Map<string, number>();
  /** Chats whose next page is on its way. */
  const paging = new Set<string>();

  function heldIn(st: State, roomId: string, f: (h: Held) => Held): Pick<State, 'messages' | 'newest' | 'history'> {
    const h = f({ shown: st.messages[roomId] ?? [], start: st.history[roomId] === 'done', newest: st.newest[roomId] });
    return { messages: { ...st.messages, [roomId]: h.shown }, newest: { ...st.newest, [roomId]: h.newest }, history: { ...st.history, [roomId]: h.start ? 'done' : 'more' } };
  }

  async function refreshActive(roomId: string): Promise<void> {
    try {
      const { messages } = await api.messages(roomId);
      set((st) => {
        const sent = (list: Message[]): Message[] => list.filter((m) => !m.id.startsWith('tmp:'));
        return heldIn(st, roomId, (h) => withNewest({ ...h, shown: sent(h.shown), ...(h.newest ? { newest: sent(h.newest) } : {}) }, messages, messages.length >= CHUNK, !!readers.get(roomId)));
      });
    } catch {
      /* the next reconnect tries again */
    }
  }

  function tmpMessage(roomId: string, text: string, replyTo?: Message | null): Message {
    return {
      id: `tmp:${++tmpCounter}:${Date.now()}`,
      roomId,
      userId: get().me!.id,
      body: text,
      createdAt: Date.now(),
      attachments: [],
      reactions: [],
      replyTo: replyTo ? { id: replyTo.id, userId: replyTo.userId, body: replyTo.body } : null,
    };
  }

  /** The sealed form of a message body for this room, or an error sentence when the room is encrypted and the key is not here yet. */
  function seal(room: Room | undefined, text: string): string {
    if (!room?.encrypted) return text;
    const { key, kid } = get().e2ee;
    if (!key || !kid) throw new Error('Set up encryption in this browser first (the banner above the message box).');
    return encryptWithRoomKey(roomKeyFromGroup(key, room.id, 'chat'), kid, text);
  }

  async function deliver(roomId: string, tmp: Message, text: string, replyId?: string): Promise<void> {
    const room = get().rooms.find((r) => r.id === roomId);
    set((st) => ({ pending: { ...st.pending, [tmp.id]: { id: tmp.id, state: 'sending', text, replyTo: replyId } } }));
    try {
      const body = seal(room, text);
      const { message } = await api.sendMessage(roomId, body, replyId);
      set((st) => {
        const { [tmp.id]: _p, ...pending } = st.pending;
        void _p;
        return {
          pending,
          ...heldIn(st, roomId, (h) => added(without(h, tmp.id), message)),
          rooms: sortRooms(st.rooms.map((r) => (r.id === roomId ? { ...r, lastMessage: message } : r))),
        };
      });
    } catch (e) {
      set((st) => ({ pending: { ...st.pending, [tmp.id]: { id: tmp.id, state: 'failed', text, replyTo: replyId } } }));
      get().showToast(errorText(e));
    }
  }

  return {
    boot: 'loading',
    me: null,
    info: null,
    authConfig: null,
    connected: false,
    online: navigator.onLine,
    rooms: [],
    roomsLoaded: false,
    users: {},
    contacts: { contacts: [], incoming: [], outgoing: [] },
    messages: {},
    newest: {},
    history: {},
    pending: {},
    typing: {},
    sending: {},
    events: {},
    nudgeAt: {},
    pendingJump: null,
    setJump: (pendingJump) => set({ pendingJump }),
    activeCalls: {},
    ring: null,
    activeRoomId: null,
    replyTo: {},
    editing: null,
    e2ee: { status: 'unknown', key: null, kid: null, keys: {}, busy: false },
    toast: null,

    async init() {
      onAuthLost(() => {
        realtime.stop();
        set({ boot: 'signedOut', me: null });
      });
      realtime.on(handleFrame);
      realtime.onState((connected) => set({ connected }));
      window.addEventListener('online', () => set({ online: true }));
      window.addEventListener('offline', () => set({ online: false }));
      await adoptFromHash();
      const [info, authConfig] = await Promise.all([api.info().catch(() => null), api.authConfig().catch(() => null)]);
      set({ info, authConfig });
      noteGroup(info);
      startFailover();
      try {
        const { user } = await api.me();
        set({ me: user, boot: 'ready' });
        void refreshPortable();
        await afterSignIn();
      } catch {
        set({ boot: 'signedOut' });
      }
    },

    async signIn(username, password, code) {
      const { user } = await api.login(username.trim(), password, code);
      await keptSession();
      set({ me: user, boot: 'ready' });
      await afterSignIn(password);
    },

    async register(invite, username, displayName, password) {
      const { user } = await api.register(invite.trim(), username.trim(), displayName.trim(), password);
      await keptSession();
      set({ me: user, boot: 'ready' });
      await afterSignIn(password);
    },

    async signOut() {
      try {
        await api.logout();
      } catch {
        /* signed out here either way */
      }
      realtime.stop();
      forgetDevice();
      forgetBackup();
      set({ boot: 'signedOut', me: null, rooms: [], roomsLoaded: false, messages: {}, newest: {}, history: {}, pending: {}, contacts: { contacts: [], incoming: [], outgoing: [] }, users: {}, activeRoomId: null, e2ee: { status: 'unknown', key: null, kid: null, keys: {}, busy: false } });
      setBadge([]);
    },

    showToast(text) {
      const id = ++toastId;
      set({ toast: { id, text } });
      window.setTimeout(() => set((st) => (st.toast?.id === id ? { toast: null } : st)), 4500);
    },

    async loadRooms() {
      try {
        const { rooms } = await api.rooms();
        set((st) => ({ roomsLoaded: true, rooms: sortRooms(rooms), users: mergeUsers(st.users, rooms.flatMap((r) => r.members)) }));
        setBadge(rooms);
      } catch {
        /* offline: keep what is shown */
      }
    },

    async loadContacts() {
      try {
        const [contacts, { users }] = await Promise.all([api.contacts(), api.users()]);
        set((st) => ({ contacts, users: mergeUsers(st.users, [...users, ...contacts.incoming, ...contacts.outgoing]) }));
      } catch {
        /* offline */
      }
    },

    async openRoom(id) {
      set({ activeRoomId: id });
      if (!id) return;
      const st = get();
      if (!st.messages[id]) {
        set((s) => ({ history: { ...s.history, [id]: 'loading' } }));
        await refreshActive(id);
      } else void refreshActive(id);
      const room = get().rooms.find((r) => r.id === id);
      if (room && room.unread > 0) {
        set((s) => ({ rooms: s.rooms.map((r) => (r.id === id ? { ...r, unread: 0 } : r)) }));
        setBadge(get().rooms);
      }
      void api.markRead(id).catch(() => undefined);
    },

    async peekRoom(id) {
      if (get().messages[id]) return;
      set((s) => ({ history: { ...s.history, [id]: 'loading' } }));
      await refreshActive(id);
    },

    async loadOlder(roomId) {
      const first = get().messages[roomId]?.find((m) => !m.id.startsWith('tmp:'));
      if (!first || get().history[roomId] !== 'more' || paging.has(roomId)) return;
      paging.add(roomId);
      try {
        // times can collide, so the oldest millisecond is asked for again, unless it fills a whole page
        let page = await api.messagePage(roomId, `before=${first.createdAt + 1}`);
        if (page.messages.length > CHUNK && page.messages.every((m) => m.createdAt >= first.createdAt)) page = await api.messagePage(roomId, `before=${first.createdAt}`);
        // unless the reader went elsewhere meanwhile
        set((st) => (st.messages[roomId]?.[0]?.id === first.id ? heldIn(st, roomId, (h) => withOlder(h, page.messages, page.older ?? page.messages.length > CHUNK)) : {}));
      } catch {
        /* scrolling on asks again */
      } finally {
        paging.delete(roomId);
      }
    },

    async loadNewer(roomId) {
      const list = get().messages[roomId];
      const last = list?.[list.length - 1];
      if (!last || !get().newest[roomId] || paging.has(roomId)) return;
      paging.add(roomId);
      try {
        let page = await api.messagePage(roomId, `after=${last.createdAt - 1}`);
        if (page.newer && page.messages.every((m) => m.createdAt <= last.createdAt)) page = await api.messagePage(roomId, `after=${last.createdAt}`);
        set((st) => {
          const now = st.messages[roomId];
          if (!st.newest[roomId] || now?.[now.length - 1]?.id !== last.id) return {};
          // an older server can't read forwards: on to the newest messages
          return heldIn(st, roomId, (h) => (page.newer === undefined ? toNewest(h) : withNewer(h, page.messages, page.newer)));
        });
      } catch {
        /* scrolling on asks again */
      } finally {
        paging.delete(roomId);
      }
    },

    toNewest(roomId) {
      if (get().newest[roomId]) set((st) => heldIn(st, roomId, toNewest));
    },

    trim(roomId) {
      if ((get().messages[roomId]?.length ?? 0) > KEEP) set((st) => heldIn(st, roomId, (h) => trimmed(h)));
    },

    async goTo(roomId, id) {
      const here = (): boolean => !!get().messages[roomId]?.some((m) => m.id === id);
      if (here()) return true;
      if (get().newest[roomId]?.some((m) => m.id === id)) { get().toNewest(roomId); return true; }
      try {
        const { messages, older, newer } = await api.messagePage(roomId, `around=${encodeURIComponent(id)}`);
        if (older !== undefined && newer !== undefined) {
          set((st) => heldIn(st, roomId, (h) => heldAt(h, messages, older, newer)));
          return here();
        }
        // an older server: back page by page
        for (let n = 0; n < 60 && !here() && get().history[roomId] === 'more'; n++) {
          const first = get().messages[roomId]?.[0]?.id;
          await get().loadOlder(roomId);
          if (get().messages[roomId]?.[0]?.id === first) break;
        }
      } catch {
        return false;
      }
      return here();
    },

    reading(roomId) {
      readers.set(roomId, (readers.get(roomId) ?? 0) + 1);
      return () => {
        const left = (readers.get(roomId) ?? 1) - 1;
        if (left > 0) { readers.set(roomId, left); return; }
        readers.delete(roomId);
        if (get().messages[roomId]) set((st) => heldIn(st, roomId, closed));
      };
    },

    async openDm(userId) {
      const { room } = await api.openDm(userId);
      set((st) => ({ rooms: upsertRoom(st.rooms, room), users: mergeUsers(st.users, room.members) }));
      return room.id;
    },

    async createGroup(name, memberIds, encrypted) {
      const { room } = await api.createRoom(name.trim(), memberIds, encrypted);
      set((st) => ({ rooms: upsertRoom(st.rooms, room), users: mergeUsers(st.users, room.members) }));
      return room.id;
    },

    async renameRoom(id, name) {
      const { room } = await api.renameRoom(id, name.trim());
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
    },

    async addMembers(id, userIds) {
      const { room, skipped } = await api.addMembers(id, userIds);
      set((st) => ({ rooms: upsertRoom(st.rooms, room), users: mergeUsers(st.users, room.members) }));
      if (skipped.length) get().showToast(`${skipped.length} could not be added.`);
    },

    async removeMember(id, userId) {
      const { room } = await api.removeMember(id, userId);
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
    },

    async leaveRoom(id) {
      await api.leaveRoom(id);
      set((st) => ({ rooms: st.rooms.filter((r) => r.id !== id) }));
    },

    async archiveRoom(id, archived) {
      const { room } = await api.archiveRoom(id, archived);
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
      setBadge(get().rooms);
    },

    async setMuted(id, until) {
      const { room } = await api.setMuted(id, until);
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
      setBadge(get().rooms);
    },

    async setNotifyLevel(id, level) {
      const { room } = await api.setNotifyLevel(id, level);
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
      setBadge(get().rooms);
    },

    async setOwner(id, userId) {
      const { room } = await api.setOwner(id, userId);
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
    },

    async setRoomAvatar(id, file) {
      const { room } = file ? await api.uploadRoomAvatar(id, file) : await api.removeRoomAvatar(id);
      set((st) => ({ rooms: upsertRoom(st.rooms, room) }));
    },

    async send(roomId, text) {
      const body = text.trim();
      if (!body) return;
      const reply = get().replyTo[roomId] ?? null;
      const tmp = tmpMessage(roomId, body, reply);
      set((st) => ({ ...heldIn(st, roomId, (h) => added(toNewest(h), tmp)), replyTo: { ...st.replyTo, [roomId]: null } }));
      await deliver(roomId, tmp, body, reply?.id);
    },

    async sendFiles(roomId, files, caption = '', quality = usePrefs.getState().sendHd ? 'hd' : 'standard') {
      const room = get().rooms.find((r) => r.id === roomId);
      let first = true;
      for (const original of files) {
        // From here on: a video can take a while to be made smaller before any of it goes out.
        const over = outgoing.start(roomId, kindOf(original.name, original.type, original.size));
        try {
          // What is being done to a file that takes a while, and how far it is.
          let shown: string | null = null;
          const say = (doing: string, name: string, part: number): void => {
            const text = `${doing} ${name}: ${Math.floor(part * 100)}%`;
            if (text === shown) return;
            shown = text;
            set({ toast: { id: ++toastId, text } });
          };
          const said = (): void => { if (shown !== null && get().toast?.text === shown) set({ toast: null }); };
          let file: File;
          try {
            file = await prepareVideo(await preparePhoto(original, quality), quality, null, (part) => say('Compressing', original.name, part));
          } finally {
            said();
          }
          const body = first ? caption : '';
          let payload: { blob: Blob; filename: string; encrypted?: boolean; envelope?: string } = { blob: file, filename: file.name || 'file' };
          if (room?.encrypted) {
            const { key, kid } = get().e2ee;
            if (!key || !kid) throw new Error('Set up encryption in this browser first.');
            if (file.size > SEALED_MAX) throw new Error('Files in an encrypted chat can be up to 200 MB.');
            const bytes = new Uint8Array(await file.arrayBuffer());
            const sealed = sealBytes(roomKeyFromGroup(key, roomId, 'file'), kid, bytes, file.type);
            payload = { blob: new Blob([sealed.data as BlobPart], { type: 'application/octet-stream' }), filename: file.name || 'file', encrypted: true, envelope: encodeEnvelope(sealed.envelope) };
          }
          const words = body ? seal(room, body) : '';
          // A big file goes in pieces, and says how far it is.
          const progress = (done: number, size: number): void => say('Sending', payload.filename, done / size);
          let sent: { message: Message } | null = null;
          try {
            if (payload.blob.size > PIECES_FROM) sent = await uploadInPieces(roomId, { ...payload, body: words }, progress);
          } finally {
            said();
          }
          const { message } = sent ?? (await api.upload(roomId, payload, words));
          set((st) => ({
            ...heldIn(st, roomId, (h) => added(toNewest(h), message)),
            rooms: sortRooms(st.rooms.map((r) => (r.id === roomId ? { ...r, lastMessage: message } : r))),
          }));
        } catch (e) {
          get().showToast(errorText(e));
          break;
        } finally {
          over();
        }
        first = false;
      }
    },

    alarm: null,
    closeAlarm: () => set({ alarm: null }),

    sendNudge(roomId) {
      // As often and as fast as you like. Every one is sent and counted; the line, the shake and the buzz keep up at their own pace.
      realtime.send({ t: 'nudge', roomId });
      playSound('nudge');
      nudging.add(roomId);
    },

    sayVoiceNotesOff(roomId) {
      const room = get().rooms.find((r) => r.id === roomId);
      const text = room && voiceNotesOffLine(room, get().me?.id ?? '');
      if (!text) return false;
      // Said again, the line moves down instead of piling up.
      set((st) => ({ events: { ...st.events, [roomId]: [...(st.events[roomId] ?? []).filter((e) => e.text !== text), { id: `ev${++tmpCounter}`, text, at: Date.now() }].slice(-30) } }));
      return true;
    },

    async retry(roomId, tmpId) {
      const p = get().pending[tmpId];
      const tmp = (get().newest[roomId] ?? get().messages[roomId])?.find((m) => m.id === tmpId);
      if (!p || !tmp) return;
      await deliver(roomId, tmp, p.text, p.replyTo);
    },

    discard(roomId, tmpId) {
      set((st) => {
        const { [tmpId]: _p, ...pending } = st.pending;
        void _p;
        return { pending, ...heldIn(st, roomId, (h) => without(h, tmpId)) };
      });
    },

    async edit(message, text) {
      const room = get().rooms.find((r) => r.id === message.roomId);
      try {
        const { message: m } = await api.editMessage(message.id, seal(room, text.trim()));
        set((st) => ({ editing: null, ...heldIn(st, m.roomId, (h) => changed(h, m.id, () => m)) }));
      } catch (e) {
        get().showToast(errorText(e));
      }
    },

    async remove(message) {
      try {
        await api.deleteMessage(message.id);
      } catch (e) {
        get().showToast(errorText(e));
      }
    },

    async react(message, emoji) {
      noteReaction(emoji);
      try {
        const { message: m } = await api.react(message.id, emoji);
        set((st) => heldIn(st, m.roomId, (h) => changed(h, m.id, () => m)));
      } catch (e) {
        get().showToast(errorText(e));
      }
    },

    async pin(message) {
      try {
        await api.pin(message.id);
      } catch (e) {
        get().showToast(errorText(e));
      }
    },

    async forward(message, roomId) {
      try {
        const { message: m } = await api.forward(message.id, roomId);
        set((st) => ({ ...(st.messages[roomId] ? heldIn(st, roomId, (h) => added(h, m)) : {}), rooms: sortRooms(st.rooms.map((r) => (r.id === roomId ? { ...r, lastMessage: m } : r))) }));
        get().showToast('Forwarded');
      } catch (e) {
        get().showToast(errorText(e));
      }
    },

    setReply(roomId, m) {
      set((st) => ({ replyTo: { ...st.replyTo, [roomId]: m }, editing: null }));
    },

    setEditing(m) {
      set({ editing: m });
    },

    typingNow(roomId) {
      const now = Date.now();
      if (now - (lastTypingSent[roomId] ?? 0) < 3000) return;
      lastTypingSent[roomId] = now;
      realtime.send({ t: 'typing', roomId, typing: true });
    },

    async addContact(who) {
      await api.addContact(who.trim().replace(/^@/, ''));
      await get().loadContacts();
    },

    async acceptContact(id) {
      await api.acceptContact(id);
      await get().loadContacts();
    },

    async removeContact(id) {
      await api.removeContact(id);
      await get().loadContacts();
    },

    setStatus(status) {
      const me = get().me;
      if (!me) return;
      realtime.send({ t: 'presence.set', status, statusMessage: me.statusMessage });
      set({ me: { ...me, status } });
    },
    async deleteChat(id) {
      await api.deleteChat(id);
      set((st) => ({ rooms: st.rooms.filter((r) => r.id !== id) }));
      if (location.hash === `#/chat/${id}`) location.hash = '#/';
    },
    async updateProfile(p) {
      const { user } = await api.updateMe(p);
      set((st) => ({ me: user, users: mergeUsers(st.users, [user]) }));
    },

    async setAvatar(file) {
      const { user } = file ? await api.uploadAvatar(file) : await api.removeAvatar();
      set((st) => ({ me: user, users: mergeUsers(st.users, [user]) }));
    },

    async setupE2ee(createIfMissing) {
      set((st) => ({ e2ee: { ...st.e2ee, busy: true } }));
      try {
        const g: GroupState = await ensureGroupKey(loadOrCreateDevice(), { createIfMissing });
        set({ e2ee: { status: g.status === 'ready' ? 'ready' : g.status === 'waiting' ? 'waiting' : 'none', key: g.key, kid: g.kid, keys: g.keys, busy: false } });
        if (createIfMissing && g.key) void backUpNow().catch(() => undefined);
      } catch (e) {
        set((st) => ({ e2ee: { ...st.e2ee, busy: false } }));
        get().showToast(errorText(e));
      }
    },

    text(m) {
      const { key, keys } = get().e2ee;
      return decryptBody(m.roomId, m.body, key, null, keys);
    },
  };

  /**
   * Right after signing in, ask who we are. If the server does not know, the browser did not keep the session cookie (Safari's "Block All
   * Cookies", a private tab, an in-app browser), and "unauthorized" would be all the person ever saw. Say what to change instead.
   */
  async function keptSession(): Promise<void> {
    // An installed iPhone app can take a moment to hand a new cookie to its network requests, so the first asks may not carry it yet.
    for (const wait of [0, 400, 1200]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        await api.me();
        return;
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) throw e;
      }
    }
    throw new ApiError(401, 'You signed in, but this browser did not keep the sign-in. Allow cookies for this site. On iPhone: Settings, Apps, Safari, turn off Block All Cookies, and use a normal tab, not a private one or the browser built into another app.');
  }

  async function afterSignIn(password?: string): Promise<void> {
    void refreshPortable();
    realtime.start();
    await Promise.all([get().loadRooms(), get().loadContacts()]);
    // Join the encryption key if this account already has one (another device or phone hands it over).
    void get().setupE2ee(false).then(() => {
      const me = get().me;
      if (me) void backupSignedIn(me.id, password, () => void get().setupE2ee(false));
    });
  }
});
