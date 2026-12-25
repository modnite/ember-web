import type { Attachment, Message, Room, User } from './types';
import { isRecording } from './format';

/** Recorded in a Hearth app, by its name as on the server. A sealed one carries no type of its own, so the type only rules out pictures and videos. */
export const isVoiceNote = (a: Attachment): boolean => isRecording(a.filename) && !/^(image|video)\//i.test(a.mime);

export const voiceNotesOff = (u?: User | null): boolean => !!u?.voiceNotesOffSince;

/** A voice note that reached me in a group while I have them off: shown as a line, not a player. What came before that moment still plays. */
export const isHiddenVoiceNote = (a: Attachment, at: number, from: string, me?: User | null): boolean =>
  !!me?.voiceNotesOffSince && from !== me.id && at >= me.voiceNotesOffSince && isVoiceNote(a);

/** The message without the voice notes I don't take, or null when nothing is left of it. */
export function withoutHiddenVoiceNotes(m: Message, me?: User | null): Message | null {
  const attachments = m.attachments.filter((a) => !isHiddenVoiceNote(a, m.createdAt, m.userId, me));
  if (attachments.length === m.attachments.length) return m;
  return attachments.length || m.body ? { ...m, attachments } : null;
}

/** Who in this chat has voice notes off, as the line its other members see; null when nobody has. */
export function voiceNotesOffLine(room: Room, meId: string): string | null {
  const names = room.members.filter((u) => u.id !== meId && voiceNotesOff(u)).map((u) => u.displayName);
  if (!names.length) return null;
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${who} ${names.length === 1 ? 'has' : 'have'} voice notes turned off.`;
}
