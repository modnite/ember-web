import { useCallback, useEffect, useRef, useState, type PointerEvent as Pointer } from 'react';
import { useStore } from '../lib/store';
import type { Attachment, RoomMediaItem } from '../lib/types';
import { Icon } from './kit';
import { kind, showFirstPicture, useAttachment } from './media';

/** Files that the viewer shows as pages or text. The same rule as in the other apps. */
export function documentKind(a: Pick<Attachment, 'mime' | 'filename'>): 'pdf' | 'text' | null {
  const n = a.filename.toLowerCase();
  const m = (a.mime || '').toLowerCase();
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (m.startsWith('text/') || m === 'application/json' || ['.txt', '.md', '.log', '.csv', '.json'].some((e) => n.endsWith(e))) return 'text';
  return null;
}

export const viewable = (a: Attachment): boolean => ['image', 'video'].includes(kind(a)) || !!documentKind(a);

const when = (t: number): string => `${new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

function Photo({ url, name, onSwipe }: { url: string; name: string; onSwipe: (by: number) => void }) {
  const [at, setAt] = useState({ k: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef({ x: 0, y: 0 });
  useEffect(() => setAt({ k: 1, x: 0, y: 0 }), [url]);
  /** Zoom around a point, which stays where it is. */
  const zoom = useCallback((by: number, cx: number, cy: number) => setAt((v) => {
    const r = box.current!.getBoundingClientRect();
    const k = Math.min(8, Math.max(1, v.k * by));
    if (k === 1) return { k, x: 0, y: 0 };
    const px = cx - r.left - r.width / 2;
    const py = cy - r.top - r.height / 2;
    return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
  }), []);
  useEffect(() => {
    const el = box.current!;
    const on = (e: WheelEvent): void => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX, e.clientY); };
    el.addEventListener('wheel', on, { passive: false });
    return () => el.removeEventListener('wheel', on);
  }, [zoom]);
  const down = (e: Pointer): void => { box.current!.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.current.size === 1) start.current = { x: e.clientX, y: e.clientY }; };
  const move = (e: Pointer): void => {
    const f = fingers.current;
    const was = f.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    if (f.size === 2) {
      const other = [...f].find(([id]) => id !== e.pointerId)![1];
      zoom(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)), (now.x + other.x) / 2, (now.y + other.y) / 2);
    } else setAt((v) => (v.k > 1 || e.pointerType !== 'mouse' ? { ...v, x: v.x + now.x - was.x, y: v.k > 1 ? v.y + now.y - was.y : 0 } : v));
    f.set(e.pointerId, now);
  };
  const up = (e: Pointer): void => {
    const only = fingers.current.size === 1;
    fingers.current.delete(e.pointerId);
    if (!only || at.k > 1) return;
    const dx = e.clientX - start.current.x;
    setAt({ k: 1, x: 0, y: 0 });
    if (e.pointerType !== 'mouse' && Math.abs(dx) > 60) onSwipe(dx < 0 ? 1 : -1);
  };
  return (
    <div ref={box} className="v-photo" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={(e) => (at.k > 1 ? setAt({ k: 1, x: 0, y: 0 }) : zoom(2.5, e.clientX, e.clientY))}>
      <img src={url} alt={name} draggable={false} style={{ transform: `translate(${at.x}px, ${at.y}px) scale(${at.k})` }} />
    </div>
  );
}

/** A PDF, page by page. Each page is drawn when it comes near. */
function Pdf({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'failed' | 'shown'>('loading');
  const [page, setPage] = useState({ at: 1, of: 0 });
  useEffect(() => {
    let dead = false;
    const undo: Array<() => void> = [];
    void (async () => {
      const [pdf, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
      pdf.GlobalWorkerOptions.workerSrc = worker.default;
      const data = await (await fetch(url, { credentials: 'same-origin' })).arrayBuffer();
      const job = pdf.getDocument({ data, isEvalSupported: false });
      undo.push(() => void job.destroy());
      const doc = await job.promise;
      const el = box.current;
      if (dead || !el) return;
      setState('shown');
      setPage({ at: 1, of: doc.numPages });
      const width = Math.min(900, el.clientWidth - 24);
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      const drawn = new Set<Element>();
      const near = new IntersectionObserver((seen) => {
        for (const s of seen) if (s.isIntersecting && !drawn.has(s.target)) {
          drawn.add(s.target);
          void (async () => {
            const canvas = s.target as HTMLCanvasElement;
            const p = await doc.getPage(Number(canvas.dataset.page));
            const view = p.getViewport({ scale: (width / p.getViewport({ scale: 1 }).width) * Math.min(2, window.devicePixelRatio || 1) });
            canvas.width = view.width; canvas.height = view.height; canvas.style.aspectRatio = `${view.width} / ${view.height}`;
            await p.render({ canvasContext: canvas.getContext('2d')!, viewport: view }).promise;
          })().catch(() => undefined);
        }
      }, { root: el, rootMargin: '600px' });
      undo.push(() => near.disconnect());
      for (let i = 1; i <= doc.numPages; i++) {
        const c = document.createElement('canvas');
        c.dataset.page = String(i);
        c.style.cssText = `width:${width}px;aspect-ratio:${first.width} / ${first.height}`;
        el.append(c);
        near.observe(c);
      }
    })().catch(() => { if (!dead) setState('failed'); });
    return () => { dead = true; for (const f of undo) f(); box.current?.replaceChildren(); };
  }, [url]);
  const look = (): void => {
    const el = box.current!;
    const middle = el.scrollTop + el.clientHeight / 2;
    const at = [...el.children].findIndex((c) => (c as HTMLElement).offsetTop + (c as HTMLElement).offsetHeight >= middle) + 1;
    if (at) setPage((p) => (p.at === at ? p : { ...p, at }));
  };
  return (
    <>
      <div ref={box} className="v-pages" onScroll={look} />
      {state === 'shown' ? <span className="v-count">{page.at} of {page.of}</span> : <p className="v-note">{state === 'failed' ? 'This file could not be opened.' : 'Opening…'}</p>}
    </>
  );
}

function Text({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    void fetch(url, { credentials: 'same-origin' }).then(async (r) => new TextDecoder().decode((await r.arrayBuffer()).slice(0, 2_000_000))).then((t) => { if (!dead) setText(t); }, () => { if (!dead) setText('This file could not be opened.'); });
    return () => { dead = true; };
  }, [url]);
  return <pre className="v-text">{text ?? 'Opening…'}</pre>;
}

function Thumb({ a, roomId, on, onPick }: { a: RoomMediaItem; roomId: string; on: boolean; onPick: () => void }) {
  const { url } = useAttachment(a, roomId);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (on) ref.current?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [on]);
  return <button ref={ref} type="button" className="v-thumb" aria-label={a.filename} aria-current={on} onClick={onPick}>{!url ? null : kind(a) === 'video' ? <><video src={url} preload="metadata" muted playsInline onLoadedMetadata={(e) => showFirstPicture(e.currentTarget)} /><Icon name="play" /></> : <img src={url} alt="" loading="lazy" decoding="async" draggable={false} />}</button>;
}

/** One place to look at pictures, videos, PDFs and text: arrows, arrow keys or a swipe for the next one, a strip of the rest, Show in chat and Save. */
export function MediaViewer({ roomId, items, start, onClose, onShow }: { roomId: string; items: RoomMediaItem[]; start: string; onClose: () => void; onShow?: (messageId: string) => void }) {
  const [id, setId] = useState(start);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me);
  const i = Math.max(0, items.findIndex((x) => x.id === id));
  const a = items[i]!;
  const { url, locked, failed } = useAttachment(a, roomId);
  const go = useCallback((by: number) => { const next = items[i + by]; if (next) setId(next.id); }, [items, i]);
  useEffect(() => {
    // Escape closes only the viewer, not what is open underneath it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, go]);
  const turned = useRef(0);
  const doc = documentKind(a);
  const k = kind(a);
  const who = a.userId === me?.id ? 'You' : users[a.userId]?.displayName ?? '';
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={a.filename}>
      <div className="v-top">
        <button type="button" className="round" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
        <div className="grow"><b>{doc ? a.filename : who}</b><small>{doc && who ? `${who} · ` : ''}{when(a.createdAt)}</small></div>
        {onShow ? <button type="button" className="round" aria-label="Show in chat" title="Show in chat" onClick={() => onShow(a.messageId)}><Icon name="chat" /></button> : null}
        {url ? <a className="round" href={url} download={a.filename} aria-label="Save" title="Save"><Icon name="download" /></a> : null}
      </div>
      <div className={`v-stage${doc && k !== 'image' && k !== 'video' ? ' doc' : ''}`}>
        {locked || failed ? <p className="v-note">{locked ? 'This file is locked.' : 'This file could not be opened.'}</p>
          : !url ? <p className="v-note">Opening…</p>
            : k === 'image' ? <Photo url={url} name={a.filename} onSwipe={go} />
              : k === 'video' ? <video key={a.id} src={url} controls autoPlay playsInline />
                : doc === 'pdf' ? <Pdf key={a.id} url={url} /> : <Text key={a.id} url={url} />}
        {i > 0 ? <button type="button" className="round v-side left" aria-label="Previous" onClick={() => go(-1)}><Icon name="back" /></button> : null}
        {i < items.length - 1 ? <button type="button" className="round v-side right" aria-label="Next" onClick={() => go(1)}><Icon name="back" /></button> : null}
      </div>
      {items.length > 1 && !doc ? (
        <div className="v-strip" onWheel={(e) => { turned.current += e.deltaY + e.deltaX; if (Math.abs(turned.current) >= 60) { go(Math.sign(turned.current)); turned.current = 0; } }}>
          {items.map((x, n) => (Math.abs(n - i) < 40 ? <Thumb key={x.id} a={x} roomId={roomId} on={x.id === a.id} onPick={() => setId(x.id)} /> : null))}
        </div>
      ) : null}
    </div>
  );
}
