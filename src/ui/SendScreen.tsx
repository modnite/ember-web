import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  apply, arrow, cellsOf, corners, cropTo, dragCrop, flipped, frameH, frameW, FULL, INK, inkWidth, inverse, lengthen, paint, plainEdit, renderPhoto, ring, times, toFrame, turnLeft, untouched, wordPlace, wordsBox, wordSize,
  type Affine, type Grip, type HideKind, type Mark, type PhotoEdit, type Pt,
} from '../lib/photoEdit';
import { usePrefs } from '../lib/prefs';
import { hasAlpha, type Quality } from '../lib/photo';
import { useStore } from '../lib/store';
import { prepareVideo, secondsText } from '../lib/videoSend';
import { Icon, type IconName } from './kit';

/** A picture or video that can be looked at before it is sent. */
export const isViewable = (f: File): boolean => /^(image|video)\//.test(f.type);

interface Photo { img: ImageBitmap; long: number; alpha: boolean; cells: HTMLCanvasElement }
interface Item {
  id: number;
  file: File;
  url: string;
  video: boolean;
  /** Not there yet, or a picture this browser can't open (it still goes out as it is). */
  photo?: Photo | null;
  states: PhotoEdit[];
  at: number;
  cut: { start: number; end: number } | null;
  length: number;
  muted: boolean;
}
type Tool = 'crop' | 'draw' | 'words' | 'hide';
type Shape = 'pen' | 'marker' | 'arrow' | 'box' | 'ring';

let ids = 0;
const make = (file: File): Item => ({ id: ++ids, file, url: URL.createObjectURL(file), video: file.type.startsWith('video/'), states: [], at: 0, cut: null, length: 0, muted: false });
/** Moving pictures lose their movement in the editor, so they are only shown. */
const editable = (f: File): boolean => /^image\/(jpeg|png|webp|heic|heif|avif|bmp)$/.test(f.type);
const RATIOS: [string, number | null][] = [['Free', null], ['Square', 1], ['4:3', 4 / 3], ['16:9', 16 / 9]];
const SHAPES: [Shape, string, string][] = [
  ['pen', 'Pen', 'M4 20l1-4L16 5l3 3L8 19z'], ['marker', 'Marker', 'M3 21h18M6 17l1-4 9-9 3 3-9 9z'], ['arrow', 'Arrow', 'M5 19L19 5M9 5h10v10'], ['box', 'Box', 'M4 6h16v12H4z'], ['ring', 'Ring', 'M12 4a8 8 0 100 16 8 8 0 000-16z'],
];
const Line = ({ d }: { d: string }): ReactNode => <svg className="line" viewBox="0 0 24 24"><path d={d} /></svg>;

