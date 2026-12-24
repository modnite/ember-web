import { useEffect, useRef, useState } from 'react';
import { usePrefs, type Prefs } from '../lib/prefs';
import { ACCENTS, WALLPAPERS, accentName, onColor, parseHex, wallpaperCss, washColor, type WallpaperChoice } from '../lib/theme';
import { hasPhoto, loadPhoto, savePhoto } from '../lib/wallpaper';
import { useStore } from '../lib/store';
import { Icon, Sheet, Toggle } from './kit';

const THEMES: Array<[Prefs['theme'], string]> = [
  ['system', 'Same as the device'],
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['black', 'Black'],
];

function Row({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" className="setting" onClick={onClick}>
      <span className="main">{title}</span><span className="value">{sub}</span>
    </button>
  );
}

function Radio({ checked, label, onSelect }: { checked: boolean; label: string; onSelect: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={checked} className="check-row" onClick={onSelect}>
      <span className={`radio${checked ? ' on' : ''}`} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** What the accent looks like now: the page's own primary colour, which is the accent in light and its lighter form in dark. */
const currentInk = (): string => parseHex(getComputedStyle(document.documentElement).getPropertyValue('--primary')) ?? '#2f94c4';
const isDark = (): boolean => document.documentElement.dataset.theme === 'dark';

function ThemeSheet({ onClose }: { onClose: () => void }) {
  const theme = usePrefs((s) => s.theme);
  const set = usePrefs((s) => s.set);
  return (
    <Sheet title="Theme" onClose={onClose}>
      <div role="radiogroup" aria-label="Theme">
        {THEMES.map(([id, label]) => <Radio key={id} checked={theme === id} label={label} onSelect={() => { set({ theme: id }); onClose(); }} />)}
      </div>
    </Sheet>
  );
}

function AccentSheet({ onClose }: { onClose: () => void }) {
  const accent = usePrefs((s) => s.accent);
  const set = usePrefs((s) => s.set);
  const [hex, setHex] = useState('');
  const custom = parseHex(hex);
  return (
    <Sheet title="Accent colour" onClose={onClose} actions={<button className="btn text" onClick={onClose}>Close</button>}>
      <div className="swatches" role="radiogroup" aria-label="Accent colour">
        {ACCENTS.map((a) => {
          const shown = a.hex ?? '#2f94c4';
          const on = (a.hex ?? '') === accent;
          return (
            <button key={a.name} type="button" role="radio" aria-checked={on} className={`swatch${on ? ' on' : ''}`} onClick={() => { set({ accent: a.hex ?? '' }); onClose(); }}>
              <span className="dot" style={{ background: shown, color: onColor(shown) }}>{on ? <Icon name="check" /> : null}</span>
              <span>{a.name}</span>
            </button>
          );
        })}
      </div>
      <label className="field-label" htmlFor="accent-hex">Your own colour</label>
      <div className="hex-row">
        <span className="dot small" style={{ background: custom ?? 'transparent' }} aria-hidden="true" />
        <input id="accent-hex" className="key-input" style={{ marginTop: 0 }} placeholder="#2f6fed" maxLength={7} autoComplete="off" autoCapitalize="off" spellCheck={false} value={hex} onChange={(e) => setHex(e.target.value)} />
        <button type="button" className="btn tonal" disabled={!custom} onClick={() => { if (custom) { set({ accent: custom }); onClose(); } }}>Use</button>
      </div>
    </Sheet>
  );
}

/** A small picture of the wallpaper as chosen: its flat colour, the doodles if they are on, and the dimming. */
function Preview({ choice, photo, doodles, dim }: { choice: WallpaperChoice; photo: string | null; doodles: boolean; dim: number }) {
  const accent = parseHex(useAccent());
  const dark = isDark();
  const w = wallpaperCss(choice, currentInk(), dark, photo, dim, doodles);
  // The tile is as big as a window; here it is shown smaller so a handful of shapes can be seen.
  const size = w.size.replace(/\d+px \d+px/, '560px 460px');
  return <span className="wall-preview" style={{ backgroundColor: washColor(choice, accent, dark, document.documentElement.dataset.black === '1'), backgroundImage: w.image, backgroundSize: size }} />;
}

const useAccent = (): string => usePrefs((s) => s.accent);

function WallpaperSheet({ onClose }: { onClose: () => void }) {
  const wallpaper = usePrefs((s) => s.wallpaper);
  const doodles = usePrefs((s) => s.doodles);
  const dim = usePrefs((s) => s.wallpaperDim);
  const set = usePrefs((s) => s.set);
  const showToast = useStore((s) => s.showToast);
  const pick = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { void loadPhoto().then(setPhoto); }, []);
  const options: Array<{ id: WallpaperChoice; label: string }> = [...WALLPAPERS, ...(photo ? [{ id: 'photo' as const, label: 'Your photo' }] : [])];
  return (
    <Sheet title="Chat wallpaper" onClose={onClose} actions={<><button className="btn text" onClick={() => set({ wallpaper: 'default', doodles: true, wallpaperDim: 0 })}>Reset</button><button className="btn" onClick={onClose}>Done</button></>}>
      <div className="walls" role="radiogroup" aria-label="Chat wallpaper">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={wallpaper === o.id} className={`wall${wallpaper === o.id ? ' on' : ''}`} onClick={() => set({ wallpaper: o.id })}>
            <Preview choice={o.id} photo={photo} doodles={doodles} dim={dim} />
            <span>{o.label}</span>
          </button>
        ))}
      </div>
      <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        void savePhoto(file).then(async (ok) => {
          if (!ok) { showToast('That picture could not be used.'); return; }
          setPhoto(await loadPhoto());
          set({ wallpaper: 'photo', wallpaperPhoto: usePrefs.getState().wallpaperPhoto + 1 });
        });
      }} />
      <button type="button" className="btn tonal block" style={{ marginTop: 12 }} onClick={() => pick.current?.click()}>{photo ? 'Choose another photo' : 'Choose a photo'}</button>
      {wallpaper !== 'photo' ? <Toggle title="Doodles" checked={doodles} onChange={(v) => set({ doodles: v })} /> : null}
      <label className="field-label" htmlFor="wall-dim">Dimming: {dim}%</label>
      <input id="wall-dim" type="range" min={0} max={70} step={5} value={dim} onChange={(e) => set({ wallpaperDim: Number(e.target.value) })} style={{ width: '100%' }} />
    </Sheet>
  );
}

