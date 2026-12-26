import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { VideoTrack } from 'livekit-client';
import { RoomFilter } from '../lib/background';
import { canShareScreen, cancelLobby, connectCall, dismissError, flipCamera, leaveCall, setLobby, startScreenShare, stopScreenShare, toggleCamera, toggleMic, toggleMuteForMe, useCall, type CallPerson } from '../lib/call';
import { leaveCallScreen, returnToCall, useFloat } from '../lib/float';
import { roomPeer, roomTitle } from '../lib/format';
import { usePrefs } from '../lib/prefs';
import { realtime } from '../lib/realtime';
import { ringUntilStopped } from '../lib/sounds';
import { useStore } from '../lib/store';
import { CallSettings } from './CallSettings';
import { Avatar, Icon, type IconName } from './kit';
import { LobbyDevices } from './LobbyDevices';

function CallButton({ icon, label, onClick, pressed, className = '' }: { icon: IconName; label: string; onClick: () => void; pressed?: boolean; className?: string }) {
  return <button type="button" className={`call-btn ${className}`} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}><Icon name={icon} /></button>;
}

/** A camera that stops sends one last black picture of a few pixels. */
const isPicture = (el: HTMLVideoElement): boolean => el.readyState >= 2 && el.videoWidth > 16;

/**
 * Attach a LiveKit track to a video element; always muted here (sound comes from the room's own audio elements). There are two elements: when the
 * camera is sent anew (lib/heldCamera.ts) the old picture runs on until the new track has one. Under them lies the last picture, no more than half
 * a second old, for when the old one is gone before that.
 */
function TrackVideo({ track, mirror }: { track: VideoTrack; mirror?: boolean }) {
  const one = useRef<HTMLVideoElement>(null);
  const two = useRef<HTMLVideoElement>(null);
  const last = useRef<HTMLCanvasElement>(null);
  type Playing = { el: HTMLVideoElement; track: VideoTrack } | null;
  const playing = useRef<{ now: Playing; next: Playing }>({ now: null, next: null });
  const mirrored = mirror ? 'mirrored' : undefined;
  const drop = (p: Playing): void => { if (p) { p.track.detach(p.el); p.el.style.visibility = 'hidden'; } };
  useEffect(() => {
    const p = playing.current;
    if (p.next) { drop(p.next); p.next = null; }
    if (p.now?.track === track) return;
    const el = p.now?.el === one.current ? two.current : one.current;
    if (!el) return;
    el.style.visibility = 'hidden';
    track.attach(el);
    p.next = { el, track };
  }, [track]);
  useEffect(() => {
    const els = [one.current, two.current];
    const under = last.current;
    if (!els[0] || !els[1] || !under) return;
    const look = (): void => {
      const p = playing.current;
      if (p.next && isPicture(p.next.el)) {
        const old = p.now;
        p.now = p.next;
        p.next = null;
        p.now.el.style.visibility = '';
        drop(old);
      }
      const el = p.now?.el;
      if (!el) return;
      el.style.visibility = el.videoWidth > 0 && el.videoWidth <= 16 ? 'hidden' : '';
      if (!isPicture(el)) return;
      const width = Math.min(640, el.videoWidth);
      const height = Math.round((width * el.videoHeight) / el.videoWidth);
      if (under.width !== width || under.height !== height) Object.assign(under, { width, height });
      under.getContext('2d')?.drawImage(el, 0, 0, width, height);
    };
    const events = ['resize', 'loadeddata', 'emptied'];
    for (const el of els) if (el !== playing.current.now?.el) el!.style.visibility = 'hidden';
    for (const el of els) for (const e of events) el!.addEventListener(e, look);
    const timer = window.setInterval(look, 500);
    return () => {
      window.clearInterval(timer);
      for (const el of els) for (const e of events) el!.removeEventListener(e, look);
      drop(playing.current.now);
      drop(playing.current.next);
      playing.current = { now: null, next: null };
    };
  }, []);
  return (
    <>
      <canvas ref={last} width={0} height={0} aria-hidden="true" className={mirrored} />
      <video ref={one} autoPlay playsInline muted className={mirrored} />
      <video ref={two} autoPlay playsInline muted className={mirrored} />
    </>
  );
}

