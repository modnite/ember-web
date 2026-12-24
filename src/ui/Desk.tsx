import { useEffect, useState, type ReactNode } from 'react';
import { front, LIST, useDesk, type Win } from '../lib/desk';
import { toggleFullscreen } from '../lib/fullscreen';
import { roomPeer, roomPresence, roomTitle } from '../lib/format';
import { useStore } from '../lib/store';
import { ChatScreen } from './ChatScreen';
import { Avatar } from './kit';

type Edge = 'move' | 'e' | 's' | 'se' | 'w' | 'sw' | 'n';

/** Follow the pointer until it lets go, moving the window or one of its edges. */
function drag(e: React.PointerEvent, win: Win, edge: Edge): void {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
  const el = e.currentTarget as HTMLElement;
  const { change } = useDesk.getState();
  const sx = e.clientX;
  const sy = e.clientY;
  if (win.max) return;
  el.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    const dx = ev.clientX - sx;
    const dy = ev.clientY - sy;
    const least = win.id === LIST ? 290 : 360;
    if (edge === 'move') change(win.id, { x: win.x + dx, y: win.y + dy });
    else {
      const p: Partial<Win> = {};
      if (edge.includes('e')) p.w = win.w + dx;
      if (edge.includes('s')) p.h = win.h + dy;
      if (edge.includes('w')) { p.w = Math.max(least, win.w - dx); p.x = win.x + win.w - p.w; }
      if (edge === 'n') { p.h = Math.max(380, win.h - Math.max(dy, -win.y)); p.y = win.y + win.h - p.h; }
      change(win.id, p);
    }
  };
  const done = (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', done); el.removeEventListener('pointercancel', done); };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', done);
  el.addEventListener('pointercancel', done);
}

function FullscreenButton() {
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => { const on = (): void => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on); }, []);
  if (!document.fullscreenEnabled) return null;
  const label = full ? 'Leave full screen' : 'Full screen';
  return <button type="button" aria-label={label} title={label} onClick={toggleFullscreen}><svg viewBox="0 0 12 12"><path d={full ? 'M4.5 1.5v3h-3M7.5 1.5v3h3M4.5 10.5v-3h-3M7.5 10.5v-3h3' : 'M1.5 4.5v-3h3M10.5 4.5v-3h-3M1.5 7.5v3h3M10.5 7.5v3h-3'} /></svg></button>;
}

function Frame({ win, title, active, children }: { win: Win; title: string; active: boolean; children: ReactNode }) {
  const { focus, change, close } = useDesk.getState();
  const list = win.id === LIST;
  return (
    <section
      className={`win${active ? ' active' : ''}${win.max ? ' max' : ''}`}
      aria-label={title}
      hidden={win.min}
      style={win.max ? { zIndex: win.z } : { left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z }}
      onPointerDownCapture={() => focus(win.id)}
      onFocusCapture={() => focus(win.id)}
    >
      <div className="win-bar" onPointerDown={(e) => drag(e, win, 'move')} onDoubleClick={(e) => { if (!list && !(e.target as HTMLElement).closest('button')) change(win.id, { max: !win.max }); }}>
        <b>{title}</b>
        {list ? <FullscreenButton /> : <>
          <button type="button" aria-label={`Put ${title} away`} title="Minimise" onClick={() => change(win.id, { min: true })}><svg viewBox="0 0 12 12"><path d="M2 9h8" /></svg></button>
          <button type="button" aria-label={win.max ? 'Restore size' : 'Fill the page'} title={win.max ? 'Restore' : 'Maximise'} onClick={() => change(win.id, { max: !win.max })}><svg viewBox="0 0 12 12"><path d={win.max ? 'M2 4.5h5.5V10H2zM4.5 4.5V2H10v5.5H7.5' : 'M2 2h8v8H2z'} /></svg></button>
          <button type="button" className="x" aria-label={`Close ${title}`} title="Close" onClick={() => close(win.id)}><svg viewBox="0 0 12 12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button>
        </>}
      </div>
      <div className="win-body">{children}</div>
      {win.max ? null : (['n', 'e', 's', 'w', 'se', 'sw'] as Edge[]).map((d) => <i key={d} className={`grip ${d}`} onPointerDown={(e) => drag(e, win, d)} />)}
    </section>
  );
}

/** The page on a computer: the list in one window and every open chat in its own, the way the desktop apps work. */
export function Desk({ children }: { children: ReactNode }) {
  const wins = useDesk((s) => s.wins);
  const rooms = useStore((s) => s.rooms);
  const loaded = useStore((s) => s.roomsLoaded);
  const me = useStore((s) => s.me)!;
  const { refit, close, open } = useDesk.getState();
  useEffect(() => { window.addEventListener('resize', refit); refit(); return () => window.removeEventListener('resize', refit); }, [refit]);
  // A chat that was left or deleted, here or on another device, takes its window with it.
  useEffect(() => { if (loaded) for (const w of wins) if (w.id !== LIST && !rooms.some((r) => r.id === w.id)) close(w.id); }, [loaded, rooms, wins, close]);
  const active = front(wins);
  const away = wins.filter((w) => w.min);
  return (
    <div className="desk">
      {wins.map((w) => {
        if (w.id === LIST) return <Frame key={w.id} win={w} title="Hearth Live Messenger" active={active?.id === w.id}>{children}</Frame>;
        const room = rooms.find((r) => r.id === w.id);
        return room ? <Frame key={w.id} win={w} title={roomTitle(room, me.id)} active={active?.id === w.id}><ChatScreen roomId={w.id} onBack={() => close(w.id)} onClose={() => close(w.id)} wide active={active?.id === w.id} /></Frame> : null;
      })}
      {away.length ? (
        <div className="desk-away">
          {away.map((w) => {
            const room = rooms.find((r) => r.id === w.id);
            return room ? <button key={w.id} type="button" onClick={() => open(w.id)}><Avatar user={roomPeer(room, me.id)} name={roomTitle(room, me.id)} src={room.avatar} size={24} presence={roomPresence(room, me.id)} /><span>{roomTitle(room, me.id)}</span>{room.unread ? <span className="badge">{room.unread}</span> : null}</button> : null;
          })}
        </div>
      ) : null}
    </div>
  );
}
