import { hideText } from '../lib/quiet';
import { useCallback, useEffect, useRef, useState } from 'react';
import { realtime } from '../lib/realtime';
import { useStore } from '../lib/store';
import { useDesk } from '../lib/desk';
import { watchIdle } from '../lib/idle';
import { watchOnScreen } from '../lib/onScreen';
import { usePrefs } from '../lib/prefs';
import { desktopCloseChatWindows, desktopCloseWindow, desktopLayout, desktopOpenChat, desktopReady, desktopSetTitle, isDesktop, isSoloWindow } from '../lib/desktop';
import { roomTitle } from '../lib/format';
import { applyLook } from '../lib/theme';
import { onUpdateReady, reloadForUpdate } from '../lib/update';
import { CallScreen, RingCard } from './Call';
import { ChatList } from './ChatList';
import { ChatScreen } from './ChatScreen';
import { Alarm } from './Alarm';
import { Desk } from './Desk';
import type { Tab } from './Home';
import { Login } from './Login';
import { People } from './People';
import { Settings } from './Settings';
import { tryAgain, useBackup } from '../lib/backupSync';
import { EarlierPassword } from './Backup';
import { FirstLook } from './FirstLook';
import { useAppearanceSetup } from '../lib/appearanceSetup';

interface Route { tab: Tab; chatId: string | null }

function parse(hash: string, last: Tab): Route {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'chat' && parts[1]) return { tab: last, chatId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'people' || parts[0] === 'settings') return { tab: parts[0], chatId: null };
  return { tab: 'chats', chatId: null };
}

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 900px)');
    const on = (): void => setWide(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * The chat inside a window of its own. That window starts with nothing loaded, so the chat is not in its list yet: it asks again (the first ask
 * can fail or be slow, on a slow machine especially) instead of saying "not available" for good, and offers to try again.
 */
function SoloChat({ roomId }: { roomId: string }) {
  const known = useStore((s) => s.rooms.some((r) => r.id === roomId));
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (known) return;
    const t = window.setTimeout(() => { void useStore.getState().loadRooms(); setTries((n) => n + 1); }, tries === 0 ? 700 : 2500);
    return () => window.clearTimeout(t);
  }, [known, tries]);
  if (!known) {
    return (
      <div className="empty-main">
        {tries < 6 ? 'Opening this chat…' : <><span>This chat could not be opened.</span><button type="button" className="btn" onClick={() => setTries(0)}>Try again</button></>}
      </div>
    );
  }
  return <ChatScreen roomId={roomId} onBack={desktopCloseWindow} onClose={desktopCloseWindow} wide />;
}

/** The line at the bottom of the list. "Connecting" waits a moment, so a short drop does not flicker. */
function StatusLine() {
  const online = useStore((s) => s.online);
  const linked = useStore((s) => s.connected);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (linked && online) { setSlow(false); return; }
    const t = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(t);
  }, [linked, online]);
  const backup = useBackup((s) => s.now);
  if (backup === 'restoring') return <div className="status-line" role="status"><span>Restoring your backup</span><progress /></div>;
  if (backup === 'failed') return <div className="status-line bad" role="status"><i data-state="bad" /><span>Couldn't restore your backup</span><button type="button" onClick={() => void tryAgain()}>Try again</button></div>;
  return <div className="status-line" role="status"><i data-state={!slow ? 'on' : online ? 'wait' : 'off'} /><span>{!slow ? `Connected · ${location.host}` : online ? 'Connecting…' : 'Offline'}</span></div>;
}

