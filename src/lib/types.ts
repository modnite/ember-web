/** What the Hearth server sends, as Hearth Live Messenger (Android) models it. */

export interface User {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatar?: string | null;
  wallpaper?: string | null;
  status: 'online' | 'away' | 'busy' | 'invisible' | 'offline' | string;
  statusMessage: string;
  /** When this person switched voice notes off, null while they are on. Missing: a server that can't do it. */
  voiceNotesOffSince?: number | null;
}

export interface Attachment {
  id: string;
  filename: string;
  mime: string;
  size: number;
  width?: number | null;
  height?: number | null;
  /** 1 when the file is sealed with the end-to-end key. */
  encrypted?: number;
  envelope?: string;
}

/** One file shared in a room, from the room's media list. */
export interface RoomMediaItem extends Attachment {
  createdAt: number;
  messageId: string;
  userId: string;
}

export interface Reaction {
  user_id: string;
  emoji: string;
}

export interface MessageQuote {
  id: string;
  userId: string;
  body: string;
  deleted?: boolean;
}

export interface Message {
  id: string;
  roomId: string;
  userId: string;
  body: string;
  createdAt: number;
  editedAt?: number | null;
  deletedAt?: number | null;
  replyTo?: MessageQuote | null;
  forwarded?: boolean;
  attachments: Attachment[];
  reactions: Reaction[];
  user?: User | null;
}

export interface RoomRead {
  userId: string;
  lastReadAt: number;
}

export interface Room {
  id: string;
  kind: 'group' | 'dm';
  name: string;
  topic: string;
  avatar?: string | null;
  encrypted: boolean;
  createdAt: number;
  /** Who made the group, the one who may remove people. */
  createdBy?: string | null;
  /** Client-only: when this room last received a nudge, so it can move up the list. */
  nudgedAt?: number;
  /** When this chat stops being muted, in server milliseconds; null or absent means not muted. */
  mutedUntil?: number | null;
  /** How much of this chat reaches me: everything, only when I am named, or nothing. */
  notifyLevel?: 'all' | 'mentions' | 'none';
  members: User[];
  lastMessage: Message | null;
  unread: number;
  archived?: boolean;
  reads?: RoomRead[];
  pinned?: Message[];
  /** Pins whose banner I closed. */
  pinsClosed?: string[];
}

export interface Contacts {
  contacts: string[];
  incoming: User[];
  outgoing: User[];
}

export interface LinkPreview {
  url: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  siteName?: string | null;
}

export interface SearchResult {
  message: Message;
  room?: { id: string; kind: string; name: string } | null;
}

export interface CallToken {
  url: string;
  token: string;
  room: string;
  /** Missing from servers that don't know call keys. */
  encryption?: CallEncryption;
}

export interface CallWrap { eph: string; n: string; ct: string }
/** The key a call has now, and this device's wrap of it. */
export interface CallKeyNow { keyId: string | null; wrap: CallWrap | null }
export interface CallEncryption extends Partial<CallKeyNow> { mode: 'none' | 'chat' | 'call' }

export interface ActiveCall {
  roomId: string;
  ringing: boolean;
  startedBy: string;
  startedByName: string;
  startedAt: number;
  participants: string[];
}

export interface IncomingRing {
  roomId: string;
  fromUserId: string;
  fromName: string;
  startedAt: number;
}

export interface AuthConfig {
  registration: 'open' | 'invite' | string;
  twoStep?: boolean;
}

export interface ServerInfo {
  software?: string;
  version?: string;
  apiVersion?: number;
  name?: string;
  motd?: string;
  registration?: string;
  /** Present when this server has mirrors: who is in the group and whether this one is serving people. */
  cluster?: { epoch: number; writable: boolean; nodes: Array<{ url: string; rank: number }> };
  features?: { calls?: boolean; push?: boolean; backups?: boolean; browser?: boolean; twoStep?: boolean; friends?: boolean; crashReports?: boolean };
}

export interface FriendCode {
  code: string;
  display: string;
}

export interface LookupResult {
  user: User | null;
  relation: 'none' | 'contact' | 'incoming' | 'outgoing' | 'blocked' | string;
}

export interface TwoStepStatus {
  enabled: boolean;
  recoveryLeft: number;
}

export interface E2eeWrap {
  senderDevice: string;
  keyId: string;
  eph: string;
  n: string;
  ct: string;
}

export interface E2eeDevice {
  id: string;
  userId: string;
  displayName: string;
  publicKey: string;
  createdAt: number;
  keyIds: string[];
}
