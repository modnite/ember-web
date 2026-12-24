import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { usePrefs } from '../lib/prefs';
import { desktopCloseChatWindows, desktopCloseWindow, desktopLayout, desktopOpenChat, desktopReady, desktopSetTitle, isDesktop, isSoloWindow } from '../lib/desktop';
import { roomTitle } from '../lib/format';
import { applyLook } from '../lib/theme';
import { onUpdateReady, reloadForUpdate } from '../lib/update';
import { CallScreen, RingCard } from './Call';
import { ChatList } from './ChatList';
import { ChatScreen } from './ChatScreen';
import { Icon, type IconName } from './kit';
import { Login } from './Login';
import { People } from './People';
import { Settings } from './Settings';
import { FirstLook } from './FirstLook';
import { useAppearanceSetup } from '../lib/appearanceSetup';

type Tab = 'chats' | 'people' | 'settings';
interface Route { tab: Tab; chatId: string | null }

function parse(hash: string, last: Tab): Route {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'chat' && parts[1]) return { tab: last, chatId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'people' || parts[0] === 'settings') return { tab: parts[0], chatId: null };
  return { tab: 'chats', chatId: null };
}

const NAV: [Tab, string, IconName][] = [['chats', 'Chats', 'chat'], ['people', 'People', 'people'], ['settings', 'Settings', 'settings']];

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

export function App() {
  const setup = useAppearanceSetup();
  const boot = useStore((s) => s.boot);
  useEffect(() => { if (boot === 'ready' && setup.pending) setup.finish(); }, [boot, setup.pending, setup.finish]);
  const toast = useStore((s) => s.toast);
  const online = useStore((s) => s.online);
  const rooms = useStore((s) => s.rooms);
  const requests = useStore((s) => s.contacts.incoming.length);
  const chatWindows = usePrefs((s) => s.desktopChatWindows);
  const theme = usePrefs((s) => s.theme);
  const accent = usePrefs((s) => s.accent);
  const wallpaper = usePrefs((s) => s.wallpaper);
  const doodles = usePrefs((s) => s.doodles);
  const wallpaperDim = usePrefs((s) => s.wallpaperDim);
  const wallpaperPhoto = usePrefs((s) => s.wallpaperPhoto);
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
  useEffect(() => { void useStore.getState().init(); onUpdateReady(() => setUpdate(true)); }, []);
  useEffect(() => {
    const on = (): void => setHash(location.hash);
    window.addEventListener('hashchange', on);
    const sw = (e: MessageEvent): void => { const d = e.data as { type?: string; roomId?: string } | undefined; if (d?.type === 'OPEN_ROOM' && d.roomId) location.hash = `#/chat/${d.roomId}`; };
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
        {toast ? <div className="toast" role="status" aria-live="polite">{toast.text}</div> : null}
      </div>
    );
  }

  const unread = rooms.filter((r) => !r.archived).reduce((n, r) => n + r.unread, 0);
  const chatOpen = !!route.chatId;
  const screen = chatOpen && !listOnly ? 'chat' : 'list';
  const nav = (
    <nav className="bottom-nav" aria-label="Sections">
      {NAV.map(([tab, label, icon]) => (
        <button key={tab} type="button" aria-current={route.tab === tab ? 'page' : undefined} onClick={() => go(tab === 'chats' ? '#/' : `#/${tab}`)}>
          <span className="pill"><Icon name={icon} />{tab === 'chats' && unread > 0 ? <span className="badge">{unread > 99 ? '99+' : unread}</span> : null}{tab === 'people' && requests > 0 ? <span className="badge">{requests}</span> : null}</span>
          {label}
        </button>
      ))}
    </nav>
  );

  return (
    <div className={listOnly ? 'app list-only' : 'app'} data-screen={screen}>
      <div className="pane-list">
        {/* Ordinary content in the list, not a floating bar: ad blockers hide fixed bottom banners,
            and this is a browser refresh, not an advertisement. */}
        {update ? <div className="top-note sync-note" role="status"><span style={{ flex: 1 }}>A new version is ready.</span><button type="button" onClick={reloadForUpdate}>Reload</button></div> : null}        {!online ? <div className="top-note" role="status">You are offline. Messages wait until you are back.</div> : null}
        {route.tab === 'chats' ? <ChatList activeId={route.chatId} onOpen={openChat} onOpenWindow={isDesktop() ? openChatWindow : undefined} /> : route.tab === 'people' ? <People onOpenChat={openChat} /> : <Settings />}
        {nav}
      </div>
      {listOnly ? null : <main className="pane-main">
        {route.chatId ? <ChatScreen key={route.chatId} roomId={route.chatId} onBack={back} onClose={back} wide={wide} /> : wide ? <div className="empty-main"><img src="/icons/icon-192.png" alt="" /><p>Pick a chat, or start a new one.</p></div> : null}
      </main>}
      <RingCard />
      <CallScreen />
      {toast ? <div className="toast" role="status" aria-live="polite">{toast.text}</div> : null}
    </div>
  );
}
