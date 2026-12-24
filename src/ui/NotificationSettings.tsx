import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push';
import { Sheet, Toggle } from './kit';

const TEXT: Record<PushState, string> = {
  unsupported: 'Not in this browser',
  'needs-install': 'From the Home Screen app only',
  blocked: 'Blocked',
  off: 'Off',
  on: 'On',
  'server-off': 'Not on this server',
  unregistered: 'Needs reconnecting',
  unavailable: 'Could not check',
};

export function NotificationSettings({ installed, ios, onError }: { installed: boolean; ios: boolean; onError: (message: string) => void }) {
  const [state, setState] = useState<PushState | 'checking'>('checking');
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const revision = useRef(0);
  const changing = useRef(false);
  useEffect(() => {
    let alive = true;
    const refresh = (): void => {
      if (changing.current || document.visibilityState === 'hidden') return;
      const current = ++revision.current;
      void pushState(installed, ios).then((value) => { if (alive && current === revision.current) setState(value); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { alive = false; window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [installed, ios]);

  async function change(enabled: boolean): Promise<void> {
    if (changing.current) return;
    changing.current = true; ++revision.current; setBusy(true);
    try {
      // Request permission in this button's tap, before awaiting network or worker readiness.
      if (enabled) await enablePush(); else await disablePush();
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not change notifications.'); setHelp(true); }
    finally {
      const value = await pushState(installed, ios);
      setState(value); changing.current = false; setBusy(false);
    }
  }
  const description = state === 'checking' ? 'Checking…' : TEXT[state];
  const canEnable = state === 'off' || state === 'blocked' || state === 'unregistered' || state === 'unavailable';
  return <>
    {state === 'on' ? <Toggle title="Message and call alerts" checked disabled={busy} onChange={() => void change(false)} /> :
      <div className="setting"><span className="main">Message and call alerts</span><span className="value">{description}</span></div>}
    {canEnable ? <button type="button" className="setting" disabled={busy} onClick={() => void change(true)}><span className="main">{busy ? 'Enabling notifications…' : state === 'unregistered' ? 'Reconnect notifications' : 'Enable notifications'}</span></button> : null}
    <button type="button" className="setting" onClick={() => setHelp(true)}><span className="main">Notification help</span></button>
    {state === 'on' ? <button type="button" className="setting" onClick={() => void api.pushTest().then((result) => onError(result.sent ? 'Sent. Check your notifications.' : result.error ?? 'Nothing was sent.')).catch((error: Error) => onError(error.message))}><span className="main">Send a test notification</span></button> : null}
    {help ? <Sheet title="Notification help" onClose={() => setHelp(false)} actions={<button className="btn" onClick={() => setHelp(false)}>Done</button>}>
      {ios ? <>
        <p>iPhone and iPad notifications require iOS or iPadOS 16.4 or later and Hearth Live Messenger opened from its Home Screen icon.</p>
        <p>If needed, open Hearth Live Messenger in Safari, tap Share, then Add to Home Screen. Keep Open as Web App enabled if that option appears, and launch the new icon.</p>
        <p>Tap Enable notifications in Hearth Live Messenger, then Allow in the iOS prompt.</p>
        <p>If no prompt appears, open iPhone Settings → Notifications → Hearth and turn on Allow Notifications, if Hearth is listed. Return here to check again.</p>
        <p>If Hearth is not listed, confirm that the Home Screen icon opens the installed web app rather than a Safari bookmark. The blocked status alone does not mean you declined a prompt.</p>
        <p>If alerts are enabled but quiet, also check Focus and notification delivery settings.</p>
      </> : <p>Allow notifications for this site in your browser settings, then return here and enable them. Check system notification and Focus settings if delivery is quiet.</p>}
      <p>Use Send a test notification after this device is registered. An app update cannot override a system-level block.</p>
    </Sheet> : null}
  </>;
}
