/**
 * What gives way when a shared screen ("Everyday") doesn't fit the line. A moving picture gets smaller and keeps its pace. A still
 * page goes out whole: left to itself the browser keeps a page of text small and unreadable long after it stopped moving.
 * The desktop goes by the same idea (sharefit.rs). The numbers are the same too.
 */
const MOVES_FOR = 800;
const STILL_FOR = 600;
/** A pointer or typing changes less of the picture than this... */
const PART = 0.02;
/** ...but what moves already goes on moving with this much: a quiet scene in a video. */
const PART_ON = 0.004;
const LOOK_EVERY = 150;
const W = 240;
const H = 135;

export class Motion {
  /** Until it is known to be still: a video that starts at full size chokes a slow line for a while. */
  moving = true;
  private begun: number | null = null;
  private last = -Infinity;

  note(at: number, changed: boolean): void {
    if (changed) {
      this.last = at;
      this.begun ??= at;
      if (at - this.begun >= MOVES_FOR) this.moving = true;
    } else if (at - this.last >= STILL_FOR) {
      this.begun = null;
      this.moving = false;
    }
  }
}

/** Whether enough of the picture is different. Both are R, G, B, A. */
export function changed(before: Uint8ClampedArray, now: Uint8ClampedArray, moving: boolean): boolean {
  let n = 0;
  for (let i = 1; i < now.length; i += 4) if (Math.abs(now[i] - before[i]) > 12) n++;
  return n * 4 > now.length * (moving ? PART_ON : PART);
}

interface Processor { readable: ReadableStream<VideoFrame> }
type ProcessorOf = new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => Processor;

export interface Watch { moving(): boolean; stop(): void }

/** Looks at the screen's own pictures, also while this tab is in the background. Null where the browser can't (Firefox). */
export function watchScreen(screen: MediaStreamTrack): Watch | null {
  const Processor = (globalThis as { MediaStreamTrackProcessor?: ProcessorOf }).MediaStreamTrackProcessor;
  const canvas = Processor && typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }) : null;
  if (!Processor || !canvas) return null;
  // single points of the screen: averaged, scrolling text would hardly differ
  canvas.imageSmoothingEnabled = false;
  const track = screen.clone();
  const reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
  const motion = new Motion();
  let before: Uint8ClampedArray | null = null;
  let looked = -Infinity;
  void (async () => {
    for (;;) {
      const { done, value: frame } = await reader.read();
      if (done) return;
      const at = performance.now();
      try {
        if (at - looked < LOOK_EVERY) continue;
        looked = at;
        canvas.drawImage(frame, 0, 0, W, H);
      } finally {
        frame.close();
      }
      const now = canvas.getImageData(0, 0, W, H).data;
      if (before) motion.note(at, changed(before, now, motion.moving));
      before = now;
    }
  })().catch(() => undefined);
  return {
    // a still screen may give no pictures at all
    moving: () => motion.moving && performance.now() - looked < 1000,
    stop: () => { void reader.cancel().catch(() => undefined); track.stop(); },
  };
}

/** Sets it on the sender. */
export async function giveWay(sender: RTCRtpSender, what: RTCDegradationPreference): Promise<void> {
  const p = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: RTCDegradationPreference };
  if (p.degradationPreference === what) return;
  await sender.setParameters({ ...p, degradationPreference: what } as RTCRtpSendParameters);
}

/**
 * Whether the small size for people on a slow line may go out as well. It takes its part of my line, and with two sizes the browser
 * no longer makes the whole one smaller where that doesn't fit. So on a slow line there is one, and it adapts.
 */
const TWO_ABOVE = 3_500_000;
const TWO_UNTIL = 2_500_000;
export function twoFit(line: number, two: boolean): boolean {
  return line > (two ? TWO_UNTIL : TWO_ABOVE);
}

/** Turns the small size off or lets it go out again. The whole one is off while everybody watching gets the small one, which then stays. */
export async function fitSmall(sender: RTCRtpSender, two: boolean): Promise<void> {
  const p = sender.getParameters();
  const small = p.encodings?.find((e) => e.rid === 'q');
  const whole = p.encodings?.find((e) => e.rid === 'h');
  if (!small || !whole || small.active === (two || !whole.active)) return;
  small.active = !small.active;
  await sender.setParameters(p);
}
