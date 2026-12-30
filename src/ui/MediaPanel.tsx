import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { addFav, favFile, isGif, listFavs, removeFav, type Fav } from '../lib/favourites';
import { download, searchGifs, type GifItem, type GifStatus } from '../lib/online';
import type { Sticker } from '../lib/stickers';
import { useStore } from '../lib/store';
import { Emoji } from './EmojiText';
import { Icon } from './kit';
import { PickPreview, type Pick } from './PickPreview';
import { StickerPicker } from './StickerPicker';

type Tab = 'emoji' | 'gif' | 'sticker';
const TABS: [Tab, string][] = [['emoji', 'Emoji'], ['gif', 'GIFs'], ['sticker', 'Stickers']];

interface Group {
  category: string;
  items: Array<{ native: string; name: string; file: string; keywords: string[] }>;
}

let catalog: Promise<{ groups: Group[]; all: Group['items'] }> | null = null;
const loadCatalog = (): Promise<{ groups: Group[]; all: Group['items'] }> => (catalog ??= import('../lib/emojiCatalog').then((m) => ({ groups: m.emojiCatalog, all: m.allEmojis })));

const TAB_NAMES: Record<string, string> = { 'Smileys & Emotion': 'Smileys', 'People & Body': 'People', 'Animals & Nature': 'Animals', 'Food & Drink': 'Food', 'Travel & Places': 'Travel', Activities: 'Activities', Objects: 'Objects', Symbols: 'Symbols', Flags: 'Flags' };

/** The emoji grid: category tabs, search, and the Noto pictures. Also used alone to choose a reaction. */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [data, setData] = useState<{ groups: Group[]; all: Group['items'] } | null>(null);
  const [cat, setCat] = useState(0);
  const [q, setQ] = useState('');
  useEffect(() => { void loadCatalog().then(setData); }, []);
  const items = useMemo(() => {
    if (!data) return [];
    const s = q.trim().toLowerCase();
    if (!s) return data.groups[cat]?.items ?? [];
    return data.all.filter((e) => e.name.toLowerCase().includes(s) || e.keywords.some((k) => k.toLowerCase().includes(s)));
  }, [data, cat, q]);
  return (
    <div className="mp-body">
      <div className="mp-search"><Icon name="search" /><input type="search" inputMode="search" enterKeyHint="search" placeholder="Search emoji" aria-label="Search emoji" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {!q && data ? (
        <div className="mp-cats" role="tablist" aria-label="Emoji groups">
          {data.groups.map((g, i) => (
            <button key={g.category} type="button" role="tab" aria-selected={i === cat} aria-label={TAB_NAMES[g.category] ?? g.category} title={TAB_NAMES[g.category] ?? g.category} onClick={() => setCat(i)}><Emoji emoji={g.items[0]!.native} size={22} /></button>
          ))}
        </div>
      ) : null}
      <div className="mp-grid emoji-grid" role="group" aria-label="Emoji">
        {!data ? <div className="mp-note">Loading…</div> : items.length === 0 ? <div className="mp-note">No emoji found.</div> : items.map((e) => (
          <button key={e.file} type="button" title={e.name} aria-label={e.name} onClick={() => onPick(e.native)}><Emoji emoji={e.native} size={30} /></button>
        ))}
      </div>
    </div>
  );
}