/** Pictures and videos before they go: crop, draw, write, hide parts, cut a video, add words, and send. */
export function SendScreen({ first, caption, onSend, onClose }: { first: File[]; caption: string; onSend: (files: File[], caption: string, quality: Quality) => void; onClose: (caption: string) => void }) {
  const [items, setItems] = useState<Item[]>(() => first.map(make));
  const [on, setOn] = useState(items[0]!.id);
  const [tool, setTool] = useState<Tool | null>(null);
  const [words, setWords] = useState(caption);
  const [hd, setHd] = useState(usePrefs.getState().sendHd);
  const [busy, setBusy] = useState<number | null>(null);
  const showToast = useStore((s) => s.showToast);
  const add = useRef<HTMLInputElement>(null);
  const item = items.find((i) => i.id === on) ?? items[0]!;
  const change = useCallback((id: number, p: Partial<Item> | ((i: Item) => Partial<Item>)): void => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...(typeof p === 'function' ? p(i) : p) } : i))), []);
  const all = useRef(items);
  all.current = items;
  // Let go of the pictures a moment after closing: in development React closes and reopens every screen once.
  const letGo = useRef(0);
  useEffect(() => {
    window.clearTimeout(letGo.current);
    return () => { letGo.current = window.setTimeout(() => { for (const i of all.current) { URL.revokeObjectURL(i.url); i.photo?.img.close(); } }, 100); };
  }, []);
  useEffect(() => {
    for (const i of items) {
      if (i.video || i.photo !== undefined || !editable(i.file)) continue;
      change(i.id, { photo: null });
      void createImageBitmap(i.file).then((img) => {
        const e = plainEdit(img.width, img.height);
        change(i.id, { photo: { img, long: Math.max(img.width, img.height), alpha: i.file.type !== 'image/jpeg' && hasAlpha(img), cells: cellsOf(img, e) }, states: [e] });
      }).catch(() => undefined);
    }
  }, [items, change]);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !tool && busy === null) { e.stopPropagation(); onClose(words); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tool, busy, words, onClose]);

  function drop(id: number): void {
    const left = items.filter((i) => i.id !== id);
    if (!left.length) { onClose(words); return; }
    if (on === id) setOn(left[Math.max(0, items.findIndex((i) => i.id === id) - 1)]!.id);
    setItems(left);
  }
  function addMore(list: FileList | null): void {
    const more = Array.from(list ?? []).filter(isViewable).slice(0, 10 - items.length).map(make);
    if (more.length) { setItems((l) => [...l, ...more]); setOn(more[0]!.id); }
  }
  async function send(): Promise<void> {
    setBusy(0);
    try {
      const out: File[] = [];
      for (const i of items) {
        const e = i.states[i.at];
        if (i.video && (i.muted || (i.cut && (i.cut.start > 0.05 || i.cut.end < i.length - 0.05)))) out.push(await prepareVideo(i.file, hd ? 'hd' : 'standard', { start: i.cut?.start ?? 0, end: i.cut?.end ?? i.length, muted: i.muted }, (p) => setBusy(p)));
        else if (i.photo && e && !untouched(e)) out.push(await renderPhoto(i.photo.img, i.photo.long, e, i.file.name, i.photo.alpha, hd ? 'hd' : 'standard'));
        else out.push(i.file);
      }
      onSend(out, words.trim(), hd ? 'hd' : 'standard');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not get that ready.');
      setBusy(null);
    }
  }

  const edit = item.photo ? item.states[item.at] : undefined;
  const shrinks = items.some((i) => i.video || editable(i.file));
  const button = (icon: IconName | string, label: string, act: () => void, p: { on?: boolean; off?: boolean; go?: boolean } = {}): ReactNode => (
    <button type="button" className={`s-btn${p.on ? ' on' : ''}${p.go ? ' go' : ''}`} aria-label={label} title={label} disabled={p.off} onClick={act}>{icon.startsWith('M') ? <Line d={icon} /> : <Icon name={icon as IconName} />}</button>
  );

  return createPortal(
    <div className="send-screen" role="dialog" aria-modal="true" aria-label="Send" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (!tool) addMore(e.dataTransfer.files); }}>
      {tool && edit && item.photo ? (
        <Editor key={`${item.id}${tool}`} tool={tool} photo={item.photo} states={item.states} at={item.at} button={button} onDone={(states, at) => { change(item.id, { states, at }); setTool(null); }} onCancel={() => setTool(null)} />
      ) : (
        <>
          <div className="s-top">
            {button('close', 'Close', () => onClose(words), { off: busy !== null })}
            <span className="grow" />
            {edit ? <>
              {button('M6 2v16h16M2 6h16v16', 'Crop', () => setTool('crop'))}
              {button('M4 20l1-4L16 5l3 3L8 19z', 'Draw', () => setTool('draw'))}
              {button('M5 7V5h14v2M12 5v14M9 19h6', 'Text', () => setTool('words'))}
              {button('M4 4h5v5H4zM15 4h5v5h-5zM9.5 9.5h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z', 'Hide', () => setTool('hide'))}
            </> : null}
            {item.video ? button(item.muted ? 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6' : 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7M19 6a9 9 0 010 12', item.muted ? 'Sound off' : 'Sound on', () => change(item.id, { muted: !item.muted }), { on: item.muted }) : null}
          </div>
          {item.video ? <VideoStage key={item.id} item={item} onChange={(p) => change(item.id, p)} /> : edit && item.photo ? <Canvas photo={item.photo} edit={edit} /> : <div className="s-stage"><img src={item.url} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /></div>}
          <div className="s-strip">
            {items.map((i) => (
              <div key={i.id} className={`s-thumb${i.id === item.id ? ' on' : ''}`}>
                <button type="button" aria-label={i.file.name} aria-pressed={i.id === item.id} onClick={() => setOn(i.id)}>{i.video ? <video src={`${i.url}#t=0.1`} muted playsInline preload="metadata" /> : i.photo && i.at > 0 ? <Canvas photo={i.photo} edit={i.states[i.at]!} small /> : <img src={i.url} alt="" />}</button>
                {i.id === item.id && items.length > 1 ? <button type="button" className="x" aria-label="Remove" onClick={() => drop(i.id)}><Icon name="close" /></button> : null}
              </div>
            ))}
            {items.length < 10 ? <button type="button" className="s-add" aria-label="Add more" title="Add more" onClick={() => add.current?.click()}><Icon name="add" /></button> : null}
            <input ref={add} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { addMore(e.target.files); e.target.value = ''; }} />
          </div>
          <form className="s-send" onSubmit={(e) => { e.preventDefault(); if (busy === null) void send(); }}>
            <span className="s-words"><input value={words} onChange={(e) => setWords(e.target.value)} placeholder="Message" aria-label="Message" />{shrinks ? <button type="button" className="s-hd" aria-pressed={hd} aria-label="Send in HD" onClick={() => setHd(!hd)}>HD</button> : null}</span>
            <button type="submit" className="s-go" aria-label="Send" disabled={busy !== null}>{busy === null ? <Icon name="send" /> : <span className="s-busy">{busy > 0 ? `${Math.round(busy * 100)}%` : '…'}</span>}</button>
          </form>
        </>
      )}
    </div>,
    document.body,
  );
}