function Tile({ p, small, onClick, onLarge }: { p: CallPerson; small?: boolean; onClick: (e: React.MouseEvent) => void; onLarge: () => void }) {
  const mirrorSelf = usePrefs((s) => s.mirrorSelf);
  const fitVideo = usePrefs((s) => s.fitVideo);
  const facing = useCall((s) => s.facing);
  const user = useStore((s) => s.users[p.userId]);
  const screen = !!p.screen;
  const track = p.screen ?? p.camera;
  const mirror = p.isLocal && !screen && mirrorSelf && facing === 'user';
  const hasPicture = !!track && (p.camOn || screen);
  const name = p.isLocal ? 'You' : p.name;
  return (
    <div className={`tile${p.speaking && !screen ? ' speaking' : ''}${mirror ? ' mirror' : ''}${screen || fitVideo ? ' contain' : ''}${hasPicture ? ' pictured' : ''}`}>
      {hasPicture ? <TrackVideo key={screen ? 'screen' : 'camera'} track={track} mirror={mirror} /> : <Avatar user={user} name={p.name} size={small ? 56 : 104} presence="online" />}
      <span className="label">{!screen && (!p.micOn || p.mutedByMe) ? <Icon name="micOff" className="mic-ico" /> : null}<span>{name}</span></span>
      <button type="button" className="tile-press" aria-label={screen ? `${name}, shared screen` : name} onClick={onClick} onDoubleClick={onLarge} />
      {!p.isLocal && !screen ? (
        <button type="button" className="tile-mute" aria-pressed={p.mutedByMe} aria-label={p.mutedByMe ? `Unmute ${name} for me` : `Mute ${name} for me`} title={p.mutedByMe ? 'Unmute for me' : 'Mute for me'} onClick={() => toggleMuteForMe(p.identity)}>
          <Icon name={p.mutedByMe ? 'volumeOff' : 'volume'} />
        </button>
      ) : null}
    </div>
  );
}

