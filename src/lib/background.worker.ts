/**
 * Blurs or removes the room behind you, away from the page itself. The work is done by public/background/person.wasm, which is the desktop app's
 * own code (tools/background-wasm). A picture that can't be changed never leaves this file.
 */
interface Person { memory: WebAssembly.Memory; picture(w: number, h: number): number; apply(w: number, h: number, colour: number, rate: number): number }

export type ToWorker =
  | { t: 'set'; colour: number; flip: boolean }
  | { t: 'streams'; readable: ReadableStream<VideoFrame>; writable: WritableStream<VideoFrame> }
  | { t: 'picture'; bitmap: ImageBitmap }
  | { t: 'tick'; every: number };
export type FromWorker = { t: 'ready' } | { t: 'failed' } | { t: 'tick' } | { t: 'picture'; bitmap: ImageBitmap };

const post = (m: FromWorker, move: Transferable[] = []): void => (self as unknown as { postMessage(m: FromWorker, t: Transferable[]): void }).postMessage(m, move);

let person: Person | null = null;
let colour = -1;
let flip = false;
const wide = new OffscreenCanvas(16, 16);
const out = new OffscreenCanvas(16, 16);

async function load(): Promise<void> {
  const module = await WebAssembly.compile(await (await fetch('/background/person.wasm')).arrayBuffer());
  // It asks its surroundings for the time and nothing else.
  let memory: WebAssembly.Memory;
  const system: Record<string, WebAssembly.ImportValue> = {};
  for (const i of WebAssembly.Module.imports(module)) system[i.name] = () => 0;
  system.clock_time_get = (_id: number, _precision: bigint, at: number) => { new DataView(memory.buffer).setBigUint64(at, BigInt(Math.round(performance.now() * 1e6)), true); return 0; };
  const made = (await WebAssembly.instantiate(module, { wasi_snapshot_preview1: system })).exports as unknown as Person;
  memory = made.memory;
  person = made;
}

/** Draws the changed picture onto [out]. An upright picture gets black sides first, because the network looks at pictures that lie on their side. */
function change(source: CanvasImageSource, w: number, h: number): void {
  if (!person) throw new Error('not ready');
  const fw = h > w ? Math.round((h * 16) / 9) : w;
  const pad = Math.floor((fw - w) / 2);
  if (wide.width !== fw || wide.height !== h) { wide.width = fw; wide.height = h; }
  if (out.width !== w || out.height !== h) { out.width = w; out.height = h; }
  const g = wide.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? fw : 0, 0);
  g.drawImage(source, pad, 0, w, h);
  const picture = g.getImageData(0, 0, fw, h);
  const at = person.picture(fw, h);
  new Uint8ClampedArray(person.memory.buffer, at, picture.data.length).set(picture.data);
  if (!person.apply(fw, h, colour, 30)) throw new Error('the person was not found');
  picture.data.set(new Uint8ClampedArray(person.memory.buffer, at, picture.data.length));
  out.getContext('2d')!.putImageData(picture, -pad, 0);
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.t === 'set') {
    colour = m.colour;
    flip = m.flip;
    if (!person) load().then(() => post({ t: 'ready' })).catch(() => post({ t: 'failed' }));
  } else if (m.t === 'streams') {
    void m.readable.pipeThrough(new TransformStream<VideoFrame, VideoFrame>({
      transform(frame, to) {
        try {
          change(frame, frame.displayWidth, frame.displayHeight);
          to.enqueue(new VideoFrame(out, { timestamp: frame.timestamp }));
        } catch (err) {
          post({ t: 'failed' });
          throw err;
        } finally {
          frame.close();
        }
      },
    })).pipeTo(m.writable).catch(() => undefined);
  } else if (m.t === 'tick') {
    // The page's own timers slow down in a tab that is not looked at; these don't.
    setInterval(() => post({ t: 'tick' }), m.every);
  } else {
    try {
      change(m.bitmap, m.bitmap.width, m.bitmap.height);
      const bitmap = out.transferToImageBitmap();
      post({ t: 'picture', bitmap }, [bitmap]);
    } catch {
      post({ t: 'failed' });
    } finally {
      m.bitmap.close();
    }
  }
};
