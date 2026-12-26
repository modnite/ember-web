/** "Mira is sending a photo…": telling the others in a chat that something is on its way, and showing it when they do. */
import { isRecording, realType } from './format';

/** The words the server knows. One this app doesn't know yet shows as a file. */
export type SendingKind = 'recording' | 'voice' | 'photo' | 'gif' | 'video' | 'sound' | 'file';

/** Said again this often while it lasts. */
export const REPEAT_MS = 5000;
/** Without a repeat the notice goes away by itself. */
export const FADES_MS = 15_000;

export function kindOf(name: string, mime: string, size: number): SendingKind {
  const type = realType(name, mime, size);
  if (type === 'image/gif') return 'gif';
  if (type.startsWith('image/')) return 'photo';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return isRecording(name) ? 'voice' : 'sound';
  return 'file';
}

const WORDS: Record<string, string> = {
  recording: 'recording a voice note',
  voice: 'sending a voice note',
  photo: 'sending a photo',
  gif: 'sending a GIF',
  video: 'sending a video',
  sound: 'sending a sound file',
};
export const doing = (what: string): string => WORDS[what] ?? 'sending a file';

/** The line above the message box. Who is sending something is not also said to be typing. */
export function busyLine(sending: { name: string; what: string }[], typing: string[]): string {
  const parts: string[] = [];
  if (sending.length === 1) parts.push(`${sending[0]!.name} is ${doing(sending[0]!.what)}…`);
  else if (sending.length) {
    const same = sending.every((s) => s.what === sending[0]!.what);
    parts.push(`${sending.map((s) => s.name).join(', ')} are ${same ? doing(sending[0]!.what) : 'sending files'}…`);
  }
  if (typing.length) parts.push(`${typing.join(', ')} ${typing.length > 1 ? 'are' : 'is'} typing…`);
  return parts.join(' ');
}

/** What this browser is sending, per chat. The newest thing counts; when it ends, one still going shows again. */
export class Outgoing {
  private busy = new Map<string, { id: number; what: SendingKind }[]>();
  private next = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private say: (roomId: string, what: SendingKind | null) => void) {}

  /** Call the answer when it is sent, cancelled or failed. */
  start(roomId: string, what: SendingKind): () => void {
    const id = this.next++;
    this.busy.set(roomId, [...(this.busy.get(roomId) ?? []), { id, what }]);
    this.say(roomId, what);
    this.timer ??= setInterval(() => this.busy.forEach((list, room) => this.say(room, list[list.length - 1]!.what)), REPEAT_MS);
    return () => {
      const was = this.busy.get(roomId) ?? [];
      const left = was.filter((x) => x.id !== id);
      if (left.length === was.length) return;
      if (left.length) this.busy.set(roomId, left);
      else this.busy.delete(roomId);
      this.say(roomId, left[left.length - 1]?.what ?? null);
      if (!this.busy.size && this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    };
  }
}
