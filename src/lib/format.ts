import type { Message, Room, User } from './types';

export const initials = (name: string): string => (name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('') || '?').toUpperCase();

const dayMs = 86_400_000;
const startOfDay = (t: number): number => new Date(t).setHours(0, 0, 0, 0);

/** "1:21 PM", "Yesterday", "Mon", "30 Oct" the way a chat list shows the last activity. */
export function listTime(t: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / dayMs);
  if (days <= 0) return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Date(t).toLocaleDateString([], { weekday: 'short' });
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', ...(days > 300 ? { year: '2-digit' } : {}) });
}

export const clock = (t: number): string => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday", or the date: the small pill between days in a chat. */
export function dayLabel(t: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / dayMs);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(t).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', ...(days > 300 ? { year: 'numeric' } : {}) });
}

export const sameDay = (a: number, b: number): boolean => startOfDay(a) === startOfDay(b);

export function roomTitle(room: Room, meId: string): string {
  if (room.kind === 'dm') return room.members.find((m) => m.id !== meId)?.displayName || room.name || 'Chat';
  return room.name || 'Group';
}

export function roomPeer(room: Room, meId: string): User | undefined {
  return room.kind === 'dm' ? room.members.find((m) => m.id !== meId) : undefined;
}

export const isOnline = (u?: User | null): boolean => !!u && (u.status === 'online' || u.status === 'away' || u.status === 'busy');

export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
}

/** A sticker is an ordinary picture whose file name says so, so every other client shows it as a picture. */
export const isSticker = (a: { filename: string }): boolean => /^sticker-.*\.(webp|png|gif)$/.test(a.filename);

const VIDEO = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'asf', 'flv', 'mpg', 'mpeg', 'mts', 'm2ts', 'ogv', '3gp', '3g2', 'vob', 'dv'];
const SOUND = ['mp3', 'm4a', 'm4b', 'aac', 'flac', 'wav', 'ogg', 'oga', 'opus', 'wma', 'aif', 'aiff', 'aifc', 'caf', 'amr', 'ape', 'wv', 'tta', 'mka'];
const PHOTO = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'];
const DRAWN = ['jpeg', 'jpg', 'pjpeg', 'png', 'x-png', 'apng', 'gif', 'webp', 'bmp', 'x-ms-bmp', 'heic', 'heif', 'avif'];
const NOTES = ['mid', 'midi', 'kar', 'm3u', 'm3u8', 'pls'];
const NOTE_TYPES = ['audio/midi', 'audio/mid', 'audio/x-midi', 'audio/mpegurl', 'audio/x-mpegurl', 'audio/x-scpls'];
const OPAQUE = 'application/octet-stream';

/**
 * The type a file is treated as, small letters only. What the sender's system said is often missing or wrong, so the name helps, and types
 * that only sound like a picture, video or sound (a playlist, a drawing program's file, TypeScript) are plain files. The desktop (models.rs)
 * and Android apps (Models.kt) do the same; their docs/attachments/cases.json (copy in src/test/data) is tested against all three, so
 * change them together.
 */
export function realType(name: string, mime: string, size: number): string {
  const m = (mime.split(';')[0] ?? '').trim().toLowerCase();
  const ext = (/\.([^.]*)$/.exec(name)?.[1] ?? '').toLowerCase();
  if ((NOTES.includes(ext) && !m.startsWith('text/')) || NOTE_TYPES.includes(m)) return OPAQUE;
  // Source code; a recording with this name is far larger.
  if (ext === 'ts' && m.startsWith('video/') && size < 1048576) return OPAQUE;
  if (m.startsWith('image/') && !DRAWN.includes(m.slice(6))) return OPAQUE;
  const unsaid = ['', OPAQUE, 'application/x-matroska', 'application/ogg'].includes(m);
  if (SOUND.includes(ext) && (unsaid || m.startsWith('video/'))) return ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`;
  if (unsaid && VIDEO.includes(ext)) return 'video/mp4';
  if (unsaid && PHOTO.includes(ext)) return `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  return m || OPAQUE;
}

/** Recorded in a Hearth app, as opposed to a sound file someone sent: every version of every client names its recordings voice-<time>.<type>. */
export const isRecording = (name: string): boolean => !name || /^voice-[0-9]+\.[a-z0-9]+$/i.test(name);

export function lastActivity(room: Room): number {
  // A nudge is activity even when it carries no message: without this the room never moves up.
  return Math.max(room.lastMessage?.createdAt ?? 0, room.nudgedAt ?? 0, room.createdAt);
}

export const messagePreview = (m: Message | null | undefined, text: string): string => {
  if (!m) return '';
  if (m.deletedAt) return 'This message was deleted';
  if (text) return text;
  const a = m.attachments[0];
  if (!a) return '';
  if (isSticker(a)) return 'Sticker';
  const type = realType(a.filename, a.mime, a.size);
  if (type.startsWith('image/')) return 'Photo';
  if (type.startsWith('video/')) return 'Video';
  if (type.startsWith('audio/') && isRecording(a.filename)) return 'Voice message';
  return a.filename || 'File';
};

export type Presence = 'online' | 'busy' | 'away' | 'offline';
export const presenceOf = (u?: { status: string } | null): Presence => (u?.status === 'online' || u?.status === 'busy' || u?.status === 'away' ? u.status : 'offline');
/** A chat's frame: the other person's presence, or online when anybody else in the group is around. */
export const roomPresence = (room: Room, meId: string): Presence => (room.kind === 'group' ? (room.members.some((m) => m.id !== meId && isOnline(m)) ? 'online' : 'offline') : presenceOf(roomPeer(room, meId)));
export const STATUS_WORDS: Record<string, string> = { online: 'Available', busy: 'Busy', away: 'Away', invisible: 'Appear offline', offline: 'Offline' };
