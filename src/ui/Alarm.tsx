import { useEffect, useState } from 'react';
import { alarmUntilStopped } from '../lib/sounds';
import { useStore } from '../lib/store';

/** How long the button waits: whatever is clicking away on its own should not be what closes it. */
const HOLD_MS = 5000;

/** Fills the page, flashes (twice a second: under the three that can set off a seizure) and sounds the alarm until it is closed. */
export function Alarm() {
  const text = useStore((s) => s.alarm);
  const close = useStore((s) => s.closeAlarm);
  const [held, setHeld] = useState(true);
  useEffect(() => {
    if (!text) return;
    setHeld(true);
    const t = window.setTimeout(() => setHeld(false), HOLD_MS);
    const quiet = alarmUntilStopped();
    return () => { window.clearTimeout(t); quiet(); };
  }, [text]);
  useEffect(() => {
    if (!text || held) return;
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [text, held, close]);
  if (!text) return null;
  return (
    <div className="alarm" role="alertdialog" aria-modal="true" aria-label="Warning">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 1 21h22L12 2Zm1 16h-2v-2h2v2Zm0-4h-2v-5h2v5Z" /></svg>
      <h1>WARNING</h1>
      <p>{text}</p>
      <button type="button" disabled={held} onClick={close}>Close</button>
    </div>
  );
}