export function App() {
  const setup = useAppearanceSetup();
  const boot = useStore((s) => s.boot);
  useEffect(() => { if (boot === 'ready' && setup.pending) setup.finish(); }, [boot, setup.pending, setup.finish]);
  const toast = useStore((s) => s.toast);
    const chatWindows = usePrefs((s) => s.desktopChatWindows);
  const theme = usePrefs((s) => s.theme);
  const accent = usePrefs((s) => s.accent);
  const wallpaper = usePrefs((s) => s.wallpaper);
  const doodles = usePrefs((s) => s.doodles);
  const wallpaperDim = usePrefs((s) => s.wallpaperDim);
  const wallpaperPhoto = usePrefs((s) => s.wallpaperPhoto);
  const compact = usePrefs((s) => s.compact);
  const framed = usePrefs((s) => s.framedTiles);
  useEffect(() => { document.documentElement.dataset.tiles = framed ? 'framed' : 'plain'; }, [framed]);
  const showText = usePrefs((s) => s.showText);
  useEffect(() => { void hideText(!showText); }, [showText]);
  useEffect(() => { document.documentElement.dataset.size = compact ? 'compact' : 'comfortable'; }, [compact]);
  const wide = useWide();
  const [last, setLast] = useState<Tab>('chats');
  const [hash, setHash] = useState(location.hash);
  const [update, setUpdate] = useState(false);

  useEffect(() => { void applyLook({ theme, accent, wallpaper, doodles, wallpaperDim }); }, [theme, accent, wallpaper, doodles, wallpaperDim, wallpaperPhoto]);
  useEffect(() => {
    if (theme !== 'system') return;
    const q = window.matchMedia('(prefers-color-scheme: dark)');
    const on = (): void => { void applyLook({ theme, accent, wallpaper, doodles, wallpaperDim }); };
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, [theme, accent, wallpaper, doodles, wallpaperDim]);
  useEffect(() => { void useStore.getState().init(); watchIdle(); watchOnScreen(); onUpdateReady(() => setUpdate(true)); }, []);
  useEffect(() => {
    const on = (): void => setHash(location.hash);
    window.addEventListener('hashchange', on);
    const sw = (e: MessageEvent): void => { const d = e.data as { type?: string; roomId?: string } | undefined; if (d?.type === 'OPEN_ROOM' && d.roomId) location.hash = `#/chat/${d.roomId}`; if (d?.type === 'NEWS') realtime.check(); };
    navigator.serviceWorker?.addEventListener('message', sw);
    return () => { window.removeEventListener('hashchange', on); navigator.serviceWorker?.removeEventListener('message', sw); };
  }, []);

  const route = parse(hash, last);
  useEffect(() => { if (!route.chatId) setLast(route.tab); }, [route.chatId, route.tab]);

  const go = useCallback((h: string) => { if (location.hash === h) setHash(h); else location.hash = h; }, []);
  // The desktop app opens each chat in a window of its own unless that is switched off in Settings.
  const openChatWindow = useCallback((id: string) => {
    const st = useStore.getState();
    const room = st.rooms.find((r) => r.id === id);
    desktopOpenChat(id, room && st.me ? roomTitle(room, st.me.id) : 'Hearth Live Messenger');
  }, []);
  const openChat = useCallback((id: string) => {
    if (isDesktop() && !isSoloWindow() && usePrefs.getState().desktopChatWindows) openChatWindow(id);
    else go(`#/chat/${encodeURIComponent(id)}`);
  }, [go, openChatWindow]);
  // On a computer a chat opens in a window on the page, so a link to one becomes a window and the address goes back to the list.
  const desk = wide && !isDesktop() && boot === 'ready';
  useEffect(() => {
    if (!desk || !route.chatId) return;
    useDesk.getState().open(route.chatId);
    history.replaceState(null, '', `#/${last === 'chats' ? '' : last}`);
    setHash(location.hash);
  }, [desk, route.chatId, last]);
  const openTab = useCallback((t: Tab) => go(t === 'chats' ? '#/' : `#/${t}`), [go]);
  const solo = isSoloWindow();
  // With a window per chat the main window is only the list, so it is kept thin and has no empty pane beside it.
  const listOnly = isDesktop() && !solo && chatWindows;
  useEffect(() => {
    if (boot === 'loading') return;
    desktopReady();
    if (!solo) desktopLayout(boot === 'signedOut' || listOnly);
  }, [boot, solo, listOnly]);
  const soloRoom = useStore((s) => (solo && route.chatId ? s.rooms.find((r) => r.id === route.chatId) : undefined));
  const myId = useStore((s) => s.me?.id);
  useEffect(() => { if (soloRoom && myId) desktopSetTitle(roomTitle(soloRoom, myId)); }, [soloRoom, myId]);
  // Switching "Chats in their own windows" merges or splits what is open: off brings the open chat windows' chats back into this window
  // (the one in use is shown), on pops the chat shown here out into a window of its own.
  const wasWindows = useRef(chatWindows);
  const chatNow = useRef('');
  // The chat last shown here, even while Settings (where the switch is) is on screen.
  if (route.chatId) chatNow.current = route.chatId;
  useEffect(() => {
    if (wasWindows.current === chatWindows) return;
    wasWindows.current = chatWindows;
    if (!isDesktop() || solo) return;
    if (chatWindows) {
      const id = chatNow.current;
      if (id) { openChatWindow(id); if (location.hash.startsWith('#/chat/')) location.hash = '#/'; }
    } else {
      void desktopCloseChatWindows().then((ids) => { if (ids[0]) location.hash = `#/chat/${encodeURIComponent(ids[0])}`; });
    }
  }, [chatWindows, solo, openChatWindow]);
  const back = useCallback(() => go(`#/${last === 'chats' ? '' : last}`), [go, last]);

  if (boot === 'loading') return <div className="app" aria-busy="true"><div className="empty-main"><img src="/icons/icon-192.png" alt="" />Hearth Live Messenger</div></div>;
  if (boot === 'signedOut' && setup.pending) return <FirstLook onDone={setup.finish} />;
  if (boot === 'signedOut') return <><Login />{toast ? <div className="toast" role="status">{toast.text}</div> : null}</>;

  // A chat window of the desktop app: just the one chat, no list and no tabs.
  if (solo && route.chatId) {
    return (
      <div className="app solo" data-screen="chat">
        <main className="pane-main">
          <SoloChat key={route.chatId} roomId={route.chatId} />
        </main>
        <CallScreen />
        <Alarm />
        {toast ? <div className="toast" role="status" aria-live="polite">{toast.text}</div> : null}
      </div>
    );
  }

  const list = (
    <div className="pane-list">
      {/* Ordinary content in the list, not a floating bar: ad blockers hide fixed bottom banners,
          and this is a browser refresh, not an advertisement. */}
      {update ? <div className="top-note sync-note" role="status"><span style={{ flex: 1 }}>A new version is ready.</span><button type="button" onClick={reloadForUpdate}>Reload</button></div> : null}
      {route.tab === 'chats' ? <ChatList activeId={route.chatId} onOpen={openChat} onTab={openTab} /> : route.tab === 'people' ? <People onOpenChat={openChat} onTab={openTab} /> : <Settings onTab={openTab} onOpen={openChat} />}
      <StatusLine />
    </div>
  );

  return (
    <div className={listOnly ? 'app list-only' : desk ? 'app on-desk' : 'app'} data-screen={route.chatId && !listOnly && !desk ? 'chat' : 'list'}>
      {desk ? <Desk>{list}</Desk> : list}
      {!desk && !listOnly && route.chatId ? <main className="pane-main"><ChatScreen key={route.chatId} roomId={route.chatId} onBack={back} onClose={back} wide={wide} /></main> : null}
      <EarlierPassword />
      <RingCard />
      <CallScreen />
      <Alarm />
      {toast ? <div className="toast" role="status" aria-live="polite">{toast.text}</div> : null}
    </div>
  );
}
