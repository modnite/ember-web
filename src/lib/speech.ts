/**
 * Reads incoming messages aloud, one after another. A message that arrives while another is being
 * read is queued, never allowed to cut it off.
 *
 * Two engines, chosen per sentence: the browser's own voices when they exist, and the server's voice
 * (the same Sam the assistant uses) when they do not. The second path matters on Linux desktops built
 * on WebKitGTK, where speechSynthesis can be present but silent — accepting an utterance and never
 * firing its end event, which used to stall the queue for good.
 */
const queue: string[] = [];
let speaking = false;

export const speechAvailable = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Voices arrive asynchronously in some browsers, so give an empty list one short chance to fill. */
function withVoices(timeoutMs = 700): Promise<SpeechSynthesisVoice[]> {
  if (!speechAvailable()) return Promise.resolve([]);
  const now = window.speechSynthesis.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.onvoiceschanged = null;
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.onvoiceschanged = finish;
    setTimeout(finish, timeoutMs);
  });
}

/** Speak one sentence with a device voice. Resolves false when there is no usable engine. */
async function deviceVoice(text: string): Promise<boolean> {
  const voices = await withVoices();
  if (voices.length === 0) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      finish(false);
      return;
    }
    // A silent engine accepts the utterance and reports nothing, so stop waiting on it and let the
    // server voice take this sentence instead of hanging the queue.
    const budget = Math.max(5000, text.length * 130);
    setTimeout(() => {
      if (settled) return;
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* nothing to cancel */
      }
      finish(false);
    }, budget);
  });
}

/** Speak one sentence with the server's voice. */
async function serverVoice(text: string): Promise<void> {
  const res = await fetch(`/api/tts?voice=Sam&text=${encodeURIComponent(text)}`, { credentials: 'include' });
  if (!res.ok) return;
  const blob = await res.blob();
  const src = URL.createObjectURL(blob);
  try {
    const audio = new Audio(src);
    await new Promise<void>((resolve) => {
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      void audio.play().catch(() => resolve());
    });
  } finally {
    URL.revokeObjectURL(src);
  }
}

async function pump(): Promise<void> {
  if (speaking) return;
  speaking = true;
  while (queue.length > 0) {
    const next = queue.shift() as string;
    let spoke = false;
    try {
      spoke = await deviceVoice(next);
    } catch {
      spoke = false;
    }
    if (!spoke) {
      try {
        await serverVoice(next);
      } catch {
        /* a sentence that cannot be spoken must not stop the ones behind it */
      }
    }
  }
  speaking = false;
}

export function say(text: string): void {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  queue.push(clean);
  void pump();
}

/** Stop and forget everything queued (the setting was turned off, or the chat closed). */
export function hush(): void {
  queue.length = 0;
  if (speechAvailable()) window.speechSynthesis.cancel();
  speaking = false;
}
