import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Avatar, Icon, SearchPill, Sheet, Toggle } from './kit';

/** Start a chat with someone you know, or make a group. Only people you are connected to are offered (the server never lists strangers). */
export function NewChat({ onClose, onOpen, startGroup = false }: { startGroup?: boolean; onClose: () => void; onOpen: (roomId: string) => void }) {
  const { users, contacts, rooms, me, openDm, createGroup, showToast } = useStore();
  const [group, setGroup] = useState(startGroup);
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [encrypted, setEncrypted] = useState(false);
  const [busy, setBusy] = useState(false);

  const people = useMemo(() => {
    const ids = new Set(contacts.contacts);
    // Everyone you share a chat with counts as someone you know, too.
    for (const r of rooms) for (const m of r.members) ids.add(m.id);
    ids.delete(me!.id);
    const needle = q.trim().toLowerCase();
    return [...ids].map((id) => users[id]).filter(Boolean).filter((u) => !needle || u!.displayName.toLowerCase().includes(needle) || u!.username.toLowerCase().includes(needle)).sort((a, b) => a!.displayName.localeCompare(b!.displayName));
  }, [contacts.contacts, rooms, users, me, q]);

  async function pick(id: string): Promise<void> {
    if (busy) return;
    if (group) {
      setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
      return;
    }
    setBusy(true);
    try {
      onOpen(await openDm(id));
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not open that chat.');
      setBusy(false);
    }
  }

  async function make(): Promise<void> {
    setBusy(true);
    try {
      onOpen(await createGroup(name, picked, encrypted));
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not make the group.');
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={group ? 'New group' : 'New chat'}
      onClose={onClose}
      actions={group ? <><button className="btn text" onClick={() => setGroup(false)}>Back</button><button className="btn" disabled={busy || !name.trim() || picked.length === 0} onClick={() => void make()}>Create</button></> : undefined}
    >
      {group ? (
        <>
          <input className="input" placeholder="Group name" aria-label="Group name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
          <Toggle title="End-to-end encrypted" checked={encrypted} onChange={setEncrypted} />
        </>
      ) : (
        <button type="button" className="menu-item" style={{ padding: 0 }} onClick={() => setGroup(true)}>
          <Icon name="groupAdd" />New group
        </button>
      )}
      <div style={{ margin: '10px 0 4px' }}><SearchPill hint="Search contacts" value={q} onChange={setQ} /></div>
      <div style={{ marginTop: 8 }}>
        {people.map((u) => (
          <button key={u!.id} type="button" className="member" role={group ? 'checkbox' : undefined} aria-checked={group ? picked.includes(u!.id) : undefined} onClick={() => void pick(u!.id)}>
            <Avatar user={u} size={40} dot />
            <span className="grow"><b>{u!.displayName}</b><small>@{u!.username}</small></span>
            {group ? <i className="check" /> : null}
          </button>
        ))}
        {people.length === 0 ? <p className="empty">Nobody here yet.</p> : null}
      </div>
    </Sheet>
  );
}