/** The size of an element, followed as it changes. */
function useSize(): [React.RefObject<HTMLDivElement>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Where the frame (or just its crop) lands on a stage of this size: a scale and an offset. */
function fitView(e: PhotoEdit, size: { w: number; h: number }, whole: boolean, pad: number): { view: Affine; w: number; h: number; x: number; y: number } {
  const c = whole ? FULL : e.crop;
  const fw = frameW(e) * (c.r - c.l);
  const fh = frameH(e) * (c.b - c.t);
  const k = Math.max(0.001, Math.min((size.w - pad * 2) / fw, (size.h - pad * 2) / fh));
  const w = fw * k;
  const h = fh * k;
  const x = (size.w - w) / 2;
  const y = (size.h - h) / 2;
  return { view: [k, 0, 0, k, x - c.l * frameW(e) * k, y - c.t * frameH(e) * k], w, h, x, y };
}

function draw(canvas: HTMLCanvasElement | null, photo: Photo, edit: PhotoEdit, size: { w: number; h: number }, whole: boolean, pad: number): void {
  if (!canvas || !size.w) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(size.w * dpr);
  canvas.height = Math.round(size.h * dpr);
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  const f = fitView(edit, size, whole, pad);
  g.beginPath();
  g.rect(f.x, f.y, f.w, f.h);
  g.clip();
  paint(g, photo.img, photo.cells, edit, f.view);
}

function Canvas({ photo, edit, small }: { photo: Photo; edit: PhotoEdit; small?: boolean }) {
  const [box, size] = useSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => draw(canvas.current, photo, edit, size, false, small ? 0 : 8), [photo, edit, size, small]);
  return <div ref={box} className={small ? 's-mini' : 's-stage'}><canvas ref={canvas} /></div>;
}

