import { oneLine } from '../lib/formatting';
import { EmojiText } from './EmojiText';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { searchMessages, snippet, type Hit } from '../lib/search';
import { listTime, messagePreview, roomPeer, roomPresence, roomTitle } from '../lib/format';
import { isMuted } from '../lib/mute';
import { useStore } from '../lib/store';
import { doing } from '../lib/sending';
import type { Message, Room } from '../lib/types';
import { Avatar, Confirm, Icon, IconButton, MenuItem, Pop, SearchPill } from './kit';
import { HomeHead, type Tab } from './Home';
import { NewChat } from './NewChat';

const Row = memo(function Row({ room, meId, selected, typing, calling, preview, onOpen, onMenu }: { room: Room; meId: string; selected: boolean; typing: string | null; calling: boolean; preview: string; onOpen: (id: string) => void; onMenu: (room: Room, x: number, y: number) => void }) {
  // A long press (touch) or a right click opens the chat's menu, where it can be archived, as in the Android app.
  const timer = useRef<number | null>(null);
  const longFired = useRef(false);
  const cancel = (): void => { if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null; };
  const peer = roomPeer(room, meId);
  const last = room.lastMessage;
  const mine = last?.userId === meId;
  const unread = room.unread > 0;
  const muted = isMuted(room.mutedUntil);
  return (
    <button
      type="button"
      className="row"
      aria-selected={selected}
      onClick={() => { if (longFired.current) { longFired.current = false; return; } onOpen(room.id); }}
      onContextMenu={(e) => { e.preventDefault(); cancel(); onMenu(room, e.clientX, e.clientY); }}
      onPointerDown={(e) => { if (e.pointerType === 'mouse') return; longFired.current = false; cancel(); const { clientX, clientY } = e; timer.current = window.setTimeout(() => { timer.current = null; longFired.current = true; navigator.vibrate?.(12); onMenu(room, clientX, clientY); }, 500); }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onPointerMove={(e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) cancel(); }}
    >
      <Avatar user={peer} name={roomTitle(room, meId)} src={room.kind === 'group' ? room.avatar : undefined} presence={roomPresence(room, meId)} />
      <span className="main">
        <span className="line1">
          <span className="name">{roomTitle(room, meId)}</span>
          {muted ? <Icon name="bellOff" className="lock-ico" /> : null}
          {last ? <span className={`time${unread ? ' unread' : ''}`}>{listTime(last.createdAt)}</span> : null}
        </span>
        <span className="line2">
          <span className="preview" style={typing ? { color: 'var(--h-typing)' } : calling ? { color: 'var(--h-green-text)' } : undefined}>
            {typing ? typing : calling ? 'In a call' : last ? <EmojiText text={`${mine ? 'You: ' : room.kind === 'group' && last.user ? `${last.user.displayName.split(' ')[0]}: ` : ''}${preview}`} /> : 'No messages yet'}
          </span>
          {unread ? <span className="badge" aria-label={`${room.unread} unread`}>{room.unread > 99 ? '99+' : room.unread}</span> : null}
        </span>
      </span>
    </button>
  );
});

/** How many requests were waiting when the strip was closed: it comes back when there are more. */
let requestsSeen = 0;

/** People who want to add you, above the chats, as in the other apps. */
function RequestsNote({ onReview }: { onReview: () => void }) {
  const n = useStore((s) => s.contacts.incoming.length);
  const [seen, setSeen] = useState(requestsSeen);
  if (n <= seen) return null;
  return (
    <div className="notice">
      <span>{n === 1 ? '1 contact request is waiting.' : `${n} contact requests are waiting.`}</span>
      <button type="button" className="go" onClick={onReview}>Review</button><i className="grow" />
      <IconButton icon="close" label="Close" onClick={() => { requestsSeen = n; setSeen(n); }} />
    </div>
  );
}

