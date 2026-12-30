import { PackSettings } from './StickerPicker';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { usePrefs, type Prefs } from '../lib/prefs';
import { NotificationSettings } from './NotificationSettings';
import { useStore } from '../lib/store';
import type { TwoStepStatus, User } from '../lib/types';
import { isIOS, isStandalone } from '../lib/viewport';
import { canInstall, promptInstall } from '../lib/install';
import { desktopChangeServer, isDesktop } from '../lib/desktop';
import { AppearanceRows } from './Appearance';
import { BackupRows } from './Backup';
import { backupPasswordChanged } from '../lib/backupSync';
import { SoundRows } from './SoundSettings';
import { AboutDialog } from './About';
import { Avatar, Sheet, Toggle } from './kit';
import { HomeHead, type Tab } from './Home';

declare const __APP_VERSION__: string;

/** Scrolls to a part of the settings, once the page is there. */
export function showSettings(part: 'appearance' | 'about', tries = 30): void {
  const at = document.getElementById(`settings-${part}`);
  if (at) at.scrollIntoView({ block: 'start' });
  else if (tries > 0) window.requestAnimationFrame(() => showSettings(part, tries - 1));
}

function Group({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return <section id={id}><div className="group-title">{title}</div>{children}</section>;
}

function Action({ title, sub, onClick, danger }: { title: string; sub?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" className="setting" onClick={onClick} style={danger ? { color: 'var(--error)' } : undefined}>
      <span className="main">{title}{sub ? <small>{sub}</small> : null}</span>
    </button>
  );
}

export function Settings({ onTab, onOpen }: { onTab: (t: Tab) => void; onOpen: (roomId: string) => void }) {
  const { me, info, e2ee, signOut, updateProfile, setAvatar, setupE2ee, showToast } = useStore();
  const prefs = usePrefs();
  const [dialog, setDialog] = useState<'name' | 'password' | 'username' | 'twostep' | 'blocked' | 'pins' | 'invite' | 'stickers' | 'ios' | 'about' | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const ios = isIOS();
  const installed = isStandalone();
  const desktop = isDesktop();

  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]): void => prefs.set({ [k]: v } as Partial<Prefs>);
  const Seg = <T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) => (
    <span className="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{t}</button>)}</span>
  );

  return (
    <>
      <HomeHead tab="settings" onTab={onTab} onOpen={onOpen} />
      <div className="scroll page" style={{ paddingBottom: 24 }}>
        <div className="profile">
          <button type="button" aria-label="Change your picture" onClick={() => picker.current?.click()}><Avatar user={me} size={72} dot /></button>
          <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void setAvatar(f).catch((er: Error) => showToast(er.message)); e.target.value = ''; }} />
          <div style={{ minWidth: 0 }}>
            <h2>{me?.displayName}</h2>
            <p>@{me?.username}</p>
            {me?.avatar ? <button className="btn text" style={{ padding: 0, minHeight: 32 }} onClick={() => void setAvatar(null)}>Remove picture</button> : null}
          </div>
        </div>
        <Action title="Name and message" sub={me?.statusMessage || me?.displayName} onClick={() => setDialog('name')} />

        <div className="settings-cols">
        <Group title="Notifications and sounds">
          {desktop
            ? <><Toggle title="Desktop alerts" checked={prefs.desktopAlerts} onChange={(v) => set('desktopAlerts', v)} /><Toggle title="Chats in their own windows" checked={prefs.desktopChatWindows} onChange={(v) => set('desktopChatWindows', v)} /></>
            : <NotificationSettings installed={installed} ios={ios} onError={showToast} />
          }
          <Toggle title="Show message text" checked={prefs.showText} onChange={(v) => set('showText', v)} />
          <Toggle title="Low battery in calls" checked={prefs.lowBatteryNotes} onChange={(v) => set('lowBatteryNotes', v)} />
          <Toggle title="Sounds in chats and calls" checked={prefs.sounds} onChange={(v) => set('sounds', v)} />
          <SoundRows />
          {ios && !installed ? <Action title="Add Hearth Live Messenger to your Home Screen" onClick={() => setDialog('ios')} /> : null}
          {canInstall() ? <Action title="Install Hearth Live Messenger" onClick={() => void promptInstall()} /> : null}
        </Group>

        <Group title="Appearance" id="settings-appearance">
          <AppearanceRows />
          <Action title="Reset to Hearth defaults" onClick={() => prefs.set({ theme: 'system', accent: '', wallpaper: 'default', doodles: true, wallpaperDim: 0, compact: false })} />
        </Group>

        <Group title="Chats">
          <Toggle title="Send photos and videos in HD" checked={prefs.sendHd} onChange={(v) => set('sendHd', v)} />
          <Toggle title="Nudge button" checked={prefs.nudgeButton} onChange={(v) => set('nudgeButton', v)} />
          {me && me.voiceNotesOffSince !== undefined ? <Toggle title="Voice notes" checked={!me.voiceNotesOffSince} onChange={(v) => void updateProfile({ voiceNotes: v }).catch((e: Error) => showToast(e.message))} /> : null}
          <Toggle title="Read messages aloud" checked={prefs.readAloud} onChange={(v) => set('readAloud', v)} />
          {prefs.readAloud ? (
            <div className="setting">
              <span className="main">Reading voice</span>
              {(['Sam', 'Mary', 'Mike'] as const).map((voice) => (
                <button
                  key={voice}
                  type="button"
                  className={prefs.speechVoice === voice ? 'btn' : 'btn text'}
                  aria-pressed={prefs.speechVoice === voice}
                  onClick={() => set('speechVoice', voice)}
                >
                  {voice}
                </button>
              ))}
            </div>
          ) : null}
          <Action title="Stickers" onClick={() => setDialog('stickers')} />
          <Toggle title="Enter sends" checked={prefs.enterSends} onChange={(v) => set('enterSends', v)} />
          <Toggle title="Check spelling" checked={prefs.spellcheck} onChange={(v) => set('spellcheck', v)} />
        </Group>

        <Group title="Calls">
          <Toggle title="Mirror my own picture" checked={prefs.mirrorSelf} onChange={(v) => set('mirrorSelf', v)} />
          <div className="setting"><span className="main">Flip front camera</span><Seg label="Flip front camera" value={prefs.flipFront} options={[['auto', 'Auto'], ['on', 'On'], ['off', 'Off']]} onChange={(v) => set('flipFront', v)} /></div>
        </Group>

        <Group title="Account and security">
          <div className="setting">
            <span className="main">End-to-end encryption<small>{e2ee.status === 'ready' ? 'On' : e2ee.status === 'waiting' ? 'Waiting for approval' : 'Off'}</small></span>
            {e2ee.status !== 'ready' ? <button className="btn tonal" disabled={e2ee.busy} onClick={() => void setupE2ee(e2ee.status !== 'waiting')}>{e2ee.status === 'waiting' ? 'Check' : 'Set up'}</button> : null}
          </div>
          {info?.features?.twoStep !== false ? <Action title="Two-step sign-in" onClick={() => setDialog('twostep')} /> : null}
          <Action title="Username" sub={`@${me?.username}`} onClick={() => setDialog('username')} />
          <Action title="Change password" onClick={() => setDialog('password')} />
          <Action title="Blocked people" onClick={() => setDialog('blocked')} />
          <Action title="Pinned history" sub="Clear" onClick={() => setDialog('pins')} />
          <Action title="Invite someone" onClick={() => setDialog('invite')} />
        </Group>

        <Group title="Backup">
          <BackupRows />
        </Group>

        <Group title="About" id="settings-about">
          {desktop ? <Action title="Server" sub={location.host} onClick={desktopChangeServer} /> : null}
          <Toggle title="Send crash reports" checked={prefs.crashReports} onChange={(v) => set('crashReports', v)} />
          <Action title="About Hearth Live Messenger" sub={`${__APP_VERSION__}${info?.version ? `, server ${info.version}` : ''}`} onClick={() => setDialog('about')} />
          <Action title="Sign out" danger onClick={() => void signOut()} />
        </Group>
        </div>
      </div>

      {dialog === 'name' && me ? <NameDialog me={me} onSave={async (n, s) => { await updateProfile({ displayName: n, statusMessage: s }); setDialog(null); }} onClose={() => setDialog(null)} /> : null}
      {dialog === 'stickers' ? <Sheet title="Stickers" onClose={() => setDialog(null)}><PackSettings /></Sheet> : null}
      {dialog === 'invite' ? <InviteDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'pins' ? (
        <Sheet center title="Clear pinned history in every chat?" onClose={() => setDialog(null)} actions={<><button className="btn text" onClick={() => setDialog(null)}>Cancel</button><button className="btn danger" onClick={() => { setDialog(null); void api.forgetAllPins().then(() => showToast('Pinned history cleared.'), (e: Error) => showToast(e.message)); }}>Clear</button></>}>{null}</Sheet>
      ) : null}
      {dialog === 'password' ? <PasswordDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'username' ? <UsernameDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'twostep' ? <TwoStepDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'blocked' ? <BlockedDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'about' ? <AboutDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'ios' ? (
        <Sheet title="Add to Home Screen" onClose={() => setDialog(null)} actions={<button className="btn" onClick={() => setDialog(null)}>Got it</button>}>
          <ol style={{ paddingLeft: 20, margin: 0, lineHeight: 1.8 }}>
            <li>Open this page in Safari.</li>
            <li>Tap the Share button (the square with an arrow).</li>
            <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            <li>Open Hearth Live Messenger from the Home Screen and turn on notifications here.</li>
          </ol>
        </Sheet>
      ) : null}
    </>
  );
}

