import type { Track, TrackProcessor } from 'livekit-client';
import type { FromWorker, ToWorker } from './background.worker';
import { phoneFlipsFrontCamera } from './frontCameraFlip';
import { isBackCamera } from './mirror';
import { usePrefs } from './prefs';

/** What stands behind you in a call. The same choices and colours as in the other apps. */
export type Background = 'off' | 'blur' | 'remove';
export const BACKGROUNDS: Array<{ id: Background; label: string }> = [{ id: 'off', label: 'Off' }, { id: 'blur', label: 'Blur' }, { id: 'remove', label: 'Remove' }];
export const BACKGROUND_COLOURS = ['#2f6f94', '#3d5a4a', '#6a4f73', '#8a5a3c', '#39434d', '#e6eaed'];
export const BACKGROUND_NAME = 'hearth-background';

/** The number the worker takes: -1 blurs, anything else is the colour that stands there. */
export function backgroundColour(what: Background, colour: string): number {
  return what === 'blur' ? -1 : parseInt((BACKGROUND_COLOURS.includes(colour) ? colour : BACKGROUND_COLOURS[0]!).slice(1), 16);
}

interface Insertable { MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> }; MediaStreamTrackGenerator?: new (o: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> } }

export const canChangeBackground = (): boolean => typeof WebAssembly === 'object' && typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined';

/**
 * The camera with the room behind you blurred or replaced. [onFail] is told when a picture could not be made: from then on nothing is sent any
 * more, because the only picture left would show the room.
 */
export class RoomFilter implements TrackProcessor<Track.Kind.Video> {
  name = BACKGROUND_NAME;
  processedTrack?: MediaStreamTrack;
  private worker: Worker | null = null;
  private stops: Array<() => void> = [];
  private failed = false;

  constructor(private readonly onFail: () => void) {}

  async init(opts: { track: MediaStreamTrack }): Promise<void> {
    this.failed = false;
    const worker = new Worker(new URL('./background.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    const send = (m: ToWorker, move: Transferable[] = []): void => worker.postMessage(m, move);
    const track = opts.track;
    const flip = phoneFlipsFrontCamera() && !isBackCamera(track.getSettings().facingMode, track.label);
    const tell = (): void => { const p = usePrefs.getState(); send({ t: 'set', colour: backgroundColour(p.background, p.backgroundColour), flip }); };
    let draw: ((b: ImageBitmap) => void) | null = null;
    let tick: (() => void) | null = null;
    await new Promise<void>((ok, no) => {
      const late = window.setTimeout(() => no(new Error('The background took too long.')), 20_000);
      worker.onerror = () => { no(new Error('The background could not be made.')); this.fail(); };
      worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.t === 'ready') { window.clearTimeout(late); ok(); }
        else if (m.t === 'failed') { window.clearTimeout(late); no(new Error('The background could not be made.')); this.fail(); }
        else if (m.t === 'tick') tick?.();
        else draw?.(m.bitmap);
      };
      tell();
    }).catch((e: unknown) => { void this.destroy(); throw e; });
    // Another kind of background while it runs.
    this.stops.push(usePrefs.subscribe((p, was) => { if (p.background !== 'off' && (p.background !== was.background || p.backgroundColour !== was.backgroundColour)) tell(); }));

    const { MediaStreamTrackProcessor: Reader, MediaStreamTrackGenerator: Writer } = window as unknown as Insertable;
    if (Reader && Writer) {
      const source = track.clone();
      const made = new Writer({ kind: 'video' });
      const readable = new Reader({ track: source }).readable;
      send({ t: 'streams', readable, writable: made.writable }, [readable, made.writable]);
      this.stops.push(() => source.stop());
      this.processedTrack = made;
      return;
    }
    // Firefox and Safari: through a video and a canvas.
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    await video.play().catch(() => undefined);
    const canvas = document.createElement('canvas');
    const { width = 640, height = 480 } = track.getSettings();
    canvas.width = width; canvas.height = height;
    const g = canvas.getContext('2d')!;
    g.fillRect(0, 0, width, height);
    let busy = false;
    draw = (b) => { busy = false; if (canvas.width !== b.width || canvas.height !== b.height) { canvas.width = b.width; canvas.height = b.height; } g.drawImage(b, 0, 0); b.close(); };
    tick = () => {
      if (busy || !video.videoWidth) return;
      busy = true;
      createImageBitmap(video).then((bitmap) => send({ t: 'picture', bitmap }, [bitmap])).catch(() => { busy = false; });
    };
    send({ t: 'tick', every: 33 });
    this.stops.push(() => { video.srcObject = null; });
    this.processedTrack = canvas.captureStream(30).getVideoTracks()[0];
  }

  private fail(): void {
    if (this.failed || !this.worker) return;
    this.failed = true;
    this.processedTrack?.stop();
    this.onFail();
  }

  async restart(opts: { track: MediaStreamTrack }): Promise<void> {
    await this.destroy();
    await this.init(opts);
  }

  async destroy(): Promise<void> {
    for (const f of this.stops.splice(0)) f();
    this.worker?.terminate();
    this.worker = null;
    this.processedTrack?.stop();
    this.processedTrack = undefined;
  }
}
