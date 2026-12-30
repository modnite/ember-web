import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { loadManifest, type SignalPack } from '../lib/signal';
import { favouriteSticker, loadStickers, makeSticker, moveOldStickers, useStickers, type Sticker, type StickerPack } from '../lib/stickers';
import { useStore } from '../lib/store';
import { Icon, MenuItem, Pop } from './kit';
import type { Pick } from './PickPreview';
import { SignalPackView, SignalPicker, StickerImage } from './SignalPicker';

type Open = 'recent' | 'fav' | 'packs' | 'signal' | `p:${string}` | `s:${string}`;

/** The cover of a Signal pack in the strip of packs. */
function SignalCover({ pack }: { pack: SignalPack }) {
  const [cover, setCover] = useState<number | null>(null);
  useEffect(() => { let dead = false; void loadManifest(pack).then((m) => { if (!dead) setCover(m.cover); }).catch(() => undefined); return () => { dead = true; }; }, [pack]);
  return <StickerImage pack={pack} id={cover} />;
}

/** Stickers from the account: recent, favourites, the packs you have, and where to get more. */
export function StickerPicker({ onPick }: { onPick: (p: Pick) => void }) {
  const onFile = (file: File): void => onPick({ file });
  const me = useStickers((s) => s.me);
  const showToast = useStore((s) => s.showToast);
  const [open, setOpen] = useState<Open | null>(null);
  const [menu, setMenu] = useState<{ s: Sticker; x: number; y: number } | null>(null);
  const [error, setError] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const fail = (e: Error): void => showToast(e.message);
  useEffect(() => { void moveOldStickers().catch(() => undefined).then(() => loadStickers()).catch((e: Error) => setError(e.message)); }, []);
  const signal = useMemo<SignalPack[]>(() => (me?.signalPacks ?? []).map((p) => ({ id: p.id, key: p.key, tags: [p.title] })), [me?.signalPacks]);
  if (!me) return <div className="mp-body"><div className="mp-note">{error || 'Loading…'}</div></div>;

  const at: Open = open ?? (me.recents.length ? 'recent' : me.packs[0] ? `p:${me.packs[0].id}` : 'packs');
  const pack = at.startsWith('p:') ? me.packs.find((p) => `p:${p.id}` === at) : undefined;
  const sig = at.startsWith('s:') ? signal.find((p) => `s:${p.id}` === at) : undefined;
  const loved = new Set(me.favourites.map((s) => s.id));
  const shown = pack ? pack.stickers ?? [] : at === 'recent' ? me.recents : at === 'fav' ? [...me.favourites, ...me.mine.filter((s) => !loved.has(s.id))] : [];
  const tab = (id: Open, label: string, inner: React.ReactNode): React.ReactNode => <button key={id} type="button" role="tab" aria-selected={at === id} aria-label={label} title={label} onClick={() => setOpen(id)}>{inner}</button>;

  return (
    <div className="mp-body">
      <div className="mp-cats packs" role="tablist" aria-label="Sticker packs">
        {tab('recent', 'Recent', <Icon name="clock" />)}
        {tab('fav', 'Favourites', <Icon name="star" />)}
        {me.packs.map((p) => tab(`p:${p.id}`, p.title, p.cover ? <img src={p.cover.thumb} alt="" loading="lazy" draggable={false} /> : p.title.slice(0, 2)))}
        {signal.map((p) => tab(`s:${p.id}`, p.tags[0] || 'Signal pack', <SignalCover pack={p} />))}
        {tab('packs', 'Get packs', <Icon name="add" />)}
      </div>
      {at === 'packs' || at === 'signal' ? (
        <div className="pill-tabs mp-pills"><button type="button" aria-selected={at === 'packs'} role="tab" onClick={() => setOpen('packs')}>Hearth</button><button type="button" role="tab" aria-selected={at === 'signal'} onClick={() => setOpen('signal')}>Signal</button></div>
      ) : null}
      {at === 'packs' ? <PackList onOpen={(id) => setOpen(`p:${id}`)} /> : at === 'signal' ? <SignalPicker onSend={onFile} /> : sig ? <SignalPackView pack={sig} onSend={onFile} /> : (
        <div className="mp-grid stickers">
          {at === 'fav' ? <button type="button" className="mp-add" aria-label="Make a sticker from a picture" title="Make a sticker from a picture" onClick={() => pick.current?.click()}><Icon name="add" /></button> : null}
          {shown.map((s) => (
            <button key={s.id} type="button" className="mp-tile" aria-label={s.emoji ? `${s.emoji} sticker` : 'Sticker'} title={s.emoji || undefined} onClick={() => onPick({ src: s.url, sticker: s })} onContextMenu={(e) => { e.preventDefault(); setMenu({ s, x: e.clientX, y: e.clientY }); }}>
              <img src={s.animated ? s.url : s.thumb} alt="" loading="lazy" decoding="async" draggable={false} />
            </button>
          ))}
          {!shown.length && at !== 'fav' ? <div className="mp-note">Nothing here yet.</div> : null}
        </div>
      )}
      <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) makeSticker(f).catch(fail); }} />
      {menu ? (
        <Pop x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem label={loved.has(menu.s.id) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => void favouriteSticker(menu.s.id, !loved.has(menu.s.id)).catch(fail)} />
          {menu.s.mine ? <MenuItem label="Delete sticker" danger onClick={() => void api.removeMySticker(menu.s.id).then(() => loadStickers()).catch(fail)} /> : null}
          {pack ? <MenuItem label={`Remove ${pack.title}`} onClick={() => { setOpen(null); void api.removePack(pack.id).then(() => loadStickers()).catch(fail); }} /> : null}
        </Pop>
      ) : null}
    </div>
  );
}

