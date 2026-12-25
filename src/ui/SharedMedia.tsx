import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { fileSize, isSticker, roomTitle } from '../lib/format';
import { useStore } from '../lib/store';
import { isHiddenVoiceNote } from '../lib/voiceNotes';
import type { RoomMediaItem } from '../lib/types';
import { Icon } from './kit';
import { AudioPlayer, kind, showFirstPicture, useAttachment } from './media';
import { MediaViewer, documentKind } from './MediaViewer';

type Tab = 'media' | 'files' | 'voice';
const TABS: Array<[Tab, string]> = [['media', 'Photos and videos'], ['files', 'Files'], ['voice', 'Voice']];
const tabOf = (a: RoomMediaItem): Tab => { const k = kind(a); return k === 'image' || k === 'video' ? 'media' : k === 'voice' ? 'voice' : 'files'; };

const month = (t: number): string => new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const day = (t: number): string => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The kind of file as three letters on a coloured square. */
function Ext({ name }: { name: string }) {
  const e = (name.match(/\.([a-z0-9]{1,4})$/i)?.[1] ?? 'file').toUpperCase();
  const colour = e === 'PDF' ? '#d9534f' : ['ZIP', '7Z', 'RAR', 'GZ', 'TAR'].includes(e) ? '#dd9a10' : ['TXT', 'MD', 'LOG', 'CSV', 'JSON'].includes(e) ? '#5d6d7a' : ['DOC', 'DOCX', 'ODT'].includes(e) ? '#2f6fbd' : '#2e9e4f';
  return <span className="ext" style={{ background: colour }}>{e}</span>;
}

/** One picture or video in the grid: a square, with a play mark on a video and a lock on a sealed one. */
function Cell({ a, roomId, onOpen }: { a: RoomMediaItem; roomId: string; onOpen: () => void }) {
  const { url, locked, failed } = useAttachment(a, roomId);
  const video = kind(a) === 'video';
  const [length, setLength] = useState(0);
  return (
    <button type="button" className="shared-cell" aria-label={`Open ${a.filename}`} disabled={!url} onClick={onOpen}>
      {locked || failed ? <Icon name={locked ? 'lock' : 'file'} className="shared-ico" /> : null}
      {url && !video ? <img src={url} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
      {url && video ? <video src={`${url}`} preload="metadata" muted playsInline onLoadedMetadata={(e) => { setLength(e.currentTarget.duration); showFirstPicture(e.currentTarget); }} /> : null}
      {video && url ? <span className="shared-play"><Icon name="play" />{Number.isFinite(length) && length ? mmss(length) : ''}</span> : null}
    </button>
  );
}

/** One file or voice message in the list. */
function FileRow({ a, roomId, who, onOpen }: { a: RoomMediaItem; roomId: string; who: string; onOpen: () => void }) {
  const { url, locked } = useAttachment(a, roomId);
  if (kind(a) === 'audio' && url) return <div className="shared-file voice"><AudioPlayer src={url} file={a} /><small>{who ? `${who} · ` : ''}{day(a.createdAt)}</small></div>;
  if (kind(a) === 'voice') {
    return <div className="shared-file voice">{url ? <AudioPlayer src={url} /> : <Icon name={locked ? 'lock' : 'mic'} className="shared-ico" />}<small>{who ? `${who} · ` : ''}{day(a.createdAt)}</small></div>;
  }
  const about = <><Ext name={a.filename} /><span className="grow"><b>{a.filename || 'File'}</b><small>{fileSize(a.size)}{who ? ` · ${who}` : ''} · {day(a.createdAt)}</small></span></>;
  return (
    <div className="shared-file">
      {documentKind(a) && url ? <button type="button" className="about" onClick={onOpen}>{about}</button> : <a className="about" href={url ?? undefined} download={a.filename}>{about}</a>}
      {locked ? <Icon name="lock" className="shared-ico" /> : <a className="icon-btn" href={url ?? undefined} download={a.filename} aria-label={`Save ${a.filename}`} title="Save"><Icon name="download" /></a>}
    </div>
  );
}

/** Everything shared in a chat, newest first and by month, in place of the chat until it is closed. */
export function SharedMedia({ roomId, onClose, onShow }: { roomId: string; onClose: () => void; onShow: (messageId: string) => void }) {
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me);
  const room = useStore((s) => s.rooms.find((r) => r.id === roomId));
  const [items, setItems] = useState<RoomMediaItem[]>([]);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>('media');
  const [view, setView] = useState<string | null>(null);

  const load = async (): Promise<void> => {
    if (busy || !more) return;
    setBusy(true);
    try {
      const { media } = await api.roomMedia(roomId, items.length ? items[items.length - 1]!.createdAt : undefined);
      setItems((cur) => [...cur, ...media.filter((m) => !cur.some((c) => c.id === m.id))]);
      setMore(media.length >= 60);
      setFailed(false);
    } catch {
      setFailed(true);
      setMore(false);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void load(); /* the first page */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => items.filter((a) => !isSticker(a) && tabOf(a) === tab && !isHiddenVoiceNote(a, a.createdAt, a.userId, me)), [items, tab, me]);
  // A tab that is short because the other kind filled the page keeps asking for the next page, up to a few.
  useEffect(() => {
    if (!busy && more && shown.length < 18 && items.length < 300) void load();
  }, [shown.length, busy, more, items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const out: Array<{ label: string; list: RoomMediaItem[] }> = [];
    for (const a of shown) {
      const label = month(a.createdAt);
      const last = out[out.length - 1];
      if (last && last.label === label) last.list.push(a);
      else out.push({ label, list: [a] });
    }
    return out;
  }, [shown]);
  const nameOf = (id: string): string => (id === me?.id ? 'You' : room?.members.find((u) => u.id === id)?.displayName ?? users[id]?.displayName ?? '');

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const inViewer = shown.filter((a) => tab === 'media' || documentKind(a));

  return (
    <div className="shared-page" role="dialog" aria-label={`Shared with ${room ? roomTitle(room, me!.id) : ''}`}>
      <div className="shared-head"><button type="button" className="chat-back" aria-label="Back to the chat" onClick={onClose}>‹</button><b>Shared with {room ? roomTitle(room, me!.id) : ''}</b></div>
      <div className="shared-tabs pill-tabs" role="tablist" aria-label="Kind">{TABS.map(([t, label]) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{label}</button>)}</div>
      <div className="shared-body">
        {groups.map((g) => (
          <section key={g.label}>
            <h3>{g.label}</h3>
            {tab === 'media' ? <div className="shared-grid">{g.list.map((a) => <Cell key={a.id} a={a} roomId={roomId} onOpen={() => setView(a.id)} />)}</div> : g.list.map((a) => <FileRow key={a.id} a={a} roomId={roomId} who={nameOf(a.userId)} onOpen={() => setView(a.id)} />)}
          </section>
        ))}
        {!busy && shown.length === 0 && !failed ? <p className="empty">Nothing here yet.</p> : null}
        {failed ? <p className="error-text" role="alert">Could not load what was shared.</p> : null}
        {busy ? <p className="empty">Loading…</p> : null}
        {!busy && more ? <button type="button" className="btn text block" style={{ margin: '12px 0' }} onClick={() => void load()}>Show older</button> : null}
      </div>
      {view ? <MediaViewer roomId={roomId} items={inViewer} start={view} onClose={() => setView(null)} onShow={onShow} /> : null}
    </div>
  );
}
