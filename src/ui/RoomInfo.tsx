import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { presenceOf, roomPeer, roomPresence, roomTitle, STATUS_WORDS } from '../lib/format';
import { isMuted } from '../lib/mute';
import { useStore } from '../lib/store';
import { STORED } from '../lib/storedNames';
import type { Room, User } from '../lib/types';
import { Avatar, Confirm, MenuItem, Pop, Sheet } from './kit';

const FOLD = `${STORED}.groupOfflineFolded`;
const RANK = { online: 0, busy: 1, away: 2, offline: 3 } as const;
const NOTIFY: ['all' | 'mentions' | 'none', string, string][] = [['all', 'All', 'Every message'], ['mentions', 'Mentions', 'Only when someone names me'], ['none', 'Nothing', 'Nothing at all']];
const HOUR = 3_600_000;

/**
 * Chat details, laid out as in the other apps: the picture on the sky, who is in it (online first, the rest under a fold), adding people (anyone
 * in the group can add their own contacts), removing people (only whoever made it), then the chat's own settings. A direct chat has the person.
 */
export function RoomInfo({ room, onClose, onLeft, onShared }: { room: Room; onClose: () => void; onLeft: () => void; onShared: () => void }) {
  const { me, users, contacts, renameRoom, addMembers, removeMember, leaveRoom, archiveRoom, setRoomAvatar, setMuted, setNotifyLevel, setOwner, loadContacts, showToast } = useStore();
  const meId = me!.id;
  const isGroup = room.kind === 'group';
  const maker = room.createdBy === meId;
  const muted = isMuted(room.mutedUntil);
  const mutedFor = !muted ? 'Off' : room.mutedUntil === -1 ? 'Until I turn it off' : `Until ${new Date(room.mutedUntil!).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
  const peer = roomPeer(room, meId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.name);
  const [adding, setAdding] = useState(false);
  const [leave, setLeave] = useState(false);
  const [removing, setRemoving] = useState<User | null>(null);
  const [owning, setOwning] = useState<User | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [menu, setMenu] = useState<{ what: 'picture' | 'mute' | 'notify'; x: number; y: number } | null>(null);
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(FOLD) === '1'; } catch { return false; } });
  const pic = useRef<HTMLInputElement>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const other = isGroup ? undefined : peer?.id;
  useEffect(() => { if (other) void api.blocks().then((r) => setBlocked(r.blocked.some((u) => u.id === other))).catch(() => undefined); }, [other]);

  const guard = (p: Promise<unknown>): void => void p.catch((e: Error) => showToast(e.message || 'That did not work.'));
  const open = (what: 'picture' | 'mute' | 'notify') => (e: React.MouseEvent): void => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ what, x: r.left + 16, y: r.bottom - 4 }); };
  const fold = (): void => { setFolded(!folded); try { localStorage.setItem(FOLD, folded ? '0' : '1'); } catch { /* not kept */ } };
  const row = (title: string, onClick: (e: React.MouseEvent) => void, value?: string, danger = false): ReactNode => (
    <button type="button" className={`setting${danger ? ' danger' : ''}`} onClick={onClick}><span className="main">{title}{value ? <small>{value}</small> : null}</span></button>
  );

  const known = room.members.map((m) => users[m.id] ?? m).sort((a, b) => RANK[presenceOf(a)] - RANK[presenceOf(b)]);
  const online = known.filter((m) => presenceOf(m) !== 'offline');
  const offline = known.filter((m) => presenceOf(m) === 'offline');
  const member = (m: User): ReactNode => (
    <div key={m.id} className="member">
      <Avatar user={m} size={40} dot />
      <span className="grow"><b>{m.displayName}{m.id === meId ? ' (you)' : ''}{m.id === room.createdBy ? ' · maker' : ''}</b><small>{m.statusMessage || STATUS_WORDS[presenceOf(m)]}</small></span>
      {maker && m.id !== meId ? <><button type="button" className="word" onClick={() => setOwning(m)}>Make maker</button><button type="button" className="word danger" aria-label={`Remove ${m.displayName}`} onClick={() => setRemoving(m)}>Remove</button></> : null}
    </div>
  );

  return (
    <Sheet onClose={onClose} label={`${roomTitle(room, meId)}, details`}>
      <div className="room-head">
        <Avatar user={peer} name={roomTitle(room, meId)} src={isGroup ? room.avatar : undefined} color={isGroup ? '#6b8e23' : undefined} size={78} presence={roomPresence(room, meId)} />
        <div className="grow">
          <b>{roomTitle(room, meId)}</b>
          {isGroup ? (room.topic ? <small>Topic: {room.topic}</small> : null) : peer?.statusMessage ? <small>{peer.statusMessage}</small> : null}
          {isGroup ? <span className="pills"><button type="button" className="btn text" onClick={open('picture')}>Change picture</button><button type="button" className="btn text" onClick={() => { setName(room.name); setEditing(true); }}>Edit</button></span> : null}
        </div>
      </div>
      {isGroup ? (
        <>
          <input ref={pic} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) guard(setRoomAvatar(room.id, f)); e.target.value = ''; }} />
          <div className="group-title">{room.members.length} members</div>
          {online.map(member)}
          {offline.length ? <button type="button" className="section-title fold" aria-expanded={!folded} onClick={fold}>Offline<small>({offline.length})</small></button> : null}
          {folded ? null : offline.map(member)}
          <button type="button" className="add-people" onClick={() => setAdding(true)}>+ Add people</button>
        </>
      ) : null}
      {row('Shared media, files, voice', onShared)}
      {row('Mute this chat', (e) => (muted ? guard(setMuted(room.id, null)) : open('mute')(e)), mutedFor)}
      {row('Notify me', open('notify'), NOTIFY.find(([v]) => v === (room.notifyLevel ?? 'all'))?.[1])}
      <label className="setting">
        <span className="main">End-to-end encrypted</span>
        <input type="checkbox" role="switch" className="switch" aria-label="End-to-end encrypted" checked={room.encrypted} onChange={(e) => { const on = e.target.checked; guard(useStore.getState().setupE2ee(true).then(() => api.setEncrypted(room.id, on))); }} />
      </label>
      {row(room.archived ? 'Move out of the archive' : 'Archive this chat', () => { guard(archiveRoom(room.id, !room.archived)); onClose(); })}
      {isGroup ? row('Leave group', () => setLeave(true), undefined, true)
        : other ? row(blocked ? 'Unblock' : 'Block', () => guard((blocked ? api.unblock(other) : api.block(other)).then(() => { setBlocked(!blocked); return loadContacts(); })), undefined, !blocked) : null}

      {menu ? (
        <Pop x={menu.x} y={menu.y} onClose={closeMenu}>
          {menu.what === 'picture' ? <>
            <MenuItem label="Choose a picture" onClick={() => pic.current?.click()} />
            {room.avatar ? <MenuItem label="Remove the picture" onClick={() => guard(setRoomAvatar(room.id, null))} /> : null}
          </> : menu.what === 'mute' ? ([['1 hour', HOUR], ['8 hours', 8 * HOUR], ['1 week', 168 * HOUR], ['Until I turn it off', -1]] as const).map(([label, span]) => (
            <MenuItem key={label} label={label} onClick={() => guard(setMuted(room.id, span < 0 ? -1 : Date.now() + span))} />
          )) : NOTIFY.map(([v, , label]) => <MenuItem key={v} label={label} checked={v === (room.notifyLevel ?? 'all')} onClick={() => guard(setNotifyLevel(room.id, v))} />)}
        </Pop>
      ) : null}
      {editing ? (
        <Sheet title="Edit group" center onClose={() => setEditing(false)} actions={<><button className="btn text" onClick={() => setEditing(false)}>Cancel</button><button className="btn" disabled={!name.trim()} onClick={() => { setEditing(false); if (name.trim() !== room.name) guard(renameRoom(room.id, name)); }}>Save</button></>}>
          <input className="input" placeholder="Group name" aria-label="Group name" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
        </Sheet>
      ) : null}
      {adding ? <AddPeople room={room} onClose={() => setAdding(false)} onAdd={(ids) => { guard(addMembers(room.id, ids)); setAdding(false); }} contacts={contacts.contacts} users={users} meId={meId} /> : null}
      {removing ? <Confirm title={`Remove ${removing.displayName}?`} yes="Remove" danger onYes={() => guard(removeMember(room.id, removing.id))} onClose={() => setRemoving(null)} /> : null}
      {owning ? <Confirm title={`Make ${owning.displayName} the maker?`} yes="Make maker" onYes={() => guard(setOwner(room.id, owning.id))} onClose={() => setOwning(null)} /> : null}
      {leave ? <Confirm title="Leave this group?" yes="Leave" danger onYes={() => { void leaveRoom(room.id).then(onLeft).catch((e: Error) => showToast(e.message)); }} onClose={() => setLeave(false)} /> : null}
    </Sheet>
  );
}

function AddPeople({ room, contacts, users, meId, onAdd, onClose }: { room: Room; contacts: string[]; users: Record<string, User>; meId: string; onAdd: (ids: string[]) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const inRoom = new Set(room.members.map((m) => m.id));
  const candidates = contacts.map((id) => users[id]).filter((u): u is User => !!u && u.id !== meId && !inRoom.has(u.id));
  return (
    <Sheet title="Add people" center onClose={onClose} actions={<><button className="btn text" onClick={onClose}>Cancel</button><button className="btn" disabled={!picked.length} onClick={() => onAdd(picked)}>{picked.length ? `Add ${picked.length}` : 'Add'}</button></>}>
      {candidates.length === 0 ? <p className="empty">Everyone you know is already here.</p> : null}
      {candidates.map((u) => (
        <button key={u.id} type="button" className="member" role="checkbox" aria-checked={picked.includes(u.id)} onClick={() => setPicked((p) => (p.includes(u.id) ? p.filter((x) => x !== u.id) : [...p, u.id]))}>
          <Avatar user={u} size={40} dot /><span className="grow"><b>{u.displayName}</b><small>@{u.username}</small></span>
          <i className="check" />
        </button>
      ))}
    </Sheet>
  );
}
