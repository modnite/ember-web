/**
 * Reads incoming messages aloud, one after another. A message that arrives while another is being
 * read is queued, never allowed to cut it off. Nothing is spoken when the browser has no voice.
 */
const queue: string[] = [];
let speaking = false;

export const speechAvailable = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

function pump(): void {
  if (speaking || queue.length === 0) return;
  const next = queue.shift() as string;
  const utterance = new SpeechSynthesisUtterance(next);
  utterance.rate = 1;
  utterance.pitch = 1;
  speaking = true;
  const done = (): void => { speaking = false; pump(); };
  utterance.onend = done;
  utterance.onerror = done;
  window.speechSynthesis.speak(utterance);
}

export function say(text: string): void {
  if (!speechAvailable() || !text.trim()) return;
  queue.push(text);
  pump();
}

/** Stop and forget everything queued (settings turned off, chat closed). */
export function hush(): void {
  queue.length = 0;
  if (speechAvailable()) window.speechSynthesis.cancel();
  speaking = false;
}