/** Theme, accent colour and chat wallpaper: the same choices as the Android app. */
export function AppearanceRows() {
  const theme = usePrefs((s) => s.theme);
  const accent = usePrefs((s) => s.accent);
  const wallpaper = usePrefs((s) => s.wallpaper);
  const compact = usePrefs((s) => s.compact);
  const says = usePrefs((s) => s.says);
  const framed = usePrefs((s) => s.framedTiles);
  const set = usePrefs((s) => s.set);
  const [dialog, setDialog] = useState<'theme' | 'accent' | 'wallpaper' | null>(null);
  const [photoKept, setPhotoKept] = useState(false);
  useEffect(() => { void hasPhoto().then(setPhotoKept); }, [wallpaper]);
  const themeLabel = THEMES.find(([id]) => id === theme)?.[1].replace(/ \(.*/, '') ?? '';
  const doodles = usePrefs((st) => st.doodles);
  const wallLabel = (wallpaper === 'photo' && photoKept ? 'Your photo' : WALLPAPERS.find((w) => w.id === wallpaper)?.label ?? 'Default') + (wallpaper !== 'photo' ? (doodles ? ', with doodles' : ', no doodles') : '');
  return (
    <>
      <Row title="Theme" sub={themeLabel} onClick={() => setDialog('theme')} />
      <Row title="Accent colour" sub={accent ? accentName(accent) : 'Hearth'} onClick={() => setDialog('accent')} />
      <Row title="Chat wallpaper" sub={wallLabel} onClick={() => setDialog('wallpaper')} />
      <Toggle title="“Name says:” lines" checked={says} onChange={(v) => set({ says: v })} />
      <Toggle title="Framed picture tiles" checked={framed} onChange={(v) => set({ framedTiles: v })} />
      <div className="setting"><span className="main">Size</span><span className="seg" role="group" aria-label="Size">{([false, true] as const).map((c) => <button key={String(c)} type="button" aria-pressed={compact === c} onClick={() => set({ compact: c })}>{c ? 'Compact' : 'Comfortable'}</button>)}</span></div>
      {dialog === 'theme' ? <ThemeSheet onClose={() => setDialog(null)} /> : null}
      {dialog === 'accent' ? <AccentSheet onClose={() => setDialog(null)} /> : null}
      {dialog === 'wallpaper' ? <WallpaperSheet onClose={() => setDialog(null)} /> : null}
    </>
  );
}
