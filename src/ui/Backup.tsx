import { useState } from 'react';
import { NeedsPassword } from '../lib/backupFormat';
import { backUpNow, keepInSync, restoreWith, startFresh, useBackup } from '../lib/backupSync';
import { listTime } from '../lib/format';
import { useStore } from '../lib/store';
import { Sheet, Toggle } from './kit';

/** Asked when the account's backup was made under a password from before. Nothing is written until it is answered, so that backup is safe. */
export function EarlierPassword() {
  const wanted = useBackup((s) => s.now === 'needsPassword');
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!wanted && !open) return null;
  const done = (): void => { setOpen(false); setBusy(false); setError(''); setPassword(''); };
  const restore = async (): Promise<void> => {
    setBusy(true); setOpen(true); setError('');
    try { await restoreWith(password); done(); } catch (e) { setBusy(false); setError(e instanceof NeedsPassword ? "That password doesn't open this backup." : (e as Error).message); }
  };
  return (
    <Sheet center title="Restore your backup" onClose={() => { done(); useBackup.setState({ now: 'idle' }); }} actions={<>
      <button className="btn text" disabled={busy} onClick={() => { done(); void startFresh().catch((e: Error) => useStore.getState().showToast(e.message)); }}>Start fresh</button>
      <button className="btn" disabled={busy || !password} onClick={() => void restore()}>{busy ? 'Restoring' : 'Restore'}</button>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (password && !busy) void restore(); }}>
        <input className="input" type="password" autoComplete="off" autoFocus placeholder="The password you had before" aria-label="The password you had before" value={password} onChange={(e) => setPassword(e.target.value)} />
      </form>
      {error ? <p className="error-text" role="alert">{error}</p> : null}
    </Sheet>
  );
}

export function BackupRows() {
  const { now, at, enabled } = useBackup();
  const { showToast } = useStore();
  const go = (): void => {
    void backUpNow().then((r) => showToast(r === 'done' ? 'Backed up.' : r === 'noPassword' ? 'Sign out and in again to switch the backup on in this browser.' : 'The newest backup needs an earlier password. Sign in again to open it.'), (e: Error) => showToast(e.message));
  };
  return (
    <>
      <Toggle title="Keep in sync with my other devices" checked={enabled} onChange={keepInSync} />
      <div className="setting"><span className="main">Last backup</span><span className="value">{now === 'working' ? 'Backing up' : at ? listTime(at) : 'Never'}</span><button type="button" className="btn tonal" disabled={now !== 'idle'} onClick={go}>Back up now</button></div>
    </>
  );
}