/** GIFs: the ones you keep, or a search through the server. */
function GifTab({ onPick }: { onPick: (p: Pick) => void }) {
  const showToast = useStore((s) => s.showToast);
  const [status, setStatus] = useState<GifStatus | null>(null);
  const [kept, setKept] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<GifItem[]>([]);
  const [next, setNext] = useState(0);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [favs, setFavs] = useState<Fav[]>([]);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const pick = useRef<HTMLInputElement>(null);
  const reload = useCallback(() => { void listFavs('gif').then(setFavs); }, []);
  useEffect(reload, [reload]);
  useEffect(() => { api.gifStatus().then((s) => { setStatus(s); if (!s.enabled) setKept(true); }).catch(() => setKept(true)); }, []);
  const asked = useRef(0);
  const ask = useCallback((words: string, page: number): void => {
    const mine = ++asked.current;
    setLoading(true);
    searchGifs(words, page).then((r) => {
      if (mine !== asked.current) return;
      setItems((had) => (page === 1 ? r.items : [...had, ...r.items.filter((x) => !had.some((y) => y.id === x.id))]));
      setNext(r.hasNext ? page + 1 : 0);
      setNote(page === 1 && !r.items.length ? 'Nothing found.' : '');
    }).catch((e: Error) => { if (mine === asked.current) { setNote(e.message); setNext(0); } }).finally(() => { if (mine === asked.current) setLoading(false); });
  }, []);
  useEffect(() => {
    if (!status?.enabled || kept) return;
    const t = window.setTimeout(() => { setItems([]); setBroken(new Set()); ask(q, 1); }, q ? 350 : 0);
    return () => window.clearTimeout(t);
  }, [status, kept, q, ask]);

  async function add(file: File | undefined): Promise<void> {
    if (!file) return;
    if (!(await isGif(file))) { showToast('That is not a GIF.'); return; }
    await addFav('gif', file).then(reload, (e: Error) => showToast(e.message));
  }

  return (
    <div className="mp-body">
      <div className="mp-search-row">
        <button type="button" className="icon-btn" aria-label="Favourites" title="Favourites" aria-pressed={kept} onClick={() => setKept(!kept || !status?.enabled)}><Icon name="star" /></button>
        {status?.enabled ? <div className="mp-search"><Icon name="search" /><input type="search" inputMode="search" enterKeyHint="search" placeholder={status.placeholder} aria-label={status.placeholder} value={q} onFocus={() => setKept(false)} onChange={(e) => { setKept(false); setQ(e.target.value); }} /></div> : null}
      </div>
      {kept ? (
        <div className="mp-grid gifs" aria-label="Your GIFs">
          <button type="button" className="mp-add" aria-label="Add a GIF" onClick={() => pick.current?.click()}><Icon name="add" /></button>
          <input ref={pick} type="file" accept="image/gif" hidden onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ''; }} />
          {favs.map((f) => <FavTile key={f.id} fav={f} onPick={() => onPick({ file: favFile(f) })} onRemove={() => { void removeFav('gif', f.id).then(reload); }} />)}
        </div>
      ) : (
        <div className="mp-grid gifs" aria-busy={loading} onScroll={(e) => { const el = e.currentTarget; if (next && !loading && el.scrollHeight - el.scrollTop - el.clientHeight < 400) ask(q, next); }}>
          {note ? <div className="mp-note" role="status">{note}</div> : null}
          {loading && !items.length ? <div className="mp-note">Searching…</div> : null}
          {items.filter((it) => !broken.has(it.id)).map((it) => (
            <button key={it.id} type="button" className="mp-tile" title={it.title} aria-label={it.title || 'GIF'} onClick={() => onPick({ src: it.preview.url, file: download(it) })}>
              <img src={it.preview.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setBroken((b) => new Set(b).add(it.id))} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FavTile({ fav, onPick, onRemove }: { fav: Fav; onPick: () => void; onRemove: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(fav.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [fav.blob]);
  return (
    <div className="mp-fav">
      <button type="button" className="mp-tile" aria-label="GIF" onClick={onPick}>{url ? <img src={url} alt="" decoding="async" draggable={false} /> : null}</button>
      <button type="button" className="mp-x" aria-label="Remove from favourites" onClick={onRemove}><Icon name="close" /></button>
    </div>
  );
}

/** Emoji, GIFs and stickers under the message box. Emoji go into the message; a GIF or sticker shows large first, and Send there sends it. */
export function MediaPanel({ onEmoji, onSend, onSticker, onClose }: { onEmoji: (e: string) => void; onSend: (file: File) => void; onSticker: (s: Sticker) => void; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('emoji');
  const [pick, setPick] = useState<Pick | null>(null);
  return (
    <div className="media-panel" role="region" aria-label="Emoji, GIFs and stickers">
      <div className="mp-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setPick(null); setTab(id); }}>{label}</button>)}
        <button type="button" className="mp-close" aria-label="Close" onClick={onClose}><Icon name="down" /></button>
      </div>
      {/* The grid stays behind the preview, so Back returns to the same search and place. */}
      <div className={pick ? 'mp-stage looking' : 'mp-stage'}>
        {tab === 'emoji' ? <EmojiPicker onPick={onEmoji} /> : tab === 'gif' ? <GifTab onPick={setPick} /> : <StickerPicker onPick={setPick} />}
        {pick ? <PickPreview pick={pick} onBack={() => setPick(null)} onSend={onSend} onSticker={onSticker} /> : null}
      </div>
    </div>
  );
}
