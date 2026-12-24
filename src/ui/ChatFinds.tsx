import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { clock, dayLabel, messagePreview } from '../lib/format';
import { oneLine } from '../lib/formatting';
import { searchMessages, snippet, type Hit } from '../lib/search';
import { useStore } from '../lib/store';
import type { Message, Room } from '../lib/types';
import { EmojiText } from './EmojiText';
import { IconButton, Sheet } from './kit';

const wordsOf = (m: Message): string => {
  const d = useStore.getState().text(m);
  return d.locked ? 'Sealed message' : oneLine(messagePreview(m, d.text)) || 'Message';
};

/** The newest pin, above the messages, until it is closed. A closed one stays closed on every device. */
export function PinBar({ room, onShow }: { room: Room; onShow: (id: string) => void }) {
  const pin = room.pinned?.[0];
  if (!pin || room.pinsClosed?.includes(pin.id)) return null;
  const close = (): void => {
    const st = useStore.getState();
    const was = room.pinsClosed ?? [];
    const put = (pinsClosed: string[]): void => useStore.setState((s) => ({ rooms: s.rooms.map((r) => (r.id === room.id ? { ...r, pinsClosed } : r)) }));
    put([...was, pin.id]);
    api.closePin(room.id, pin.id).catch((e: Error) => { put(was); st.showToast(e.message); });
  };
  return (
    <div className="pin-bar">
      <button type="button" className="grow" onClick={() => onShow(pin.id)}><span aria-hidden="true">📌</span> <EmojiText text={wordsOf(pin)} /></button>
      <button type="button" className="link" onClick={() => onShow(pin.id)}>Show</button>
      <IconButton icon="close" label="Close pinned message" onClick={close} />
    </div>
  );
}

function PinRow({ room, m, onShow, onRemove, label }: { room: Room; m: Message; onShow: (id: string) => void; onRemove: () => void; label: string }) {
  const who = room.members.find((u) => u.id === m.userId)?.displayName ?? 'Someone';
  return (
    <div className="find-row">
      <button type="button" className="grow" onClick={() => onShow(m.id)}><b>{who}</b><span><EmojiText text={wordsOf(m)} /></span><small>{dayLabel(m.createdAt)}, {clock(m.createdAt)}</small></button>
      <IconButton icon="close" label={label} onClick={onRemove} />
    </div>
  );
}

/** What is pinned now, and the pins I closed earlier. */
export function ChatPins({ room, onShow, onClose }: { room: Room; onShow: (id: string) => void; onClose: () => void }) {
  const [past, setPast] = useState<Message[] | null>(null);
  const toast = useStore((s) => s.showToast);
  const pin = useStore((s) => s.pin);
  const closed = room.pinsClosed?.join();
  useEffect(() => { api.pinHistory(room.id).then((r) => setPast(r.items.map((i) => i.message))).catch(() => setPast([])); }, [room.id, closed]);
  const now = room.pinned ?? [];
  const old = (past ?? []).filter((m) => !now.some((p) => p.id === m.id));
  const forget = (id?: string): void => { api.forgetPin(room.id, id).then(() => setPast((p) => (id ? (p ?? []).filter((m) => m.id !== id) : []))).catch((e: Error) => toast(e.message)); };
  return (
    <Sheet title="Pins" onClose={onClose}>
      {now.length ? <div className="section-title">Pinned now</div> : null}
      {now.map((m) => <PinRow key={m.id} room={room} m={m} onShow={onShow} label="Unpin" onRemove={() => void pin(m)} />)}
      {old.length ? <div className="section-title find-head"><span className="grow">History</span><button type="button" className="link" onClick={() => forget()}>Clear all</button></div> : null}
      {old.map((m) => <PinRow key={m.id} room={room} m={m} onShow={onShow} label="Remove from history" onRemove={() => forget(m.id)} />)}
      {!now.length && past && !old.length ? <p className="empty">Nothing pinned.</p> : null}
    </Sheet>
  );
}

/** Search inside one chat: the hits under the search field, a click goes to the message. */
export function ChatSearch({ room, onJump, onClose }: { room: Room; onJump: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    let dead = false;
    const t = window.setTimeout(() => {
      const st = useStore.getState();
      void searchMessages(q, [room], st.messages, (m) => { const d = st.text(m); return d.locked || d.failed ? null : d.text; }, 200).then((r) => { if (!dead) setHits(r.filter((h) => h.message.roomId === room.id).slice(0, 40)); });
    }, 250);
    return () => { dead = true; window.clearTimeout(t); };
  }, [q, room]);
  return (
    <div className="chat-search" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="chat-search-bar">
        <input ref={field} className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in this chat" aria-label="Search in this chat" />
        <IconButton icon="close" label="Close search" onClick={onClose} />
      </div>
      {hits ? (
        <div className="chat-search-hits scroll">
          {hits.map((h) => {
            const s = snippet(oneLine(h.text), q.trim());
            const who = room.members.find((u) => u.id === h.message.userId)?.displayName ?? 'Someone';
            return <button key={h.message.id} type="button" className="find-row" onClick={() => onJump(h.message.id)}><span className="grow"><b>{who}</b><span>{s.before}<mark>{s.match}</mark>{s.after}</span></span><small>{dayLabel(h.message.createdAt)}</small></button>;
          })}
          {hits.length === 0 ? <p className="empty">Nothing found.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
