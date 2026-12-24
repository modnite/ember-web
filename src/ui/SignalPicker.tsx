import { useEffect, useMemo, useRef, useState } from 'react';
import { loadDirectory, loadManifest, loadSticker, searchPacks, stickerFile, type SignalManifest, type SignalPack } from '../lib/signal';
import { api } from '../lib/api';
import { loadStickers, useStickers } from '../lib/stickers';
import { useStore } from '../lib/store';
import { Icon } from './kit';

/** A tile that shows a sticker once visible. */
export function StickerImage({ pack, id }: { pack: SignalPack; id: number | null }) {
  const holder = useRef<HTMLSpanElement | null>(null);
  const [seen, setSeen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const el = holder.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen || id === null) return;
    let dead = false;
    let made: string | null = null;
    void loadSticker(pack, id).then(({ bytes, ext }) => {
      if (dead) return;
      made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: ext === 'png' ? 'image/png' : 'image/webp' }));
      setUrl(made);
    }).catch(() => undefined);
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [seen, pack, id]);
  return <span ref={holder} className="sig-img">{url ? <img src={url} alt="" decoding="async" draggable={false} /> : null}</span>;
}

function PackTile({ pack, onOpen }: { pack: SignalPack; onOpen: () => void }) {
  const holder = useRef<HTMLButtonElement | null>(null);
  const [seen, setSeen] = useState(false);
  const [manifest, setManifest] = useState<SignalManifest | null>(null);
  useEffect(() => {
    const el = holder.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen) return;
    let dead = false;
    void loadManifest(pack).then((m) => { if (!dead) setManifest(m); }).catch(() => undefined);
    return () => { dead = true; };
  }, [seen, pack]);
  return (
    <button ref={holder} type="button" className="sig-pack" disabled={!manifest} aria-label={manifest?.title || 'Sticker pack'} onClick={() => manifest && onOpen()}>
      <StickerImage pack={pack} id={manifest ? manifest.cover : null} />
      <span className="sig-title">{manifest?.title || pack.tags[0] || ''}</span>
    </button>
  );
}

/** One Signal pack open: its stickers, and whether it is one of mine. */
export function SignalPackView({ pack, onSend, onBack }: { pack: SignalPack; onSend: (file: File) => void; onBack?: () => void }) {
  const showToast = useStore((s) => s.showToast);
  const mine = useStickers((s) => s.me?.signalPacks.some((p) => p.id === pack.id) ?? false);
  const [manifest, setManifest] = useState<SignalManifest | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let dead = false; setManifest(null); loadManifest(pack).then((m) => { if (!dead) setManifest(m); }).catch((e: Error) => showToast(e.message)); return () => { dead = true; }; }, [pack, showToast]);
  const toggle = (): void => { (mine ? api.removeSignalPack(pack.id) : api.addSignalPack(pack.id, pack.key, manifest?.title ?? '')).then(() => loadStickers()).catch((e: Error) => showToast(e.message)); };
  return (
    <div className="mp-body">
      <div className="sig-head">
        {onBack ? <button type="button" className="icon-btn" aria-label="Back to the packs" onClick={onBack}><Icon name="back" /></button> : null}
        <span className="sig-name grow"><b>{manifest?.title || 'Sticker pack'}</b>{manifest?.author ? <small>{manifest.author}</small> : null}</span>
        <button type="button" className={mine ? 'btn text' : 'btn'} disabled={!manifest} onClick={toggle}>{mine ? 'Remove' : 'Add'}</button>
      </div>
      <div className="mp-grid stickers">
        {manifest?.stickers.map((s) => (
          <button key={s.id} type="button" className="mp-tile" aria-label={s.emoji ? `Send the ${s.emoji} sticker` : 'Send this sticker'} disabled={busy}
            onClick={() => { setBusy(true); stickerFile(pack, s.id).then(onSend).catch((e: Error) => showToast(e.message)).finally(() => setBusy(false)); }}>
            <StickerImage pack={pack} id={s.id} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Signal's public sticker packs: search them by what they are about, open one, tap a sticker to send it. */
export function SignalPicker({ onSend }: { onSend: (file: File) => void }) {
  const [packs, setPacks] = useState<SignalPack[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<SignalPack | null>(null);
  useEffect(() => { void loadDirectory().then(setPacks).catch((e: Error) => setError(e.message)); }, []);
  const found = useMemo(() => (packs ? searchPacks(packs, q) : []), [packs, q]);

  if (open) return <SignalPackView pack={open} onSend={onSend} onBack={() => setOpen(null)} />;
  return (
    <div className="mp-body">
      <div className="mp-search"><Icon name="search" /><input type="search" inputMode="search" enterKeyHint="search" placeholder="Search packs" aria-label="Search Signal packs" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {error ? <div className="mp-note" role="alert">{error}</div> : !packs ? <div className="mp-note">Loading the list of packs…</div> : found.length === 0 ? <div className="mp-note">Nothing found.</div> : (
        <div className="mp-grid signal-packs">
          {found.map((p) => <PackTile key={p.id} pack={p} onOpen={() => setOpen(p)} />)}
        </div>
      )}
    </div>
  );
}