function useAction(): [boolean, string, (job: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return [busy, error, async (job) => { setBusy(true); setError(''); try { await job(); } catch (e) { setError(e instanceof Error ? e.message : 'That did not work.'); } finally { setBusy(false); } }];
}

export function NameDialog({ me, onSave, onClose }: { me: User; onSave: (name: string, status: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(me.displayName);
  const [status, setStatus] = useState(me.statusMessage);
  const [busy, error, run] = useAction();
  return (
    <Sheet title="Name and message" center onClose={onClose} actions={<><button className="btn text" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !name.trim()} onClick={() => void run(() => onSave(name.trim(), status.trim()))}>Save</button></>}>
      <label className="field-label" htmlFor="n">Name</label>
      <input id="n" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      <label className="field-label" htmlFor="s">Message</label>
      <input id="s" className="input" value={status} maxLength={120} onChange={(e) => setStatus(e.target.value)} />
      {error ? <p className="error-text" role="alert">{error}</p> : null}
    </Sheet>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const { showToast } = useStore();
  useEffect(() => { void api.createInvite().then((r) => setCode(r.code), (e: Error) => setError(e.message)); }, []);
  const copy = (): void => { void navigator.clipboard.writeText(code).then(() => { showToast('Copied.'); onClose(); }, () => undefined); };
  return (
    <Sheet center title="Invite code" onClose={onClose} actions={<><button className="btn text" onClick={onClose}>Close</button><button className="btn" disabled={!code} onClick={copy}>Copy</button></>}>
      {error ? <p className="error-text" role="alert">{error}</p> : <p className="big-code">{code || '…'}</p>}
    </Sheet>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, error, run] = useAction();
  const { showToast } = useStore();
  return (
    <Sheet center title="Change password" onClose={onClose} actions={<><button className="btn text" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !cur || next.length < 8} onClick={() => void run(async () => { await api.changePassword(cur, next); void backupPasswordChanged(next); showToast('Password changed'); onClose(); })}>Change</button></>}>
      <label className="field-label" htmlFor="cp">Current password</label>
      <input id="cp" className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
      <label className="field-label" htmlFor="np2">New password (8 or more characters)</label>
      <input id="np2" className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      {error ? <p className="error-text" role="alert">{error}</p> : null}
    </Sheet>
  );
}

function UsernameDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [busy, error, run] = useAction();
  const { showToast } = useStore();
  return (
    <Sheet center title="Change username" onClose={onClose} actions={<><button className="btn text" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !name.trim() || !pw} onClick={() => void run(async () => { const { user } = await api.changeUsername(name.trim(), pw); useStore.setState({ me: user }); showToast('Username changed'); onClose(); })}>Change</button></>}>
      <label className="field-label" htmlFor="un">New username</label>
      <input id="un" className="input" value={name} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
      <label className="field-label" htmlFor="up">Your password</label>
      <input id="up" className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      {error ? <p className="error-text" role="alert">{error}</p> : null}
    </Sheet>
  );
}