const elapsed = (from: number, now: number): string => {
  const s = Math.max(0, Math.floor((now - from) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const GAP = 10;

/** How many columns give everyone the largest picture in a space of this size. */
export function columnsFor(n: number, width: number, height: number): number {
  let best = 1;
  let most = 0;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const w = (width - GAP * (c - 1)) / c;
    const h = (height - GAP * (rows - 1)) / rows;
    const size = Math.min(w / 1.3, h);
    if (size > most + 0.5) { most = size; best = c; }
  }
  return best;
}

type Panel = 'people' | 'settings' | null;

export function CallScreen() {
  const battery = usePrefs((s) => s.lowBatteryNotes);
  const [large, setLarge] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  /** The person whose menu is open, and where it was asked for. */
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const c = useCall();
  const stage = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ w: 800, h: 600 });
  const room = useStore((s) => s.rooms.find((r) => r.id === c.roomId));
  const me = useStore((s) => s.me)!;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { setLarge(null); setPanel(null); setMenu(null); setGone([]); }, [c.roomId]);
  useEffect(() => {
    if (c.phase !== 'connected') return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [c.phase]);
  useEffect(() => { if (c.minimized) { setPanel(null); setMenu(null); } }, [c.minimized]);
  const shows = c.phase === 'connected' || c.phase === 'connecting';
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const look = (): void => setSpace({ w: el.clientWidth, h: el.clientHeight });
    look();
    const o = new ResizeObserver(look);
    o.observe(el);
    return () => o.disconnect();
  }, [shows, c.minimized]);
  const open = !!panel || !!menu;
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); setPanel(null); setMenu(null); } };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [open]);

  if (c.phase === 'idle') return null;
  const title = room ? roomTitle(room, me.id) : 'Call';
  if (c.phase === 'lobby') return <Lobby title={title} />;
  if (c.phase === 'error') {
    return (
      <div className="call" role="alertdialog" aria-label="Call problem">
        <div className="lobby" style={{ textAlign: 'center' }}>
          <h2>The call could not start</h2>
          <p>{c.error}</p>
          <button className="btn" onClick={dismissError}>Close</button>
        </div>
      </div>
    );
  }
  const people = c.people;
  if (c.minimized) return <Mini title={title} people={people} elapsed={c.reconnecting ? 'Reconnecting…' : c.phase === 'connected' ? elapsed(c.startedAt, now) : 'Connecting…'} />;
  const sharer = people.find((p) => p.screen);
  // A shared screen is its own tile: the camera of whoever shares stays with everyone else's.
  const tiles = [...people.filter((p) => p.screen), ...people.map((p) => ({ ...p, screen: undefined }))];
  const keyOf = (p: CallPerson): string => p.identity + (p.screen ? ':screen' : ':camera');
  const big = tiles.find((p) => keyOf(p) === large) ?? (sharer && large !== 'grid' ? tiles[0] : undefined);
  const rest = tiles.filter((p) => p !== big);
  const columns = columnsFor(tiles.length || 1, space.w, space.h);
  const firstOther = tiles.find((p) => !p.isLocal) ?? tiles[0];
  const focusOn = (on: boolean): void => setLarge(on ? (firstOther ? keyOf(firstOther) : null) : 'grid');
  const toggleLarge = (p: CallPerson): void => setLarge(big && keyOf(big) === keyOf(p) ? 'grid' : keyOf(p));
  const ask = (p: CallPerson) => (e: React.MouseEvent): void => { setPanel(null); setMenu({ key: keyOf(p), x: e.clientX, y: e.clientY }); };
  const chosen = menu ? tiles.find((p) => keyOf(p) === menu.key) : undefined;
  const notes = [
    ...(battery && c.lowBattery !== null ? [{ id: `me${c.lowBattery}`, text: `Your battery is at ${c.lowBattery}%` }] : []),
    ...(battery ? Object.values(c.peerBattery) : []).map((b) => ({ id: b.name + b.level, text: `${b.name}'s battery is at ${b.level}%` })),
  ].filter((x) => !gone.includes(x.id));
  const flip = (what: Panel): void => { setMenu(null); setPanel((p) => (p === what ? null : what)); };
  return (
    <div className="call" role="dialog" aria-modal="true" aria-label={`Call with ${title}`}>
      <div className="call-top">
        <button type="button" className="call-back" aria-label="Back to chats" title="Back to chats" onClick={leaveCallScreen}><Icon name="back" /></button>
        <div className="grow"><b>{title}</b><small><i className="on" />{c.phase === 'connecting' ? 'Connecting…' : c.reconnecting ? 'Reconnecting…' : people.length < 2 ? 'Ringing…' : `${people.length} connected · ${elapsed(c.startedAt, now)}`}</small></div>
        {c.sharing ? <button type="button" className="stop-share" onClick={() => void stopScreenShare()}>Stop sharing</button> : null}
      </div>
      {notes.map((x) => <div className="battery-note" key={x.id} role="status"><span>{x.text}</span><button type="button" aria-label="Dismiss" onClick={() => setGone((g) => [...g, x.id])}><Icon name="close" /></button></div>)}
      <div ref={stage} className={`tiles${big ? ' focused' : ''}`} style={big ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {big ? (
          <>
            <Tile key={keyOf(big)} p={big} onClick={ask(big)} onLarge={() => toggleLarge(big)} />
            {rest.length ? <div className="strip">{rest.map((p) => <Tile key={keyOf(p)} p={p} small onClick={() => setLarge(keyOf(p))} onLarge={() => undefined} />)}</div> : null}
          </>
        ) : tiles.map((p) => <Tile key={keyOf(p)} p={p} onClick={ask(p)} onLarge={() => toggleLarge(p)} />)}
      </div>
      {open ? <div className="call-away" onClick={(e) => { if (chosen && e.detail === 2) toggleLarge(chosen); setPanel(null); setMenu(null); }} /> : null}
      {menu && chosen ? <PersonMenu person={chosen} x={menu.x} y={menu.y} large={!!big && keyOf(big) === keyOf(chosen)} onLarge={() => toggleLarge(chosen)} onClose={() => setMenu(null)} /> : null}
      {panel === 'settings' ? <CallSettings focus={!!big} onFocus={focusOn} /> : null}
      {panel === 'people' ? (
        <div className="call-panel people" role="dialog" aria-label="In this call">
          {people.map((p) => (
            <button key={p.identity} type="button" className="cs-line" onClick={p.isLocal ? undefined : ask({ ...p, screen: undefined })}>
              <span>{p.isLocal ? 'You' : p.name}</span>{!p.micOn || p.mutedByMe ? <Icon name="micOff" className="mic-ico" /> : null}{!p.camOn ? <Icon name="videoOff" className="soft-ico" /> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className="call-dock">
        <CallButton icon={c.camOn ? 'video' : 'videoOff'} label={c.camOn ? 'Camera off' : 'Camera on'} pressed={c.camOn} onClick={() => void toggleCamera()} />
        <CallButton icon={c.micOn ? 'mic' : 'micOff'} label={c.micOn ? 'Mute' : 'Unmute'} pressed={c.micOn} onClick={() => void toggleMic()} />
        {c.canFlip && c.camOn && matchMedia('(pointer: coarse)').matches ? <CallButton icon="flip" label="Switch camera" onClick={() => void flipCamera()} /> : null}
        {canShareScreen() ? <CallButton icon="screen" label={c.sharing ? 'Share something else' : 'Share screen'} pressed={c.sharing} onClick={() => { setPanel(null); void startScreenShare(); }} /> : null}
        <CallButton icon="people" label="In this call" pressed={panel === 'people'} onClick={() => flip('people')} />
        <CallButton icon="tune" label="Call settings" pressed={panel === 'settings'} onClick={() => flip('settings')} />
        <i className="rule" />
        <button type="button" className="call-leave" onClick={() => void leaveCall()}><Icon name="callEnd" /><span>Leave</span></button>
      </div>
    </div>
  );
}

function PersonMenu({ person: p, x, y, large, onLarge, onClose }: { person: CallPerson; x: number; y: number; large: boolean; onLarge: () => void; onClose: () => void }) {
  const pick = (what: () => void) => (): void => { what(); onClose(); };
  const items: Array<[string, () => void]> = [[large ? 'Back to grid' : 'Show large', onLarge]];
  if (!p.isLocal) items.push([p.mutedByMe ? 'Unmute for me' : 'Mute for me', () => toggleMuteForMe(p.identity)]);
  return (
    <div className="call-panel person" role="menu" aria-label={p.name} style={{ left: Math.max(8, Math.min(x, window.innerWidth - 188)), top: Math.max(8, Math.min(y, window.innerHeight - 100)) }}>
      {items.map(([label, what]) => <button key={label} type="button" role="menuitem" className="cs-line" onClick={pick(what)}>{label}</button>)}
    </div>
  );
}

/** The call as a small window over the app: the other person (or whoever speaks) and the buttons that matter. Tap it to go back to the full call. */
function Mini({ title, people, elapsed: time }: { title: string; people: CallPerson[]; elapsed: string }) {
  const c = useCall();
  const float = useFloat((s) => s.win);
  const user = useStore((s) => s.users);
  const remote = people.filter((p) => !p.isLocal);
  const main = remote.find((p) => p.screen) ?? remote.find((p) => p.speaking) ?? remote[0] ?? people[0];
  const track = main ? main.screen ?? main.camera : undefined;
  const show = !!main && !!track && (main.camOn || !!main.screen);
  const view = (
    <div className={`call mini${float ? ' floating' : ''}`} role="region" aria-label={`Call with ${title}`}>
      <button type="button" className="mini-view" aria-label="Return to the call" onClick={returnToCall}>
        {show ? <TrackVideo key={`${main.identity}${main.screen ? ' screen' : ''}`} track={track} /> : <Avatar user={main ? user[main.userId] : undefined} name={main?.name ?? title} size={56} presence="online" />}
        <span className="label">{title} · {time}</span>
      </button>
      <div className="mini-actions">
        <CallButton icon={c.micOn ? 'mic' : 'micOff'} label={c.micOn ? 'Mute' : 'Unmute'} pressed={c.micOn} onClick={() => void toggleMic()} className="small" />
        <CallButton icon="fullscreen" label="Return to the call" onClick={returnToCall} className="small" />
        <CallButton icon="callEnd" label="Leave the call" className="end small" onClick={() => void leaveCall()} />
      </div>
    </div>
  );
  // the key starts it afresh in the other window, so its video is attached there
  return float ? createPortal(view, float.document.body, 'float') : view;
}

/** Before joining: see yourself, switch the microphone and camera, then Start or Join. The picture is mirrored like the Android app's. */
function Lobby({ title }: { title: string }) {
  const c = useCall();
  const mirrorSelf = usePrefs((s) => s.mirrorSelf);
  const camId = usePrefs((s) => s.camId);
  const changed = usePrefs((s) => s.background !== 'off');
  const ref = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let filter: RoomFilter | null = null;
    let dead = false;
    const el = ref.current;
    if (el) el.srcObject = null;
    setErr('');
    if (!c.camOn) return;
    const stop = (): void => { void filter?.destroy(); stream?.getTracks().forEach((t) => t.stop()); };
    const noBackground = (): void => { if (el) el.srcObject = null; setErr('Your background could not be made.'); };
    void (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: camId ? { deviceId: { exact: camId } } : { facingMode: c.facing }, audio: false });
      if (dead) return stop();
      let track: MediaStreamTrack = stream.getVideoTracks()[0]!;
      if (changed) {
        filter = new RoomFilter(noBackground);
        await filter.init({ track }).catch(() => { filter = null; });
        if (dead) return stop();
        if (!filter?.processedTrack) return noBackground();
        track = filter.processedTrack;
      }
      if (el) el.srcObject = new MediaStream([track]);
    })().catch((e: Error) => { if (!dead) setErr(e.name === 'NotAllowedError' ? 'Allow the camera to be seen in the call.' : 'No camera could be started.'); });
    return () => { dead = true; stop(); if (el) el.srcObject = null; };
  }, [c.camOn, c.facing, camId, changed]);
  return (
    <div className="call" role="dialog" aria-modal="true" aria-label="Before you join">
      <div className="call-top"><button type="button" className="call-back" aria-label="Cancel" title="Cancel" onClick={cancelLobby}><Icon name="back" /></button><div className="grow"><b>{title}</b></div></div>
      <div className="lobby">
        <div className={`preview${mirrorSelf && c.facing === 'user' ? ' mirror' : ''}`}>
          {c.camOn ? <video ref={ref} autoPlay playsInline muted /> : <Icon name="videoOff" className="mic-ico" />}
        </div>
        {err ? <p className="error-text" role="alert">{err}</p> : null}
        <div className="side">
          <LobbyDevices micOn={c.micOn} camOn={c.camOn} />
          <div className="call-dock">
            <CallButton icon={c.camOn ? 'video' : 'videoOff'} label={c.camOn ? 'Camera off' : 'Camera on'} pressed={c.camOn} onClick={() => setLobby({ camOn: !c.camOn })} />
            <CallButton icon={c.micOn ? 'mic' : 'micOff'} label={c.micOn ? 'Mute' : 'Unmute'} pressed={c.micOn} onClick={() => setLobby({ micOn: !c.micOn })} />
            {c.camOn && matchMedia('(pointer: coarse)').matches ? <CallButton icon="flip" label="Switch camera" onClick={() => setLobby({ facing: c.facing === 'user' ? 'environment' : 'user' })} /> : null}
            <i className="rule" />
            <button type="button" className="call-leave go" onClick={() => void connectCall()}><Icon name="phone" /><span>{c.joining ? 'Join' : 'Call'}</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Someone is calling: a card over everything, with a ring until it is answered, declined or stops. */
export function RingCard() {
  const ring = useStore((s) => s.ring);
  const rooms = useStore((s) => s.rooms);
  const users = useStore((s) => s.users);
  const phase = useCall((s) => s.phase);
  useEffect(() => {
    if (!ring || phase !== 'idle') return;
    const stop = ringUntilStopped();
    return stop;
  }, [ring, phase]);
  if (!ring || phase !== 'idle') return null;
  const room = rooms.find((r) => r.id === ring.roomId);
  return (
    <div className="ringing" role="alertdialog" aria-label={`${ring.fromName} is calling`}>
      <Avatar user={users[ring.fromUserId]} name={ring.fromName} size={48} />
      <div className="grow"><b>{ring.fromName}</b><br /><small style={{ opacity: 0.75 }}>{room && room.kind === 'group' ? `Calling ${room.name}` : 'Calling you'}</small></div>
      <CallButton icon="callEnd" label="Decline" className="end" onClick={() => { realtime.send({ t: 'call.decline', roomId: ring.roomId }); useStore.setState({ ring: null }); }} />
      <CallButton icon="video" label="Answer" className="accept" onClick={() => { void import('../lib/call').then((m) => m.startCall(ring.roomId, true, true)); }} />
    </div>
  );
}

export { roomPeer };
