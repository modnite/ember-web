import { usePrefs } from './prefs';

/**
 * Reads incoming messages aloud, one after another. A message that arrives while another is being
 * read is queued, never allowed to cut it off.
 *
 * Two engines, chosen per sentence: the browser's own voices when they exist, and the server's voice
 * (OpenSAPI4: Sam, Mary, Mike) when they do not. The second path matters on Linux desktops built on
 * WebKitGTK, where speechSynthesis can be present but silent — accepting an utterance and never
 * firing its end event, which used to stall the queue for good.
 *
 * The server path pays a round trip per sentence, so the next sentence is fetched while the current
 * one is still playing. That is the difference between a conversation and a slideshow.
 */
const queue: string[] = [];
let speaking = false;

/** Sentences already fetched or being fetched, keyed by voice and text. Small on purpose. */
const prefetched = new Map<string, Promise<Blob | null>>();
const PREFETCH_MAX = 4;

const currentVoice = (): string => {
  const chosen = usePrefs.getState().speechVoice;
  return chosen === 'Mary' || chosen === 'Mike' ? chosen : 'Sam';
};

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

function fetchVoice(voice: string, text: string): Promise<Blob | null> {
  const key = `${voice}\u0000${text}`;
  const known = prefetched.get(key);
  if (known) return known;
  const pending = fetch(`/api/tts?voice=${encodeURIComponent(voice)}&text=${encodeURIComponent(text)}`, { credentials: 'include' })
    .then((r) => (r.ok ? r.blob() : null))
    .catch(() => null);
  prefetched.set(key, pending);
  while (prefetched.size > PREFETCH_MAX) {
    const oldest = prefetched.keys().next().value;
    if (oldest === undefined || oldest === key) break;
    prefetched.delete(oldest);
  }
  return pending;
}

/** Speak one sentence with the server's voice, using a prefetched copy when there is one. */
async function serverVoice(text: string): Promise<void> {
  const voice = currentVoice();
  const blobPromise = fetchVoice(voice, text);
  // Warm the next sentence while this one is still being fetched and played.
  const next = queue[0];
  if (next) void fetchVoice(voice, next);
  const blob = await blobPromise;
  if (!blob) return;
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

/** Reading aloud is for the chat you are looking at, not for the tab somebody left open. */
const inFront = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

// Leaving the tab stops the sentence in progress and drops what was queued: nobody wants the chat
// talking over whatever they switched to.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!inFront()) hush();
  });
}

export function say(text: string): void {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || !inFront()) return;
  queue.push(clean);
  void pump();
}

/** Stop and forget everything queued (the setting was turned off, the chat closed, or the tab left). */
export function hush(): void {
  queue.length = 0;
  if (speechAvailable()) window.speechSynthesis.cancel();
  speaking = false;
}