function TwoStepDialog({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<TwoStepStatus | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [busy, error, run] = useAction();
  useEffect(() => { void api.twoStep().then(setStatus).catch(() => undefined); }, []);
  return (
    <Sheet center title="Two-step sign-in" onClose={onClose} actions={<button className="btn" onClick={onClose}>Done</button>}>
      {recovery ? (
        <>
          <p>Two-step sign-in is on. Keep these recovery codes somewhere safe. Each works once if you lose your authenticator.</p>
          <pre style={{ background: 'var(--container-high)', padding: 12, borderRadius: 12, userSelect: 'all', fontSize: 15 }}>{recovery.join('\n')}</pre>
        </>
      ) : status?.enabled ? (
        <>
          <p>Two-step sign-in is on ({status.recoveryLeft} recovery codes left). To switch it off, enter your password and a current code.</p>
          <input className="input" type="password" placeholder="Password" aria-label="Password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input className="input" style={{ marginTop: 8 }} placeholder="Code" aria-label="Code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn danger" disabled={busy || !pw || !code} onClick={() => void run(async () => { await api.twoStepDisable(pw, code.trim()); setStatus({ enabled: false, recoveryLeft: 0 }); setPw(''); setCode(''); })}>Switch off</button>
        </>
      ) : setup ? (
        <>
          <p>Add this account to your authenticator app. On a phone, <a href={setup.uri}>tap here to open it</a>; otherwise type this key in:</p>
          <pre style={{ background: 'var(--container-high)', padding: 12, borderRadius: 12, userSelect: 'all', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{setup.secret}</pre>
          <label className="field-label" htmlFor="tc">Then enter the 6-digit code it shows</label>
          <input id="tc" className="input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn" style={{ marginTop: 12 }} disabled={busy || code.trim().length < 6} onClick={() => void run(async () => { const r = await api.twoStepEnable(code.trim()); setRecovery(r.recovery); setSetup(null); })}>Turn on</button>
        </>
      ) : (
        <>
          <button className="btn" disabled={busy} onClick={() => void run(async () => setSetup(await api.twoStepSetup()))}>Set up</button>
        </>
      )}
      {error ? <p className="error-text" role="alert">{error}</p> : null}
    </Sheet>
  );
}

function BlockedDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<User[] | null>(null);
  const load = (): void => void api.blocks().then((r) => setList(r.blocked)).catch(() => setList([]));
  useEffect(load, []);
  return (
    <Sheet center title="Blocked people" onClose={onClose} actions={<button className="btn" onClick={onClose}>Done</button>}>
      {list?.length === 0 ? <p className="empty">Nobody is blocked.</p> : null}
      {list?.map((u) => (
        <div key={u.id} className="check-row"><Avatar user={u} size={40} /><span style={{ flex: 1 }}>{u.displayName}</span><button className="btn tonal" onClick={() => void api.unblock(u.id).then(load)}>Unblock</button></div>
      ))}
    </Sheet>
  );
}