export function ChatList({ activeId, onOpen, onTab }: { activeId: string | null; onOpen: (id: string) => void; onTab: (t: Tab) => void }) {
  const rooms = useStore((s) => s.rooms);
  const me = useStore((s) => s.me)!;
  const typing = useStore((s) => s.typing);
  const sending = useStore((s) => s.sending);
  const text = useStore((s) => s.text);
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [menuRoom, setMenuRoom] = useState<{ room: Room; x: number; y: number } | null>(null);
  const [gone, setGone] = useState<Room | null>(null);
  const activeCalls = useStore((s) => s.activeCalls);
  const onMenu = useCallback((room: Room, x: number, y: number) => setMenuRoom({ room, x, y }), []);
  const closeMenu = useCallback(() => setMenuRoom(null), []);
  const archiveRoom = useStore((s) => s.archiveRoom);
  const { setMuted, deleteChat, leaveRoom } = useStore.getState();
  const showToast = useStore((s) => s.showToast);
  const [creating, setCreating] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const loaded = useStore((s) => s.messages);
  const setJump = useStore((s) => s.setJump);
  useEffect(() => {
    const needle = q.trim();
    if (needle.length < 2) { setHits([]); setSearching(false); return; }
    let dead = false;
    setSearching(true);
    const t = window.setTimeout(() => {
      const readable = (m: Message): string | null => { const d = useStore.getState().text(m); return d.locked || d.failed ? null : d.text; };
      void searchMessages(needle, rooms, loaded, readable).then((r) => { if (!dead) { setHits(r); setSearching(false); } });
    }, 300);
    return () => { dead = true; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const { shown, archivedRooms } = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (r: Room): boolean => !needle || roomTitle(r, me.id).toLowerCase().includes(needle);
    return { shown: rooms.filter((r) => !r.archived && match(r)), archivedRooms: rooms.filter((r) => r.archived && match(r)) };
  }, [rooms, q, me.id]);
  const archivedUnread = archivedRooms.reduce((n, r) => n + r.unread, 0);
  const list = archived ? archivedRooms : shown;
  const now = Date.now();

  return (
    <>
      <HomeHead tab="chats" onTab={onTab} onOpen={onOpen} search={
        <SearchPill hint="Search chats" label="Search chats and messages" value={q} onChange={setQ} />
      } />
      {archived ? <div className="topbar" style={{ minHeight: 40, paddingTop: 2 }}><IconButton icon="back" label="Back to chats" onClick={() => setArchived(false)} /><h1>Archived</h1></div> : null}
      <div className="list-wrap">
        <div className="scroll" style={{ flex: 1, minHeight: 0, paddingBottom: 88 }} role="list">
          <RequestsNote onReview={() => onTab('people')} />
          {list.map((r) => {
            const t = typing[r.id];
            const isTyping = !!t && Object.entries(t).some(([uid, until]) => uid !== me.id && until > now);
            const sender = Object.entries(sending[r.id] ?? {})[0];
            const busy = sender ? `${r.kind === 'dm' ? '' : `${r.members.find((u) => u.id === sender[0])?.displayName.split(' ')[0] ?? 'Someone'} is `}${doing(sender[1].what)}…` : isTyping ? 'typing…' : null;
            const dec = r.lastMessage ? text(r.lastMessage) : null;
            const body = dec ? (dec.locked ? 'Sealed message' : dec.failed ? 'Could not read this message' : oneLine(dec.text)) : '';
            return <Row key={r.id} room={r} meId={me.id} selected={r.id === activeId} typing={busy} calling={!!activeCalls[r.id]} preview={messagePreview(r.lastMessage, body)} onOpen={onOpen} onMenu={onMenu} />;
          })}
          {!archived && archivedRooms.length > 0 ? (
            <button type="button" className="link" style={{ padding: '10px 16px', display: 'flex', gap: 8, alignItems: 'center' }} onClick={() => setArchived(true)}>
              Archived ({archivedRooms.length}) ›{archivedUnread > 0 ? <span className="badge">{archivedUnread}</span> : null}
            </button>
          ) : null}
          {list.length === 0 && !(archivedRooms.length && !archived) && !(q.trim().length >= 2 && (hits.length > 0 || searching)) ? (
            <div className="empty">{q ? 'No chats or messages match that.' : archived ? 'Nothing archived.' : 'No chats yet.'}</div>
          ) : null}
          {!archived && q.trim().length >= 2 && (hits.length > 0 || searching) ? (
            <section aria-label="Messages">
              <div className="group-title">Messages{searching && hits.length === 0 ? '…' : ''}</div>
              {hits.map((h) => {
                const s = snippet(h.text, q.trim());
                const room = rooms.find((r) => r.id === h.room.id);
                const title = room ? roomTitle(room, me.id) : h.room.name || 'Chat';
                const who = h.message.userId === me.id ? 'You' : (h.message.user?.displayName ?? room?.members.find((u) => u.id === h.message.userId)?.displayName ?? 'Someone');
                return (
                  <button key={h.message.id} type="button" className="row hit" onClick={() => { setJump({ roomId: h.room.id, id: h.message.id }); onOpen(h.room.id); }}>
                    <span className="main">
                      <span className="line1"><span className="name">{title}</span><span className="time">{listTime(h.message.createdAt)}</span></span>
                      <span className="line2"><span className="preview">{who}: {s.before}<mark>{s.match}</mark>{s.after}</span></span>
                    </span>
                  </button>
                );
              })}
            </section>
          ) : null}
        </div>
        <button type="button" className="fab" aria-label="New chat" onClick={() => setCreating(true)}><Icon name="add" /></button>
      </div>
      {creating ? <NewChat onClose={() => setCreating(false)} onOpen={(id) => { setCreating(false); onOpen(id); }} /> : null}
      {menuRoom ? (() => {
        const { room: r, x, y } = menuRoom;
        const muted = isMuted(r.mutedUntil);
        const guard = (p: Promise<unknown>): void => void p.catch((e: Error) => showToast(e.message || 'That did not work.'));
        return (
          <Pop x={x} y={y} onClose={closeMenu}>
            <MenuItem label="Open" onClick={() => onOpen(r.id)} />
            {muted ? <MenuItem label="Unmute" onClick={() => guard(setMuted(r.id, null))} /> : <>
              <MenuItem label="Mute for an hour" onClick={() => guard(setMuted(r.id, Date.now() + 3_600_000))} />
              <MenuItem label="Mute for 8 hours" onClick={() => guard(setMuted(r.id, Date.now() + 8 * 3_600_000))} />
              <MenuItem label="Mute until I turn it off" onClick={() => guard(setMuted(r.id, -1))} />
            </>}
            <MenuItem label={r.archived ? 'Unarchive' : 'Archive'} onClick={() => guard(archiveRoom(r.id, !r.archived))} />
            <hr />
            <MenuItem danger label={r.kind === 'group' ? 'Leave group' : 'Delete chat'} onClick={() => setGone(r)} />
          </Pop>
        );
      })() : null}
      {gone ? <Confirm danger title={gone.kind === 'group' ? `Leave ${roomTitle(gone, me.id)}?` : `Delete the chat with ${roomTitle(gone, me.id)}?`} yes={gone.kind === 'group' ? 'Leave' : 'Delete'} onYes={() => void (gone.kind === 'group' ? leaveRoom(gone.id) : deleteChat(gone.id)).catch((e: Error) => showToast(e.message))} onClose={() => setGone(null)} /> : null}
    </>
  );
}