function Editor({ tool, photo, states: before, at: beforeAt, button, onDone, onCancel }: {
  tool: Tool; photo: Photo; states: PhotoEdit[]; at: number;
  button: (icon: IconName | string, label: string, act: () => void, p?: { on?: boolean; off?: boolean; go?: boolean }) => ReactNode;
  onDone: (states: PhotoEdit[], at: number) => void; onCancel: () => void;
}) {
  const [hist, setHist] = useState({ states: before, at: beforeAt });
  // What the pointer is doing right now; it becomes a step once the pointer lets go.
  const [live, setLive] = useState<PhotoEdit | null>(null);
  const edit = live ?? hist.states[hist.at]!;
  const [shape, setShape] = useState<Shape>('pen');
  const [color, setColor] = useState(tool === 'words' ? INK[0]! : INK[2]!);
  const [place, setPlace] = useState(tool === 'words' ? 35 : 25);
  const [how, setHow] = useState<HideKind>('pixels');
  const [boxed, setBoxed] = useState(false);
  const [ratio, setRatio] = useState<number | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [box, size] = useSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const crop = tool === 'crop';
  const pad = crop ? 22 : 10;
  const fit = useMemo(() => fitView(edit, size, crop, pad), [edit, size, crop, pad]);
  useLayoutEffect(() => draw(canvas.current, photo, edit, size, crop, pad), [photo, edit, size, crop, pad]);

  const push = (e: PhotoEdit): void => { setLive(null); setHist((h) => (JSON.stringify(h.states[h.at]) === JSON.stringify(e) ? h : { states: [...h.states.slice(0, h.at + 1), e], at: h.at + 1 })); };
  const step = (by: number): void => { setLive(null); setPick(null); setHist((h) => ({ ...h, at: Math.min(h.states.length - 1, Math.max(0, h.at + by)) })); };
  const finish = (): void => {
    const e = { ...edit, marks: edit.marks.filter((m) => m.kind !== 'words' || m.text.trim()) };
    const cur = hist.states[hist.at]!;
    if (JSON.stringify(cur) === JSON.stringify(e)) onDone(hist.states, hist.at);
    else onDone([...hist.states.slice(0, hist.at + 1), e], hist.at + 1);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
      if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); step(e.shiftKey ? 1 : -1); } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && pick !== null) { push({ ...edit, marks: edit.marks.filter((_, i) => i !== pick) }); setPick(null); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // Marks are kept in the picture's own space; thickness is picked for what is on screen, so a crop makes them finer.
  const all = times(fit.view, toFrame(edit));
  const span = Math.max(frameW(edit) * (edit.crop.r - edit.crop.l), frameH(edit) * (edit.crop.b - edit.crop.t)) / lengthen(toFrame(edit));
  const here = (e: { clientX: number; clientY: number }): Pt => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const follow = (e: React.PointerEvent, onMove: (p: Pt) => PhotoEdit | null): void => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let now: PhotoEdit | null = null;
    const mv = (ev: PointerEvent): void => { for (const x of ev.getCoalescedEvents?.() ?? [ev]) { now = onMove(here(x)) ?? now; } if (now) setLive(now); };
    const end = (): void => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); if (now) push(now); };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const rectOf = (m: Extract<Mark, { kind: 'words' }>): { x: number; y: number; w: number; h: number } => {
    const g = canvas.current?.getContext('2d');
    const b = g ? wordsBox(g, m) : { w: 0, h: 0 };
    const c = apply(all, m.at);
    const z = lengthen(all);
    return { x: c.x - (b.w * z) / 2, y: c.y - (b.h * z) / 2, w: b.w * z, h: b.h * z };
  };

  function down(e: React.PointerEvent): void {
    if (e.button !== 0) return;
    const from = here(e);
    const back = inverse(all);
    const base = edit;
    if (tool === 'draw') {
      const width = inkWidth(place) * span * (shape === 'marker' ? 3 : 1);
      const stroke: Pt[] = [apply(back, from)];
      follow(e, (p) => {
        let lines: Pt[][];
        if (shape === 'pen' || shape === 'marker') { stroke.push(apply(back, p)); lines = [[...stroke]]; } else if (shape === 'arrow') lines = arrow(stroke[0]!, apply(back, p), width);
        else lines = [(shape === 'box' ? corners(from, p) : ring(from, p)).map((q) => apply(back, q))];
        return { ...base, marks: [...base.marks, { kind: 'ink', lines, closed: shape === 'box' || shape === 'ring', width, color, marker: shape === 'marker' }] };
      });
    } else if (tool === 'hide') {
      follow(e, (p) => (Math.hypot(p.x - from.x, p.y - from.y) < 4 ? null : { ...base, marks: [...base.marks, { kind: 'hide', how, corners: corners(from, p).map((q) => apply(back, q)) }] }));
    } else if (tool === 'words') {
      const hit = base.marks.reduce((top, m, i) => { if (m.kind !== 'words') return top; const r = rectOf(m); return from.x > r.x && from.x < r.x + r.w && from.y > r.y && from.y < r.y + r.h ? i : top; }, -1);
      const m = base.marks[hit];
      if (m?.kind !== 'words') {
        // A tap on an empty place starts new words there.
        const marks = base.marks.filter((k) => k.kind !== 'words' || k.text.trim());
        setPick(marks.length);
        setLive({ ...base, marks: [...marks, { kind: 'words', at: apply(back, from), text: '', size: wordSize(place) * span, color, boxed }] });
        window.setTimeout(() => field.current?.focus(), 0);
        return;
      }
      setPick(hit);
      setColor(m.color); setBoxed(m.boxed); setPlace(wordPlace(m.size / span));
      const off = apply(all, m.at);
      follow(e, (p) => ({ ...base, marks: base.marks.map((k, i) => (i === hit ? { ...m, at: apply(back, { x: off.x + p.x - from.x, y: off.y + p.y - from.y }) } : k)) }));
    }
  }
  const chosen = pick !== null && edit.marks[pick]?.kind === 'words' ? (edit.marks[pick] as Extract<Mark, { kind: 'words' }>) : null;
  const restyle = (p: Partial<Extract<Mark, { kind: 'words' }>>, keep: boolean): void => {
    if (!chosen) return;
    const e = { ...edit, marks: edit.marks.map((k, i) => (i === pick ? { ...chosen, ...p } : k)) };
    if (keep) push(e); else setLive(e);
  };
  const type = (text: string): void => {
    if (chosen) { restyle({ text }, false); return; }
    const mid = { x: fit.x + fit.w / 2, y: fit.y + fit.h / 2 };
    setPick(edit.marks.length);
    setLive({ ...edit, marks: [...edit.marks, { kind: 'words', at: apply(inverse(all), mid), text, size: wordSize(place) * span, color, boxed }] });
  };
  const r = chosen ? rectOf(chosen) : null;
  const frameRatio = (n: number | null): number | null => (n === null ? null : (frameW(edit) >= frameH(edit) ? n : 1 / n) * (frameH(edit) / frameW(edit)));
  const c = edit.crop;
  const cr = { left: fit.x + c.l * fit.w, top: fit.y + c.t * fit.h, width: (c.r - c.l) * fit.w, height: (c.b - c.t) * fit.h };
  const cropDown = (grip: Grip) => (e: React.PointerEvent): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const from = here(e);
    const base = edit;
    follow(e, (p) => ({ ...base, crop: dragCrop(base.crop, grip, (p.x - from.x) / fit.w, (p.y - from.y) / fit.h, frameRatio(ratio)) }));
  };

  return (
    <>
      <div className="s-top">
        {button('close', 'Cancel', onCancel)}
        <span className="grow" />
        {button('M9 7L4 12l5 5M4 12h11a5 5 0 015 5', 'Undo', () => step(-1), { off: hist.at === 0 && !live })}
        {button('M15 7l5 5-5 5M20 12H9a5 5 0 00-5 5', 'Redo', () => step(1), { off: hist.at >= hist.states.length - 1 })}
        <span className="grow" />
        {button('check', 'Done', finish, { go: true })}
      </div>
      <div ref={box} className={`s-stage edit ${tool}`} onPointerDown={crop ? undefined : down}>
        <canvas ref={canvas} />
        {crop && size.w ? (
          <div className="s-crop" style={cr} onPointerDown={cropDown({ x: 0, y: 0 })}>
            <i className="g v" /><i className="g h" />
            {([[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]] as [Grip['x'], Grip['y']][]).map(([x, y]) => <b key={`${x}${y}`} className={x && y ? 'corner' : 'side'} data-x={x} data-y={y} onPointerDown={cropDown({ x, y })} />)}
          </div>
        ) : null}
        {r && chosen?.text ? (
          <div className="s-picked" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
            <b onPointerDown={(e) => {
              e.stopPropagation();
              const mid = apply(all, chosen.at);
              const start = Math.hypot(here(e).x - mid.x, here(e).y - mid.y);
              const base = edit;
              follow(e, (p) => { const s = Math.min(wordSize(100), Math.max(wordSize(0), (chosen.size / span) * (Math.hypot(p.x - mid.x, p.y - mid.y) / start))); setPlace(wordPlace(s)); return { ...base, marks: base.marks.map((k, i) => (i === pick ? { ...chosen, size: s * span } : k)) }; });
            }} />
          </div>
        ) : null}
      </div>
      <div className="s-tools">
        {tool === 'crop' ? <>
          <label className="s-angle"><span>{Math.round(edit.angle)}°</span><input type="range" min={-45} max={45} step={1} value={edit.angle} aria-label="Straighten" onChange={(e) => setLive({ ...edit, angle: Number(e.target.value) })} onPointerUp={() => push(edit)} onKeyUp={() => push(edit)} onDoubleClick={() => push({ ...edit, angle: 0 })} /></label>
          <div className="s-line">
            {button('M7 4L3 8l4 4M3 8h10a7 7 0 11-7 7', 'Turn left', () => push(turnLeft(edit)))}
            <span className="s-seg">{RATIOS.map(([label, n]) => <button key={label} type="button" aria-pressed={ratio === n} onClick={() => { setRatio(n); push(cropTo(edit, n)); }}>{label}</button>)}</span>
            {button('M12 3v18M8 7l-5 10h5zM16 7l5 10h-5z', 'Flip', () => push(flipped(edit)))}
          </div>
        </> : null}
        {tool === 'words' ? <input ref={field} type="text" className="s-type" value={chosen?.text ?? ''} placeholder="Text" aria-label="Text" autoFocus onChange={(e) => type(e.target.value)} onBlur={() => { if (live) push(live); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); setPick(null); } }} /> : null}
        {tool === 'hide' ? <span className="s-seg">{(['pixels', 'blur', 'black'] as const).map((k) => <button key={k} type="button" aria-pressed={how === k} onClick={() => setHow(k)}>{k[0]!.toUpperCase() + k.slice(1)}</button>)}</span> : null}
        {tool === 'draw' || tool === 'words' ? (
          <div className="s-line">
            {tool === 'draw' ? <span className="s-seg shapes">{SHAPES.map(([id, label, d]) => <button key={id} type="button" aria-label={label} title={label} aria-pressed={shape === id} onClick={() => setShape(id)}><Line d={d} /></button>)}</span> : null}
            <span className="s-inks">{INK.map((k) => <button key={k} type="button" aria-label={`Colour ${k}`} aria-pressed={color === k} style={{ background: k }} onClick={() => { setColor(k); restyle({ color: k }, true); }} />)}</span>
            {tool === 'words' ? <span className="s-seg">{[false, true].map((b) => <button key={String(b)} type="button" aria-pressed={boxed === b} onClick={() => { setBoxed(b); restyle({ boxed: b }, true); }}>{b ? 'Boxed' : 'Plain'}</button>)}</span> : null}
            <input type="range" className="s-size" min={0} max={100} value={place} aria-label="Size" onChange={(e) => { const v = Number(e.target.value); setPlace(v); restyle({ size: wordSize(v) * span }, false); }} onPointerUp={() => { if (live) push(live); }} />
          </div>
        ) : null}
      </div>
    </>
  );
}