function PackList({ onOpen }: { onOpen: (id: string) => void }) {
  const showToast = useStore((s) => s.showToast);
  const rev = useStickers((s) => s.me?.rev);
  const [packs, setPacks] = useState<StickerPack[] | null>(null);
  useEffect(() => { api.stickerPacks().then((r) => setPacks(r.packs)).catch((e: Error) => { showToast(e.message); setPacks([]); }); }, [rev, showToast]);
  const change = (p: StickerPack): void => { (p.installed ? api.removePack(p.id) : api.addPack(p.id)).then(() => loadStickers()).catch((e: Error) => showToast(e.message)); };
  return (
    <div className="pack-list scroll">
      {!packs ? <div className="mp-note">Loading…</div> : packs.length === 0 ? <div className="mp-note">No packs on this server.</div> : packs.map((p) => (
        <div key={p.id} className="pack-row">
          <button type="button" className="grow" disabled={!p.installed} onClick={() => onOpen(p.id)}>{p.cover ? <img src={p.cover.thumb} alt="" loading="lazy" draggable={false} /> : null}<span><b>{p.title}</b><small>{p.count} stickers{p.author ? ` · ${p.author}` : ''}</small></span></button>
          <button type="button" className={p.installed ? 'btn text' : 'btn'} onClick={() => change(p)}>{p.installed ? 'Remove' : 'Add'}</button>
        </div>
      ))}
    </div>
  );
}

/** Settings, Stickers: your packs in their order, and the server's others to add. */
export function PackSettings() {
  const showToast = useStore((s) => s.showToast);
  const me = useStickers((s) => s.me);
  const [all, setAll] = useState<StickerPack[] | null>(null);
  useEffect(() => { void loadStickers().catch(() => undefined); api.stickerPacks().then((r) => setAll(r.packs)).catch((e: Error) => { showToast(e.message); setAll([]); }); }, [showToast]);
  const mine = me?.packs ?? [];
  const more = (all ?? []).filter((p) => !mine.some((m) => m.id === p.id));
  const run = (job: Promise<unknown>): void => void job.then(() => loadStickers()).catch((e: Error) => showToast(e.message));
  const move = (i: number, by: number): void => { const ids = mine.map((p) => p.id); [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!]; run(api.orderPacks(ids)); };
  const row = (p: StickerPack, end: React.ReactNode): React.ReactNode => <div key={p.id} className="pack-row"><span className="grow">{p.cover ? <img src={p.cover.thumb} alt="" loading="lazy" draggable={false} /> : null}<span><b>{p.title}</b><small>{p.count} stickers{p.author ? ` · ${p.author}` : ''}</small></span></span>{end}</div>;
  return (
    <div className="pack-list">
      {mine.length ? <h3>Your packs</h3> : null}
      {mine.map((p, i) => row(p, <>
        <button type="button" className="icon-btn" aria-label={`Move ${p.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
        <button type="button" className="icon-btn" aria-label={`Move ${p.title} down`} disabled={i === mine.length - 1} onClick={() => move(i, 1)}>↓</button>
        <button type="button" className="btn text" onClick={() => run(api.removePack(p.id))}>Remove</button>
      </>))}
      {more.length ? <h3>Add packs</h3> : null}
      {more.map((p) => row(p, <button type="button" className="btn" onClick={() => run(api.addPack(p.id))}>Add</button>))}
    </div>
  );
}
