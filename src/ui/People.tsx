import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { doing as busyWith } from '../lib/sending';
import type { LookupResult, User } from '../lib/types';
import { presenceOf, type Presence } from '../lib/format';
import { STORED } from '../lib/storedNames';
import { HomeHead, type Tab } from './Home';
import { Avatar, Confirm, Icon, MenuItem, Pop, Sheet } from './kit';

const FOLDS = `${STORED}.contactFolds`;
const SECTIONS: [Presence, string][] = [['online', 'Available'], ['busy', 'Busy'], ['away', 'Away'], ['offline', 'Offline']];

/** Contacts by presence in sections that fold, requests to answer, and your friend code. */
export function People({ onOpenChat, onTab }: { onOpenChat: (roomId: string) => void; onTab: (t: Tab) => void }) {
  const { contacts, users, me, rooms, typing, sending, activeCalls, openDm, acceptContact, removeContact, loadContacts, showToast } = useStore();
  const [q, setQ] = useState('');
  const [remove, setRemove] = useState<User | null>(null);
  const [menu, setMenu] = useState<{ u: User; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [mine, setMine] = useState('');
  const [folds, setFolds] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(FOLDS) ?? '{}') as Record<string, boolean>; } catch { return {}; } });
  useEffect(() => void loadContacts(), [loadContacts]);
  useEffect(() => { void api.friendCode().then((c) => setMine(c.display)).catch(() => undefined); }, []);
  const fold = (k: string): void => { const next = { ...folds, [k]: !folds[k] }; setFolds(next); try { localStorage.setItem(FOLDS, JSON.stringify(next)); } catch { /* not kept */ } };

  const needle = q.trim().toLowerCase();
  const match = (u: User): boolean => !needle || u.displayName.toLowerCase().includes(needle) || u.username.toLowerCase().includes(needle);
  const known = contacts.contacts.map((id) => users[id]).filter((u): u is User => !!u && u.id !== me?.id && match(u)).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const said = (p: Promise<unknown>): void => void p.catch((e: Error) => showToast(e.message || 'That did not work.'));
  const open = (u: User): void => said(openDm(u.id).then(onOpenChat));
  const doing = (u: User): string => {
    const dm = rooms.find((r) => r.kind === 'dm' && r.members.some((m) => m.id === u.id));
    const sent = dm && sending[dm.id]?.[u.id];
    if (sent) return `${busyWith(sent.what)}…`;
    if (dm && (typing[dm.id]?.[u.id] ?? 0) > Date.now()) return 'writing…';
    return Object.values(activeCalls).some((c) => c.participants.includes(u.id)) ? 'in a call' : u.statusMessage;
  };
  const title = (key: string, label: string, n: number): React.ReactNode => <button type="button" className="section-title fold" aria-expanded={!folds[key]} onClick={() => fold(key)}>{label}<small>({n})</small></button>;

  return (
    <>
      <HomeHead tab="people" onTab={onTab} onOpen={onOpenChat} search={<div className="search"><input type="search" placeholder="Search contacts" aria-label="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></div>} />
      <div className="scroll page" style={{ paddingBottom: 12 }}>
        {SECTIONS.map(([p, label]) => {
          const list = known.filter((u) => presenceOf(u) === p);
          return list.length ? (
            <section key={p}>
              {title(p, label, list.length)}
              {folds[p] ? null : list.map((u) => (
                <button type="button" className="row buddy" key={u.id} onClick={() => open(u)} onContextMenu={(e) => { e.preventDefault(); setMenu({ u, x: e.clientX, y: e.clientY }); }}>
                  <span className="square" data-presence={p} /><span>{u.displayName}</span><span className="line2 preview" style={{ flex: 1 }}>{doing(u)}</span>
                </button>
              ))}
            </section>
          ) : null;
        })}
        {contacts.incoming.length + contacts.outgoing.length > 0 ? (
          <section>
            {title('requests', 'Requests', contacts.incoming.length + contacts.outgoing.length)}
            {folds.requests ? null : <>
              {contacts.incoming.map((u) => <div className="row buddy" key={u.id}><span className="main">{u.displayName}</span><button className="btn" onClick={() => said(acceptContact(u.id))}>Accept</button><button className="btn text" onClick={() => said(removeContact(u.id))}>Ignore</button></div>)}
              {contacts.outgoing.map((u) => <div className="row buddy" key={u.id}><span className="main">{u.displayName}</span><button className="btn text" onClick={() => said(removeContact(u.id))}>Cancel</button></div>)}
            </>}
          </section>
        ) : null}
        {known.length === 0 && contacts.incoming.length === 0 ? <div className="empty">{needle ? 'Nobody by that name.' : 'No contacts yet.'}</div> : null}
        {mine ? (
          <div style={{ padding: '14px 16px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <span style={{ color: 'var(--h-section)' }}>My friend code</span><b style={{ fontWeight: 400 }}>{mine}</b>
            <button type="button" className="link" onClick={() => void navigator.clipboard?.writeText(mine).then(() => showToast('Copied'))}>Copy</button>
            <button type="button" className="link" onClick={() => said(api.newFriendCode().then((c) => setMine(c.display)))}>New code</button>
          </div>
        ) : null}
      </div>
      {menu ? <Pop x={menu.x} y={menu.y} onClose={closeMenu}><MenuItem label="Open chat" onClick={() => open(menu.u)} /><MenuItem label="Block" onClick={() => said(api.block(menu.u.id).then(() => loadContacts()))} /><hr /><MenuItem danger label="Remove contact" onClick={() => setRemove(menu.u)} /></Pop> : null}
      {remove ? <Confirm title={`Remove ${remove.displayName}?`} yes="Remove" danger onYes={() => said(removeContact(remove.id))} onClose={() => setRemove(null)} /> : null}
    </>
  );
}

export function AddPerson({ onClose }: { onClose: () => void }) {
  const { addContact, showToast } = useStore();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<LookupResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function look(): Promise<void> {
    setBusy(true);
    try {
      setFound(await api.lookup(query.trim()));
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not look that up.');
    } finally {
      setBusy(false);
    }
  }

  async function add(): Promise<void> {
    if (!found?.user) return;
    try {
      await addContact(found.user.username);
      showToast('Request sent');
      onClose();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not send the request.');
    }
  }

  return (
    <Sheet title="Add a contact" center onClose={onClose}>
      <form className="lookup" onSubmit={(e) => { e.preventDefault(); void look(); }}>
        <input className="input" placeholder="Username or friend code" aria-label="Username or friend code" value={query} onChange={(e) => { setQuery(e.target.value); setFound(null); }} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
        <button className="btn" type="submit" disabled={busy || !query.trim()}>Find</button>
      </form>
      {found ? (
        found.user ? (
          <div className="row" style={{ padding: '12px 0' }}>
            <Avatar user={found.user} />
            <span className="main"><span className="name">{found.user.displayName}</span><span className="line2">@{found.user.username}</span></span>
            {found.relation === 'none' ? <button className="btn" onClick={() => void add()}><Icon name="personAdd" />Add</button> : <span className="line2">{found.relation === 'contact' ? 'Already a contact' : found.relation === 'outgoing' ? 'Request sent' : found.relation === 'incoming' ? 'Wants to add you' : 'Blocked'}</span>}
          </div>
        ) : <p className="error-text">No one found with that.</p>
      ) : null}
    </Sheet>
  );
}
