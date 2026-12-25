// Videos on their way out: brought down to the chosen quality, and cut. The numbers and rules follow the Android app (data/MediaCompressor.kt).
// It is done with the browser's own video encoder; the code around it is only fetched when it is needed.
import type { ConversionOptions, Input, InputVideoTrack } from 'mediabunny';
import type { Quality } from './photo';

/** The shortest side of a video at most, in pixels, and the bits a second for its pictures. */
export const videoShortSide = (q: Quality): number => (q === 'hd' ? 1080 : 720);
export const videoBits = (q: Quality): number => (q === 'hd' ? 6_000_000 : 2_000_000);
const SOUND_BITS = 160_000;
/** An encoder that has not moved for this long is stuck. */
const STUCK_MS = 30_000;

/** The size a video is brought to: never enlarged, the short side at most `side`, both sides even as encoders want. */
export function videoSize(w: number, h: number, side: number): [number, number] {
  const k = Math.min(1, side / Math.max(1, Math.min(w, h)));
  const even = (n: number): number => Math.max(2, Math.round((n * k) / 2) * 2);
  return [even(w), even(h)];
}

/** Whether a video is big enough for its length that making it smaller helps. One already below the target comes out no smaller. */
export const videoShrinks = (bytes: number, seconds: number, q: Quality): boolean => !(seconds > 0) || (bytes * 8) / seconds > videoBits(q) + SOUND_BITS;

export interface Part { start: number; end: number; muted: boolean }

type Progress = (part: number) => void;

const mp4Name = (name: string): string => `${name.replace(/\.[^./\\]+$/, '') || 'video'}.mp4`;

/** What was made here is ready to go: sending does not make it smaller once more. */
const ready = new WeakSet<File>();

async function convert(file: File, part: Part | null, video: (mb: typeof import('mediabunny'), track: InputVideoTrack, input: Input) => Promise<ConversionOptions['video']>, onProgress: Progress): Promise<File> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  let watch = 0;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("This browser can't open that video.");
    const how = await video(mb, track, input);
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const job = await mb.Conversion.init({
      input, output, ...(part ? { trim: { start: part.start, end: part.end } } : {}), ...(how ? { video: how } : {}), ...(part?.muted ? { audio: { discard: true } } : {}), showWarnings: false,
    });
    // A sound or picture track this browser can't write would be left out silently.
    const lost = job.discardedTracks.some((d) => d.reason !== 'discarded_by_user' && (d.track.type === 'video' || d.track.type === 'audio'));
    if (!job.isValid || lost) throw new Error("This browser can't cut that video.");
    let moved = Date.now();
    job.onProgress = (p) => { moved = Date.now(); onProgress(p); };
    watch = window.setInterval(() => { if (Date.now() - moved > STUCK_MS) void job.cancel(); }, 5000);
    await job.execute();
    const data = output.target.buffer;
    if (!data) throw new Error("This browser can't cut that video.");
    const made = new File([data], mp4Name(file.name), { type: 'video/mp4', lastModified: file.lastModified });
    ready.add(made);
    return made;
  } finally {
    window.clearInterval(watch);
    input.dispose();
  }
}

/** Cut without making the picture any smaller. */
const cutOnly = (file: File, part: Part, onProgress: Progress): Promise<File> =>
  convert(file, part, async (mb, track) => {
    // Only pictures and sound that every browser and app can play in an MP4: an old codec carried over as it is stays black in some of them.
    const has = await track.getCodec();
    return has && ['avc', 'hevc', 'vp9', 'av1'].includes(has) ? undefined : { codec: (await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'])) ?? undefined };
  }, onProgress);

class NotWorthIt extends Error {}

const shrink = (file: File, quality: Quality, part: Part | null, onProgress: Progress): Promise<File> =>
  convert(file, part, async (mb, track, input) => {
    if (!videoShrinks(file.size, await input.computeDuration(), quality)) throw new NotWorthIt();
    const [width, height] = videoSize(await track.getDisplayWidth(), await track.getDisplayHeight(), videoShortSide(quality));
    const bitrate = videoBits(quality);
    // H.264 plays everywhere; VP9 only for a browser that can't write it.
    const codec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9'], { width, height, bitrate });
    if (!codec) throw new Error('This browser has no video encoder.');
    const { averagePacketRate: rate } = await track.computePacketStats(120);
    return { codec, width, height, fit: 'fill', bitrate, forceTranscode: true, allowTransformationMetadata: false, ...(rate > 61 ? { frameRate: 60 } : {}) };
  }, onProgress);

/**
 * The video to upload: brought down to the chosen quality, and cut if a part is asked for. A whole video that can't be made smaller goes as it is;
 * one that can't be cut is an error, never the original instead.
 */
export async function prepareVideo(file: File, quality: Quality, part: Part | null, onProgress: Progress): Promise<File> {
  if (!part && (ready.has(file) || !file.type.startsWith('video/'))) return file;
  try {
    const made = await shrink(file, quality, part, onProgress);
    return part || made.size < file.size ? made : file;
  } catch (e) {
    if (!(e instanceof NotWorthIt)) console.warn('The video could not be made smaller:', e);
    return part ? cutOnly(file, part, onProgress) : file;
  }
}

export const secondsText = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t * 10) % 10)}`;
