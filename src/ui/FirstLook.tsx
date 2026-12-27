import { usePrefs } from '../lib/prefs';
import { AppearanceRows } from './Appearance';

/** Once, before the first sign-in: the look, with the same rows as in Settings. */
export function FirstLook({ onDone }: { onDone: () => void }) {
  const set = usePrefs((s) => s.set);
  return (
    <div className="login-wrap">
      <main className="login">
        <img className="logo day" src="/icons/tile-day.svg" alt="" /><img className="logo night" src="/icons/tile.svg" alt="" />
        <h1>Make it yours</h1>
        <div className="login-card"><AppearanceRows /></div>
        <button type="button" className="btn block" onClick={onDone}>Continue</button>
        <button type="button" className="btn text block" onClick={() => { set({ theme: 'system', accent: '', wallpaper: 'default', doodles: true, compact: false }); onDone(); }}>Skip</button>
      </main>
    </div>
  );
}
