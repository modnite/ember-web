import { expect, it } from 'vitest';
import type { Message, Room, User } from './types';
import { voiceNotesOffLine, withoutHiddenVoiceNotes } from './voiceNotes';

const user = (id: string, off: number | null = null): User => ({ id, username: id, displayName: id, avatarColor: '', status: 'online', statusMessage: '', voiceNotesOffSince: off });
const msg = (at: number, filename: string, body = ''): Message => ({ id: 'm', roomId: 'r', userId: 'Sam', body, createdAt: at, attachments: [{ id: 'a', filename, mime: 'audio/aac', size: 9 }], reactions: [] });
const room = (...members: User[]): Room => ({ id: 'r', kind: 'group', members }) as unknown as Room;

it('hides only voice notes that came after they were switched off', () => {
  const me = user('Me', 100);
  expect(withoutHiddenVoiceNotes(msg(200, 'voice-1.aac'), me)).toBeNull();
  expect(withoutHiddenVoiceNotes(msg(200, 'voice-1.aac', 'listen'), me)?.attachments).toEqual([]);
  expect(withoutHiddenVoiceNotes(msg(50, 'voice-1.aac'), me)?.attachments).toHaveLength(1);
  expect(withoutHiddenVoiceNotes(msg(200, 'song.flac'), me)?.attachments).toHaveLength(1);
  const sealed = msg(200, 'voice-1.webm');
  sealed.attachments[0]!.mime = 'application/octet-stream';
  expect(withoutHiddenVoiceNotes(sealed, me)).toBeNull();
  expect(withoutHiddenVoiceNotes(msg(200, 'voice-1.aac'), user('Me'))?.attachments).toHaveLength(1);
  expect(withoutHiddenVoiceNotes({ ...msg(200, 'voice-1.aac'), userId: 'Me' }, me)?.attachments).toHaveLength(1);
});

it('names who has them off', () => {
  expect(voiceNotesOffLine(room(user('Me', 1), user('Sam')), 'Me')).toBeNull();
  expect(voiceNotesOffLine(room(user('Me'), user('Sam', 1)), 'Me')).toBe('Sam has voice notes turned off.');
  expect(voiceNotesOffLine(room(user('Me'), user('Sam', 1), user('Ann', 1), user('Bo', 1)), 'Me')).toBe('Sam, Ann and Bo have voice notes turned off.');
});