/** A video with a strip of its pictures under it; the two handles choose what is sent. */
function VideoStage({ item, onChange }: { item: Item; onChange: (p: Partial<Item>) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLCanvasElement>(null);
  const [now, setNow] = useState(0);
  const cut = item.cut ?? { start: 0, end: item.length };
  const length = item.length || 1;
  useEffect(() => {
    if (!item.length) return;
    // The strip's pictures come from a second copy of the video, so the one being watched is left alone.
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = item.url;
    let dead = false;
    void (async () => {
      const c = film.current!;
      const n = 10;
      c.width = 80 * n;
      c.height = 60;
      const g = c.getContext('2d')!;
      for (let i = 0; i < n && !dead; i++) {
        await new Promise<void>((ok) => { const t = window.setTimeout(ok, 2500); v.onseeked = () => { window.clearTimeout(t); ok(); }; v.currentTime = ((i + 0.5) * item.length) / n; });
        if (!v.videoWidth) break;
        const k = Math.max(80 / v.videoWidth, 60 / v.videoHeight);
        g.save(); g.beginPath(); g.rect(i * 80, 0, 80, 60); g.clip();
        g.drawImage(v, i * 80 + (80 - v.videoWidth * k) / 2, (60 - v.videoHeight * k) / 2, v.videoWidth * k, v.videoHeight * k);
        g.restore();
      }
    })();
    return () => { dead = true; v.removeAttribute('src'); v.load(); };
  }, [item.url, item.length]);
  const hold = (side: 'start' | 'end' | 'now') => (e: React.PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const r = strip.current!.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    video.current?.pause();
    const at = (ev: { clientX: number }): void => {
      let t = Math.min(length, Math.max(0, ((ev.clientX - r.left) / r.width) * length));
      if (side === 'start') { t = Math.min(t, cut.end - 0.5); onChange({ cut: { start: Math.max(0, t), end: cut.end } }); } else if (side === 'end') { t = Math.max(t, cut.start + 0.5); onChange({ cut: { start: cut.start, end: Math.min(length, t) } }); } else t = Math.min(cut.end, Math.max(cut.start, t));
      if (video.current) video.current.currentTime = Math.max(0, t);
    };
    if (side === 'now') at(e);
    const end = (): void => { el.removeEventListener('pointermove', at); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
    el.addEventListener('pointermove', at);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const play = (): void => {
    const v = video.current;
    if (!v) return;
    if (!v.paused) { v.pause(); return; }
    if (v.currentTime >= cut.end - 0.05 || v.currentTime < cut.start) v.currentTime = cut.start;
    void v.play().catch(() => undefined);
  };
  return (
    <>
      <div className="s-stage">
        <video ref={video} src={item.url} playsInline muted={item.muted} onClick={play}
          onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0 && !item.length) onChange({ length: d }); }}
          onTimeUpdate={(e) => { const v = e.currentTarget; setNow(v.currentTime); if (!v.paused && v.currentTime >= cut.end) v.pause(); }} />
      </div>
      {item.length ? (
        <div className="s-film">
          <div ref={strip} className="s-reel" onPointerDown={hold('now')}>
            <canvas ref={film} />
            <i style={{ left: 0, width: `${(cut.start / length) * 100}%` }} /><i style={{ right: 0, width: `${(1 - cut.end / length) * 100}%` }} />
            <span className="s-cut" style={{ left: `${(cut.start / length) * 100}%`, right: `${(1 - cut.end / length) * 100}%` }}><b aria-label="Start" onPointerDown={hold('start')} /><b aria-label="End" onPointerDown={hold('end')} /></span>
            <u style={{ left: `${(Math.min(now, length) / length) * 100}%` }} />
          </div>
          <small>{secondsText(cut.end - cut.start)} <span>of {secondsText(length)}</span></small>
        </div>
      ) : null}
    </>
  );
}
