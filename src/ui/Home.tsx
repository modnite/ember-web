import { useCallback, useState, type ReactNode } from 'react';
import { presenceOf, STATUS_WORDS } from '../lib/format';
import { toggleFullscreen } from '../lib/fullscreen';
import { useStore } from '../lib/store';
import { Avatar, IconButton, MenuItem, Pop } from './kit';
import { AddPerson } from './People';
import { NewChat } from './NewChat';
import { NameDialog, showSettings } from './Settings';

export type Tab = 'chats' | 'people' | 'settings';
const TABS: [Tab, string][] = [['chats', 'Chats'], ['people', 'Contacts'], ['settings', 'Settings']];

/** The top of the list on every tab: you and your status, the search box (or what a tab puts there) and the tabs, on the sky. */
export function HomeHead({ tab, onTab, onOpen, search }: { tab: Tab; onTab: (t: Tab) => void; onOpen: (roomId: string) => void; search?: ReactNode }) {
  const me = useStore((s) => s.me)!;
  const requests = useStore((s) => s.contacts.incoming.length);
  const { setStatus, updateProfile, signOut } = useStore.getState();
  const [status, setStatusMenu] = useState<{ x: number; y: number } | null>(null);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<'name' | 'add' | 'group' | null>(null);
  const under = (e: React.MouseEvent): { x: number; y: number } => { const r = e.currentTarget.getBoundingClientRect(); return { x: r.left, y: r.bottom + 4 }; };
  const closeStatus = useCallback(() => setStatusMenu(null), []);
  const closeMore = useCallback(() => setMore(null), []);
  return (
    <header className="home-head">
      <div className="home-me">
        <button type="button" aria-label="Name and message" onClick={() => setDialog('name')}><Avatar user={me} size={58} dot /></button>
        <div className="words">
          <button type="button" className="caret" aria-label={`Status: ${STATUS_WORDS[me.status] ?? 'Available'}`} aria-haspopup="menu" onClick={(e) => setStatusMenu(under(e))}>
            <span className="me-name">{me.displayName}</span><span className="me-state">({STATUS_WORDS[me.status] ?? 'Available'})</span>
          </button>
          <button type="button" className="caret me-says" onClick={() => setDialog('name')}><span>{me.statusMessage || 'Share a quick message'}</span></button>
        </div>
      </div>
      <div className="home-tools">
        {search ?? <span style={{ flex: 1 }} />}
        <IconButton icon="personAdd" label="Add a contact" onClick={() => setDialog('add')} />
        <IconButton icon="groupAdd" label="New group" onClick={() => setDialog('group')} />
        <IconButton icon="menu" label="Menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.right - 190, y: r.bottom + 4 }); }} />
      </div>
      <nav className="pill-tabs" aria-label="Sections">
        {TABS.map(([t, label]) => <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => onTab(t)}>{label}{t === 'people' && requests > 0 ? <span className="badge">{requests}</span> : null}</button>)}
      </nav>
      {status ? (
        <Pop {...status} onClose={closeStatus}>
          {(['online', 'busy', 'away', 'invisible'] as const).map((s) => <MenuItem key={s} label={STATUS_WORDS[s]!} checked={me.status === s} onClick={() => setStatus(s)}><span className="square" data-presence={presenceOf({ status: s })} /></MenuItem>)}
        </Pop>
      ) : null}
      {more ? (
        <Pop {...more} onClose={closeMore}>
          <MenuItem label="Appearance" onClick={() => { onTab('settings'); showSettings('appearance'); }} />
          <MenuItem label="About" onClick={() => { onTab('settings'); showSettings('about'); }} />
          {/* On a computer it is a button in the list window's title bar. */}
          {!window.matchMedia('(min-width: 900px)').matches && document.fullscreenEnabled ? <MenuItem label={document.fullscreenElement ? 'Leave full screen' : 'Full screen'} onClick={toggleFullscreen} /> : null}
          <hr />
          <MenuItem label="Sign out" onClick={() => void signOut()} />
        </Pop>
      ) : null}
      {dialog === 'name' ? <NameDialog me={me} onSave={async (n, s) => { await updateProfile({ displayName: n, statusMessage: s }); setDialog(null); }} onClose={() => setDialog(null)} /> : null}
      {dialog === 'add' ? <AddPerson onClose={() => setDialog(null)} /> : null}
      {dialog === 'group' ? <NewChat startGroup onClose={() => setDialog(null)} onOpen={(id) => { setDialog(null); onOpen(id); }} /> : null}
    </header>
  );
}
