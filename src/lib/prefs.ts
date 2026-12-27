import { STORED } from './storedNames';
import { create } from 'zustand';

/** Settings kept on this browser. Everything is read and written defensively: storage can be blocked (private windows, some iOS modes). */
export interface Prefs {
  theme: 'system' | 'light' | 'dark' | 'black';
  /** The accent colour as "#rrggbb", or empty for Hearth blue. */
  accent: string;
  /** The flat colour under the doodles: the chat's own, a wash of the accent, or a photo. */
  wallpaper: 'default' | 'accent' | 'photo';
  /** The doodles over the flat colour. */
  doodles: boolean;
  /** How much a photo wallpaper is darkened, 0 to 70. */
  wallpaperDim: number;
  /** Counts photo changes, so the page redraws the wallpaper. */
  wallpaperPhoto: number;
  /** Compact makes rows, headers and text smaller, so more fits in a window. */
  compact: boolean;
  enterSends: boolean;
  sounds: boolean;
  spellcheck: boolean;
  /** See your own camera like a mirror in calls (others always see you as you are). */
  mirrorSelf: boolean;
  /** Flip the front camera before sending (for phones whose camera hands over an already flipped picture). Auto means: Samsung models. */
  flipFront: 'auto' | 'on' | 'off';
  crashReports: boolean;
  /** Photos and videos go out in HD (more detail, larger) instead of Standard. */
  sendHd: boolean;
  /** "Mira says:" above each run of messages. */
  says: boolean;
  /** A Nudge button in the top bar of every chat. Off puts Nudge in the attach menu. */
  nudgeButton: boolean;
  /** Read incoming messages aloud, one at a time. Off by default. */
  readAloud: boolean;
  /** Which server voice reads aloud where the device has none: Sam (the nostalgic one), Mary or Mike. */
  speechVoice: 'Sam' | 'Mary' | 'Mike';
  /** The desktop app: each chat opens in a window of its own (on by default there). Off keeps everything in the one window. */
  desktopChatWindows: boolean;
  /** The desktop app: system notices for new messages, nudges and calls, and a flashing taskbar button. */
  desktopAlerts: boolean;
  /** Pictures in the square frame with the status colour. Off: plain rounded pictures with a small status square. */
  framedTiles: boolean;
  /** Notes about a low battery in calls, yours and the others'. */
  lowBatteryNotes: boolean;
  /** Notifications show what the message says. */
  showText: boolean;
  /** The sound for a new message and for a ring: Hearth Live Messenger's own, none, or a file you chose. */
  messageSound: 'own' | 'none' | 'file';
  callSound: 'own' | 'none' | 'file';
  /** The devices chosen for calls (empty: the browser's own choice). */
  micId: string;
  /** Background noise is taken out of the microphone in calls. */
  lessNoise: boolean;
  camId: string;
  speakerId: string;
  /** What stands behind you in calls. */
  background: 'off' | 'blur' | 'remove';
  /** The colour that stands there when the room is removed. */
  backgroundColour: string;
  /** Whole pictures with bars around them in calls, instead of pictures that fill their tile. */
  fitVideo: boolean;
  /** The call floats above other windows in a small window of its own, where the browser can do that. */
  keepOnTop: boolean;
}

const KEY = `${STORED}.prefs`;
const DEFAULTS: Prefs = { theme: 'system', accent: '', wallpaper: 'default', doodles: true, wallpaperDim: 0, wallpaperPhoto: 0, compact: false, framedTiles: true, lowBatteryNotes: true, showText: true, enterSends: false, sounds: true, spellcheck: true, mirrorSelf: true, lessNoise: true, flipFront: 'auto', crashReports: true, says: true, sendHd: false, nudgeButton: true, readAloud: false, speechVoice: 'Sam', desktopAlerts: true, desktopChatWindows: true, messageSound: 'own', callSound: 'own', micId: '', camId: '', speakerId: '', background: 'off', backgroundColour: '#2f6f94', fitVideo: false, keepOnTop: false };

/** The first wallpaper choices (doodles, gradient, dots, plain) become a flat colour with the doodles switched on or off. */
const NEW_ACCENT: Record<string, string> = {
  '#2f6fed': '#2f66e8', '#0f9d8a': '#0fa08f', '#2e9e4f': '#22b03c', '#e0a100': '#ffbe00', '#d93025': '#e0352f', '#d6336c': '#e0407f', '#7048e8': '#7a35e8', '#607d8b': '#566b7e',
};

function migrate(before: Record<string, unknown>): Record<string, unknown> {
  // The accents changed with the new icon (Dec 27): a colour saved from the list before becomes its new version.
  const saved = typeof before.accent === 'string' && NEW_ACCENT[before.accent] ? { ...before, accent: NEW_ACCENT[before.accent] } : before;
  const w = saved.wallpaper;
  if (w === 'doodle' || w === 'dots') return { ...saved, wallpaper: 'default', doodles: true };
  if (w === 'plain') return { ...saved, wallpaper: 'default', doodles: false };
  if (w === 'gradient') return { ...saved, wallpaper: 'accent', doodles: false };
  return saved;
}

/** The Nudge button was left out of the top bar on narrow screens, and every browser kept that choice. It is on for everyone once; after that it is theirs. */
function nudgeInBar(saved: Record<string, unknown>): Record<string, unknown> {
  if (saved.nudgeInBarDone) return saved;
  return { ...saved, nudgeButton: true, nudgeInBarDone: true };
}

/** The app's own sounds used to be saved under its first name. */
function ownSounds(saved: Record<string, unknown>): Record<string, unknown> {
  const own = (v: unknown): unknown => (v === STORED ? 'own' : v);
  return { ...saved, ...('messageSound' in saved && { messageSound: own(saved.messageSound) }), ...('callSound' in saved && { callSound: own(saved.callSound) }) };
}

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...(nudgeInBar(ownSounds(migrate(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>))) as Partial<Prefs>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const usePrefs = create<Prefs & { set: (p: Partial<Prefs>) => void }>((set, get) => ({
  ...load(),
  set: (p) => {
    set(p);
    const { set: _s, ...prefs } = get();
    void _s;
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      /* not saved: still applied for this visit */
    }
  },
}));
