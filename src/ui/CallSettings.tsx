import { useEffect, useState, type ReactNode } from 'react';
import { BACKGROUNDS, BACKGROUND_COLOURS, canChangeBackground } from '../lib/background';
import { SHARE_QUALITIES, canShareScreen, changeShareQuality, chooseDevice, savedShareChoice, saveShareChoice, setBackground, setLessNoise, type ShareChoice, type ShareQuality } from '../lib/call';
import { canFloat, openFloat } from '../lib/float';
import { fullscreenOn, toggleFullscreen, canFullscreen } from '../lib/fullscreen';
import { usePrefs } from '../lib/prefs';

/** Whether this browser can send sound to a chosen speaker (not Safari). */
export const canPickSpeaker = (): boolean => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

export function Line({ title, children }: { title: string; children: ReactNode }) {
  return <div className="cs-line"><span>{title}</span>{children}</div>;
}

function Choices<T extends string>({ title, value, options, onChange }: { title: string; value: T; options: Array<{ id: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <Line title={title}>
      <span className="cs-choices" role="radiogroup" aria-label={title}>
        {options.map((o) => <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>)}
      </span>
    </Line>
  );
}

function Switch({ title, checked, onChange }: { title: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="cs-line"><span>{title}</span><input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={title} /></label>;
}

function Pick({ title, value, options, onChange }: { title: string; value: string; options: Array<{ id: string; label: string }>; onChange: (v: string) => void }) {
  return (
    <label className="cs-line"><span>{title}</span>
      <select value={options.some((o) => o.id === value) ? value : options[0]?.id} onChange={(e) => onChange(e.target.value)} aria-label={title}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** Microphone, speaker and camera. [refresh] changes when a permission may have just been given, which is when the names become known. */
export function DeviceLines({ refresh }: { refresh?: unknown }) {
  const { micId, camId, speakerId, lessNoise } = usePrefs();
  const [all, setAll] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let dead = false;
    const look = (): void => { void navigator.mediaDevices?.enumerateDevices().then((d) => { if (!dead) setAll(d); }).catch(() => undefined); };
    look();
    const later = window.setTimeout(look, 1200);
    navigator.mediaDevices?.addEventListener?.('devicechange', look);
    return () => { dead = true; window.clearTimeout(later); navigator.mediaDevices?.removeEventListener?.('devicechange', look); };
  }, [refresh]);
  const row = (title: string, kind: MediaDeviceKind, value: string): ReactNode => {
    const found = all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
    if (!found.length) return null;
    return <Pick title={title} value={value} onChange={(id) => void chooseDevice(kind, id)} options={[{ id: '', label: 'System default' }, ...found.map((d, i) => ({ id: d.deviceId, label: d.label || `${title} ${i + 1}` }))]} />;
  };
  return <>{row('Microphone', 'audioinput', micId)}<Switch title="Noise cancelling" checked={lessNoise} onChange={(v) => void setLessNoise(v)} />{canPickSpeaker() ? row('Speaker', 'audiooutput', speakerId) : null}{row('Camera', 'videoinput', camId)}</>;
}

/** The room behind you, and the mirror. */
export function PictureLines() {
  const { background, backgroundColour, mirrorSelf, set } = usePrefs();
  return (
    <>
      {canChangeBackground() ? <Choices title="Background" value={background} options={BACKGROUNDS} onChange={(v) => void setBackground(v)} /> : null}
      {background === 'remove' ? (
        <Line title="Colour">
          <span className="cs-colours" role="radiogroup" aria-label="Colour">
            {BACKGROUND_COLOURS.map((c, i) => <button key={c} type="button" role="radio" aria-checked={c === backgroundColour} aria-label={['Blue', 'Green', 'Purple', 'Brown', 'Grey', 'White'][i]} style={{ background: c }} onClick={() => set({ backgroundColour: c })} />)}
          </span>
        </Line>
      ) : null}
      <Switch title="Mirror my picture" checked={mirrorSelf} onChange={(v) => set({ mirrorSelf: v })} />
    </>
  );
}

/** Everything behind the settings button of a call, the same rows as in the desktop app. */
export function CallSettings({ focus, onFocus }: { focus: boolean; onFocus: (on: boolean) => void }) {
  const { fitVideo, keepOnTop, set } = usePrefs();
  const [full, setFull] = useState(fullscreenOn());
  const [share, setShare] = useState<ShareChoice>(savedShareChoice);
  useEffect(() => {
    const on = (): void => setFull(fullscreenOn());
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const change = (p: Partial<ShareChoice>): void => { const next = { ...share, ...p }; setShare(next); saveShareChoice(next); void changeShareQuality(next.quality); };
  return (
    <div className="call-panel" role="dialog" aria-label="Call settings">
      <DeviceLines />
      <hr />
      <PictureLines />
      <hr />
      <Choices title="Layout" value={focus ? 'focus' : 'grid'} options={[{ id: 'grid', label: 'Grid' }, { id: 'focus', label: 'Focus' }]} onChange={(v) => onFocus(v === 'focus')} />
      <Choices title="Video" value={fitVideo ? 'fit' : 'fill'} options={[{ id: 'fit', label: 'Fit' }, { id: 'fill', label: 'Fill' }]} onChange={(v) => set({ fitVideo: v === 'fit' })} />
      {canFullscreen() ? <Switch title="Full screen" checked={full} onChange={toggleFullscreen} /> : null}
      {canFloat() ? <Switch title="Keep on top" checked={keepOnTop} onChange={(v) => { set({ keepOnTop: v }); if (v) void openFloat(); }} /> : null}
      {canShareScreen() ? (
        <>
          <Pick title="Screen sharing quality" value={share.quality} options={SHARE_QUALITIES} onChange={(v) => change({ quality: v as ShareQuality })} />
          <Switch title="Share sound" checked={share.sound} onChange={(v) => change({ sound: v })} />
        </>
      ) : null}
    </div>
  );
}
