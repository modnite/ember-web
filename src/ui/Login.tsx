import { useState, type FormEvent } from 'react';
import { ApiError } from '../lib/api';
import { STATUS_WORDS } from '../lib/format';
import { setSignInAs, useStore } from '../lib/store';
import { desktopChangeServer, isDesktop } from '../lib/desktop';

/**
 * Sign in or create an account, as in the other apps: one screen, an account created from the same place, an invite code only when
 * the server asks for one, and the two-step code only when the account has it. The field types and autocomplete values are what lets iOS and
 * browsers offer saved passwords, and every input is 16px so iOS does not zoom.
 */
export function Login() {
  const { signIn, register, info, authConfig } = useStore();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [display, setDisplay] = useState('');
  const [invite, setInvite] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [as, setAs] = useState<'online' | 'busy' | 'away' | 'invisible'>('online');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const open = (authConfig?.registration ?? info?.registration) === 'open';

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setSignInAs(as);
    try {
      if (mode === 'in') await signIn(username, password, needsCode ? code.trim() : undefined);
      else await register(invite, username, display || username, password);
    } catch (err) {
      if (err instanceof ApiError && err.body?.needs2fa) {
        setNeedsCode(true);
        setError(code ? 'That code did not work.' : '');
      } else setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  const field = (key: string, hint: string, value: string, set: (v: string) => void, more: React.InputHTMLAttributes<HTMLInputElement>): JSX.Element => (
    <input id={key} className="input" placeholder={hint} aria-label={hint} value={value} onChange={(e) => set(e.target.value)} {...more} />
  );
  const plain = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } as const;

  return (
    <div className="login-wrap">
      <div className="login">
        <img className="logo day" src="/icons/tile-day.svg" alt="" /><img className="logo night" src="/icons/tile.svg" alt="" />
        <h1>{mode === 'in' ? 'Sign in' : 'Create an account'}</h1>
        <form className="login-card" onSubmit={submit} noValidate>
          {info?.name ? <span className="server-name">{info.name}</span> : null}
          {field('u', 'Hearth username', username, setUsername, { name: 'username', autoComplete: 'username', required: true, ...plain })}
          {mode === 'up' ? field('d', 'Your name', display, setDisplay, { name: 'name', autoComplete: 'name' }) : null}
          {mode === 'up' && !open ? field('i', 'Invite code', invite, setInvite, { name: 'invite', ...plain }) : null}
          <div className="secret">
            {field('p', 'Password', password, setPassword, { name: 'password', type: show ? 'text' : 'password', autoComplete: mode === 'in' ? 'current-password' : 'new-password', required: true })}
            <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
          </div>
          {needsCode && mode === 'in' ? field('c', 'Code from the app, or a recovery code', code, setCode, { name: 'code', autoComplete: 'one-time-code', autoFocus: true, ...plain }) : null}
          <div className="login-as">
            <label htmlFor="as">Sign in as</label><i className="square" data-presence={as} />
            <select id="as" value={as} onChange={(e) => setAs(e.target.value as typeof as)}>
              {(['online', 'busy', 'away', 'invisible'] as const).map((s) => <option key={s} value={s}>{STATUS_WORDS[s]}</option>)}
            </select>
            <button className="btn" type="submit" disabled={busy || !username || !password}>{busy ? 'One moment…' : mode === 'in' ? 'Sign in' : 'Create'}</button>
          </div>
        </form>
        {error ? <p className="error-text" role="alert">{error}</p> : null}
        <div className="login-card row">
          <b>{mode === 'in' ? 'New here?' : 'Been here before?'}</b>
          <button type="button" className="btn text" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setError(''); setNeedsCode(false); }}>{mode === 'in' ? 'Create an account' : 'Sign in'}</button>
        </div>
        {isDesktop() ? <button type="button" className="btn text" onClick={desktopChangeServer}>Change server</button> : null}
      </div>
    </div>
  );
}
