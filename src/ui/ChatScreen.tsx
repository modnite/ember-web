import { keepCapture } from '../lib/keepCapture';
import { STORED } from '../lib/storedNames';
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { startCall } from '../lib/call';
import { windowShakes } from '../lib/desktop';
import { clock, dayLabel, isSticker, presenceOf, roomPeer, roomPresence, roomTitle, sameDay, STATUS_WORDS } from '../lib/format';
import { fromHtml, oneLine, parseMessage, strip, type Block, type Span } from '../lib/formatting';
import { hush, say } from '../lib/speech';
import { usePrefs } from '../lib/prefs';
import { openChats, useStore } from '../lib/store';
import type { LinkPreview, Message, Room, User, RoomMediaItem } from '../lib/types';
import { isMuted } from '../lib/mute';
import { Avatar, Confirm, Drawer, Icon, IconButton, MenuItem, NudgeIcon, Pop, Sheet } from './kit';
import { ChatPins, ChatSearch, PinBar } from './ChatFinds';
import { SharedMedia } from './SharedMedia';
import { addFav } from '../lib/favourites';
import { CHUNK, KEEP } from '../lib/held';
import { keepSticker, sendSticker } from '../lib/stickers';
import { quickReactions } from '../lib/emojiUse';
import { isJumbo } from '../lib/emoji';
import { Emoji, EmojiText } from './EmojiText';
import { EmojiPicker, MediaPanel } from './MediaPanel';
import { AttachmentView, attachmentBlob, kind } from './media';
import { MediaViewer, viewable } from './MediaViewer';
import { Recorder } from './Recorder';
import { busyLine } from '../lib/sending';
import { voiceNotesOff, withoutHiddenVoiceNotes } from '../lib/voiceNotes';
import { insertMention, mentionMatches, mentionTrigger, splitMentions, type Person } from '../lib/mentions';
import { RoomInfo } from './RoomInfo';
import { isViewable, SendScreen } from './SendScreen';

const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;

/** A stretch of words in its styles. A member named after @ is highlighted, and yours stands out more. */
function Words({ spans, members, meId }: { spans: Span[]; members: Person[]; meId: string }) {
  return (
    <>
      {spans.map((s, i) => {
        let body: ReactNode = s.code || s.link ? <EmojiText text={s.text} /> : splitMentions(s.text, members).map((piece, j) => (piece.mention
          ? <span key={j} className={`mention${piece.mention.id === meId ? ' me' : ''}`}>{piece.text}</span>
          : <EmojiText key={j} text={piece.text} />));
        if (s.code) body = <code>{body}</code>;
        if (s.link) body = <a href={s.link} target="_blank" rel="noopener noreferrer nofollow">{body}</a>;
        if (s.strike) body = <s>{body}</s>;
        if (s.italic) body = <em>{body}</em>;
        if (s.bold) body = <strong>{body}</strong>;
        return <Fragment key={i}>{body}</Fragment>;
      })}
    </>
  );
}

/** A message's text with its formatting: headings, lists, quotes and code as blocks, everything else inline. */
const Formatted = memo(function Formatted({ text, members, meId }: { text: string; members: Person[]; meId: string }) {
  const blocks = useMemo(() => parseMessage(text), [text]);
  const words = (b: Block): ReactNode => <Words spans={b.spans} members={members} meId={meId} />;
  if (blocks.length === 1 && blocks[0]!.kind === 'text') return words(blocks[0]!);
  return (
    <>
      {blocks.map((b, i) => (
        <div key={i} className={`f-${b.kind}${b.kind === 'heading' ? ` h${b.level}` : ''}${b.gap ? ' f-gap' : ''}`} style={b.kind === 'item' && b.level ? { marginLeft: 14 * b.level } : undefined}>
          {b.kind === 'item' ? <><i>{b.marker}</i><span>{words(b)}</span></> : b.kind === 'code' ? <pre>{words(b)}</pre> : words(b)}
        </div>
      ))}
    </>
  );
});
const NOBODY: Person[] = [];

const previews = new Map<string, LinkPreview | null | Promise<LinkPreview | null>>();
function usePreview(text: string, enabled: boolean): LinkPreview | null {
  const url = enabled ? text.match(URL_RE)?.[0] : undefined;
  const [p, setP] = useState<LinkPreview | null>(null);
  useEffect(() => {
    if (!url) return;
    let dead = false;
    let cached = previews.get(url);
    if (cached === undefined) {
      cached = api.preview(url).then((r) => r.preview).catch(() => null);
      previews.set(url, cached);
      void cached.then((v) => previews.set(url, v));
    }
    void Promise.resolve(cached).then((v) => { if (!dead) setP(v); });
    return () => { dead = true; };
  }, [url]);
  return p;
}

interface BubbleProps {
  m: Message;
  room: Room;
  meId: string;
  mine: boolean;
  first: boolean;
  /** The line above a run of messages: "Mira says:". Empty for none. */
  says: string;
  text: { text: string; locked: boolean; failed: boolean };
  quoteText: string;
  status: 'sending' | 'failed' | 'sent' | 'read';
  onMenu: (m: Message, x: number, y: number) => void;
  /** Start picking several messages with this one. */
  onPick: (m: Message) => void;
  /** Add or remove this message while several are picked. */
  onToggle: (m: Message) => void;
  onReply: (m: Message) => void;
  onQuickForward: (m: Message) => void;
  selected: boolean;
  selecting: boolean;
  onOpenMedia: (id: string) => void;
  onJump: (id: string) => void;
  onRetry: (m: Message) => void;
  onDiscard: (m: Message) => void;
  onReact: (m: Message, e: string) => void;
}

const Bubble = memo(function Bubble({ m, room, meId, mine, first, says, text, quoteText, status, onMenu, onPick, onToggle, onReply, onQuickForward, selected, selecting, onOpenMedia, onJump, onRetry, onDiscard, onReact }: BubbleProps) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const longFired = useRef(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; on: boolean; dx: number } | null>(null);
  const suppressClick = useRef(false);
  const deleted = !!m.deletedAt;
  const sticker = m.attachments.length === 1 && isSticker(m.attachments[0]!) && !text.text;
  // Pictures, videos and stickers have a round forward button beside them, on the side facing the middle of the screen.
  const quick = !deleted && !selecting && m.attachments.length > 0 && m.attachments.every((a) => /^(image|video)\//.test(a.mime) || isSticker(a));
  const preview = usePreview(text.text, !room.encrypted && !deleted);
  // A picture or video sent alone carries its time on the picture, in a small dark pill, as in the Android app.
  const mediaOnly = !deleted && !text.locked && !text.text && !m.replyTo && !m.forwarded && m.attachments.length > 0 && m.attachments.every((x) => /^(image|video)\//.test(x.mime) && !isSticker(x));
  const sender = m.user as User | undefined;

  const cancel = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const counts = useMemo(() => {
    const map = new Map<string, { n: number; me: boolean }>();
    for (const r of m.reactions) {
      const e = map.get(r.emoji) ?? { n: 0, me: false };
      e.n++;
      if (r.user_id === meId) e.me = true;
      map.set(r.emoji, e);
    }
    return [...map.entries()];
  }, [m.reactions, meId]);

  const body = deleted ? 'This message was deleted' : text.locked ? 'Sealed message. Set up encryption to read it.' : text.failed ? 'This message could not be read.' : text.text;

  return (
    <>
      {says ? <div className={`says${mine ? ' mine' : ''}`}>{says}</div> : null}
      <div
        ref={rowRef}
        className={`bubble-row ${mine ? 'mine' : 'theirs'}${first ? ' gap' : ' tight'}${selected ? ' selected' : ''}`}
        data-id={m.id}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' || deleted || selecting) return;
          swipe.current = { x: e.clientX, y: e.clientY, on: false, dx: 0 };
        }}
        onPointerMove={(e) => {
          const s = swipe.current;
          const row = rowRef.current;
          if (!s || !row) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (!s.on) {
            if (dx > 12 && dx > Math.abs(dy) * 1.5) { s.on = true; cancel(); row.setPointerCapture?.(e.pointerId); }
            else if (Math.abs(dy) > 12) { swipe.current = null; return; }
          }
          if (s.on) {
            s.dx = Math.min(140, Math.max(0, dx));
            row.style.transition = 'none';
            row.style.transform = `translateX(${s.dx}px)`;
          }
        }}
        onPointerUp={() => {
          const s = swipe.current;
          swipe.current = null;
          const row = rowRef.current;
          if (!s?.on || !row) return;
          row.style.transition = 'transform 0.2s';
          row.style.transform = '';
          suppressClick.current = true;
          window.setTimeout(() => { suppressClick.current = false; }, 60);
          if (s.dx > 90) { if (navigator.vibrate) navigator.vibrate(12); onReply(m); }
        }}
        onPointerCancel={() => {
          swipe.current = null;
          const row = rowRef.current;
          if (row) { row.style.transition = 'transform 0.2s'; row.style.transform = ''; }
        }}
      >
        {mine && quick ? <button type="button" className="quick-fwd" aria-label="Forward" title="Forward" onClick={() => onQuickForward(m)}><Icon name="forward" /></button> : null}
        <div
          className={`bubble${deleted ? ' deleted' : ''}${sticker ? ' sticker' : ''}${m.attachments.length && !deleted ? ' has-media' : ''}${mediaOnly ? ' media-only' : ''}${status === 'sending' ? ' pending' : ''}${status === 'failed' ? ' failed' : ''}`}
          role="group"
          title={mine ? undefined : clock(m.createdAt)}
          aria-label={`${mine ? 'You' : sender?.displayName ?? 'Someone'}, ${clock(m.createdAt)}`}
          tabIndex={0}
          onContextMenu={(e) => { e.preventDefault(); onMenu(m, e.clientX, e.clientY); }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'ContextMenu') { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); onMenu(m, r.left + 12, r.bottom); } }}
          onClickCapture={(e) => {
            // While several are picked, a tap anywhere on a message (a picture too) adds or removes it.
            if (!selecting || deleted) return;
            e.stopPropagation();
            e.preventDefault();
            onToggle(m);
          }}
          onClick={(e) => {
            if (deleted || suppressClick.current) return;
            if (longFired.current) { longFired.current = false; return; }
            // Links, pictures, the voice player and the quote keep their own taps; selecting text with the mouse is not a tap either.
            if ((e.target as HTMLElement).closest('a, button, audio, video, input, textarea, select, .audio, .quote')) return;
            if (window.getSelection()?.toString()) return;
            // With a mouse a plain click does nothing; the menu is on the right button, as on the desktop.
            if ((e.nativeEvent as PointerEvent).pointerType !== 'mouse') onMenu(m, e.clientX, e.clientY);
          }}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' || deleted) return;
            start.current = { x: e.clientX, y: e.clientY };
            cancel();
            longFired.current = false;
            timer.current = window.setTimeout(() => { timer.current = null; longFired.current = true; if (navigator.vibrate) navigator.vibrate(12); onPick(m); }, 420);
          }}
          onPointerMove={(e) => { if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) cancel(); }}
          onPointerUp={cancel}
          onPointerCancel={cancel}
          onPointerLeave={cancel}
        >
          {m.forwarded && !deleted ? <div className="fwd">Forwarded</div> : null}
          {m.replyTo && !deleted ? (
            <div className="quote" role="button" tabIndex={0} onClick={() => onJump(m.replyTo!.id)} onKeyDown={(e) => { if (e.key === 'Enter') onJump(m.replyTo!.id); }}>
              <b>{m.replyTo.userId === meId ? 'You' : room.members.find((u) => u.id === m.replyTo!.userId)?.displayName ?? 'Someone'}: </b>
              <span>{m.replyTo.deleted ? 'This message was deleted' : <EmojiText text={quoteText} />}</span>
            </div>
          ) : null}
          {!deleted ? m.attachments.map((a) => <div key={a.id} style={{ marginBottom: 2 }}><AttachmentView a={a} roomId={m.roomId} onOpen={(att) => onOpenMedia(att.id)} /></div>) : null}
          {body ? <div className={`text${!deleted && !text.locked && !text.failed && !m.attachments.length && isJumbo(body) ? ' jumbo' : ''}`}>{deleted || text.locked || text.failed ? body : <Formatted text={body} members={room.kind === 'group' ? room.members : NOBODY} meId={meId} />}</div> : null}
          {preview && (preview.title || preview.image) ? (
            <a className="link-card" href={preview.url} target="_blank" rel="noopener noreferrer nofollow">
              {preview.image ? <img src={preview.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
              <div>{preview.siteName ? <small>{preview.siteName}</small> : null}<b>{preview.title}</b>{preview.description ? <span>{preview.description}</span> : null}</div>
            </a>
          ) : null}
          {mine || (m.editedAt && !deleted) || mediaOnly ? <span className="meta">
            {m.editedAt && !deleted ? <span>edited</span> : null}
            {mine || mediaOnly ? <span>{clock(m.createdAt)}</span> : null}
            {mine && !deleted ? <Icon name={status === 'sending' ? 'clock' : status === 'read' ? 'doneAll' : 'check'} className={status === 'read' ? 'read' : undefined} /> : null}
          </span> : null}
          <div style={{ clear: 'both' }} />
        </div>
        {!mine && quick ? <button type="button" className="quick-fwd" aria-label="Forward" title="Forward" onClick={() => onQuickForward(m)}><Icon name="forward" /></button> : null}
      </div>
      {counts.length > 0 && !deleted ? (
        <div className={`reactions${mine ? ' mine' : ''}`}>
          {counts.map(([emoji, c]) => (
            <button key={emoji} type="button" className={`reaction${c.me ? ' me' : ''}`} aria-label={`${emoji} ${c.n}${c.me ? ', yours' : ''}`} onClick={() => onReact(m, emoji)}><Emoji emoji={emoji} />{c.n > 1 ? <small>{c.n}</small> : null}</button>
          ))}
        </div>
      ) : null}
      {status === 'failed' ? (
        <div className="retry-line">Not sent.<button type="button" onClick={() => onRetry(m)}>Try again</button><button type="button" onClick={() => onDiscard(m)}>Delete</button></div>
      ) : null}
    </>
  );
});

export function ChatScreen({ roomId, onBack, onClose, wide, active = true }: { roomId: string; onBack: () => void; onClose: () => void; wide: boolean; active?: boolean }) {
  const store = useStore();
  const { me, rooms, messages, pending, history, typing, sending, e2ee, openRoom, send, sendFiles, events, replyTo, activeCalls } = store;
  const editing = store.editing?.roomId === roomId ? store.editing : null;
  const room = rooms.find((r) => r.id === roomId);
  const list = messages[roomId];
  // Far back in the chat the newest messages are held, but not on screen.
  const newest = useStore((s) => s.newest[roomId]);
  const inPast = !!newest;
  const enterSends = usePrefs((s) => s.enterSends);
  const spell = usePrefs((s) => s.spellcheck);

  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [below, setBelow] = useState(false);
  // Scrolled up away from the newest message: a button takes you back down, as in the Android app.
  const [away, setAway] = useState(false);
  const [menu, setMenu] = useState<{ m: Message; x: number; y: number } | null>(null);
  const [fwd, setFwd] = useState<Message[] | null>(null);
  const [del, setDel] = useState<Message[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => { setPicked([]); }, [roomId]);
  useEffect(() => {
    if (!picked.length) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') setPicked([]); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked.length]);
  const [viewer, setViewer] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [attach, setAttach] = useState(false);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [finding, setFinding] = useState<'search' | 'pins' | 'shared' | null>(null);
  const closeMore = useCallback(() => setMore(null), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [panel, setPanel] = useState(false);
  const nudgeButton = usePrefs((s) => s.nudgeButton);
  const nudgedAt = useStore((s) => s.nudgeAt[roomId] ?? 0);
  const [shaking, setShaking] = useState(false);
  useEffect(() => {
    // The desktop app shakes the whole window instead.
    if (windowShakes() || !nudgedAt || Date.now() - nudgedAt > 1500) return;
    // Off and on again, so a second nudge shakes the chat again instead of joining the first shake.
    setShaking(false);
    const raf = window.requestAnimationFrame(() => setShaking(true));
    const t = window.setTimeout(() => setShaking(false), 800);
    return () => { window.cancelAnimationFrame(raf); window.clearTimeout(t); };
  }, [nudgedAt]);
  const [moreReact, setMoreReact] = useState<Message | null>(null);
  const [draft, setDraft] = useState('');
  const [caret, setCaret] = useState(0);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [looking, setLooking] = useState<File[] | null>(null);
  const [recording, setRecording] = useState(false);
  /** What I send goes to the end, also when I was reading far back. */
  const followNow = (): void => { stick.current = true; store.toNewest(roomId); };
  const record = (): void => { followNow(); const off = store.sayVoiceNotesOff(roomId); if (!off || room?.kind === 'group') setRecording(true); };
  const closeDrawer = useCallback(() => { setPanel(false); setAttach(false); }, []);
  const way = (label: string, icon: React.ReactNode, act: () => void): React.ReactNode => <button type="button" onClick={() => { setAttach(false); act(); }}><span>{icon}</span>{label}</button>;
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);
  const clip = useRef<HTMLButtonElement>(null);
  const says = usePrefs((s) => s.says);

  useEffect(() => {
    openChats.add(roomId);
    void useStore.getState().peekRoom(roomId);
    stick.current = true;
    setDraft(window.localStorage?.getItem(`${STORED}.draft.${roomId}`) ?? '');
    setFiles([]);
    setInfo(false);
    return () => {
      openChats.delete(roomId);
      const st = useStore.getState();
      if (st.editing?.roomId === roomId) st.setEditing(null);
      if (st.activeRoomId === roomId) void openRoom(null);
    };
  }, [roomId, openRoom]);
  // In front, the chat counts as being read; behind another window it does not.
  useEffect(() => {
    if (active) void openRoom(roomId);
    else if (useStore.getState().activeRoomId === roomId) void openRoom(null);
  }, [active, roomId, openRoom]);

  // Drafts survive switching chats and reloads, as they do in the Android app.
  useEffect(() => {
    try {
      if (draft) localStorage.setItem(`${STORED}.draft.${roomId}`, draft);
      else localStorage.removeItem(`${STORED}.draft.${roomId}`);
    } catch {
      /* storage blocked: the draft only lives while the chat is open */
    }
  }, [draft, roomId]);

  const toBottom = useCallback((smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Follow new messages when already at the bottom (or when I sent one); otherwise offer a button.
  // Nudges and room notices are not messages: they arrive in their own list, so they need their own
  // trigger or a nudge lands below the fold and you have to scroll to see who nudged you.
  const recentEvents = events[roomId];
  const noticeKey = recentEvents && recentEvents.length ? recentEvents[recentEvents.length - 1]!.id : '';
  const lastId = useRef<string | null>(null);
  /** The topmost message in view and where it stands, so it can be put back there when the chat changes above it. */
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const noteAnchor = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const all = el.querySelectorAll<HTMLElement>('[data-id]');
    const edge = el.getBoundingClientRect().top;
    let lo = 0;
    let hi = all.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (all[mid]!.getBoundingClientRect().bottom <= edge) lo = mid + 1;
      else hi = mid;
    }
    const row = all[lo];
    anchor.current = row ? { id: row.dataset.id!, top: row.getBoundingClientRect().top - edge } : null;
  }, []);
  const holdStill = useCallback(() => {
    const el = scroller.current;
    const row = anchor.current && el?.querySelector(`[data-id="${CSS.escape(anchor.current.id)}"]`);
    if (!el || !row || !anchor.current) return;
    const moved = row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.current.top;
    if (Math.abs(moved) >= 1) el.scrollTop += moved;
  }, []);
  useLayoutEffect(() => {
    if (!list) return;
    const end = (newest ?? list).at(-1);
    const came = end && end.id !== lastId.current;
    if (lastId.current === null || (stick.current && !newest) || (came && end.userId === me?.id && !newest)) {
      toBottom();
      if (list.length >= KEEP + 2 * CHUNK) store.trim(roomId);
    } else {
      holdStill();
      if (came) setBelow(true);
    }
    lastId.current = end?.id ?? '';
  }, [list, newest, me?.id, toBottom, holdStill, noticeKey, roomId]);
  useEffect(() => useStore.getState().reading(roomId), [roomId]);
  // A nudge while the reader is at the bottom scrolls it into view; while they are scrolled up it does
  // not drag them, which is the same rule messages follow.
  useLayoutEffect(() => {
    if (stick.current) toBottom();
  }, [noticeKey, toBottom]);
  useEffect(() => { lastId.current = null; setBelow(false); setAway(false); }, [roomId]);

  // A link preview arrives after its message and makes the chat taller: stay at the newest message.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let tall = el.scrollHeight;
    const seen = new MutationObserver(() => {
      if (el.scrollHeight === tall) return;
      tall = el.scrollHeight;
      if (stick.current) toBottom();
      else holdStill();
    });
    seen.observe(el, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, [roomId, toBottom, holdStill]);

  // When the keyboard opens the list shrinks: keep the newest message in view.
  useEffect(() => {
    const vv = window.visualViewport;
    const onResize = (): void => { if (stick.current) toBottom(); };
    vv?.addEventListener('resize', onResize);
    return () => vv?.removeEventListener('resize', onResize);
  }, [toBottom]);

  const onScroll = (): void => {
    const el = scroller.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = gap < 120 && !inPast;
    setAway(gap > 240 || inPast);
    if (stick.current) setBelow(false);
    noteAnchor();
    // Near either end of what is held the next page comes in, and the far end goes.
    const near = Math.max(600, el.clientHeight);
    if (el.scrollTop < near && history[roomId] === 'more') void store.loadOlder(roomId);
    if (inPast && gap < near) void store.loadNewer(roomId);
  };
  const goToNewest = (): void => {
    setBelow(false);
    if (!inPast) { toBottom(true); return; }
    followNow();
  };
  const jump = useCallback((id: string) => {
    const box = scroller.current;
    const el = box?.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!box || !el) return;
    // Gliding past a whole part of the chat would load the next one on the way: only a short way is glided.
    const far = Math.abs(el.getBoundingClientRect().top - box.getBoundingClientRect().top) > 2 * box.clientHeight;
    el.scrollIntoView({ block: 'center', behavior: far ? 'auto' : 'smooth' });
    noteAnchor();
    // The message lights up for a moment so the eye finds it.
    el.classList.add('flash');
    window.setTimeout(() => el.classList.remove('flash'), 1800);
  }, [noteAnchor]);
  const pendingJump = useStore((s) => s.pendingJump);
  const jumpList = useStore((s) => s.messages[roomId]);
  useLayoutEffect(() => {
    if (!pendingJump || pendingJump.roomId !== roomId || !jumpList) return;
    const { id } = pendingJump;
    const st = useStore.getState();
    stick.current = false;
    if (jumpList.some((m) => m.id === id)) {
      st.setJump(null);
      jump(id);
      return;
    }
    void st.goTo(roomId, id).then((there) => {
      if (there || useStore.getState().pendingJump?.id !== id) return;
      useStore.getState().setJump(null);
      useStore.getState().showToast('That message could not be found.');
    });
  }, [pendingJump, jumpList, roomId, jump]);

  /** What the arrows of the viewer go through: the pictures and videos of the chat, or the documents if one of those was opened. */
  const inViewer = (open: string): RoomMediaItem[] => {
    const all = (list ?? []).flatMap((m) => (m.deletedAt ? [] : m.attachments.filter((a) => viewable(a) && !isSticker(a)).map((a) => ({ ...a, messageId: m.id, userId: m.userId, createdAt: m.createdAt }))));
    const doc = (a: RoomMediaItem): boolean => ['image', 'video'].includes(kind(a));
    const picked = all.find((a) => a.id === open);
    return all.filter((a) => !picked || doc(a) === doc(picked));
  };
  const meId = me!.id;
  // Read incoming messages aloud, in order: a message that lands mid-sentence waits its turn.
  const readAloud = usePrefs((s) => s.readAloud);
  const spokenTo = useRef<string | null>(null);
  useEffect(() => { spokenTo.current = null; }, [roomId]);
  useEffect(() => {
    if (!readAloud) { hush(); spokenTo.current = null; return; }
    const list = newest ?? messages[roomId] ?? [];
    if (list.length === 0) return;
    if (spokenTo.current === null) { spokenTo.current = list[list.length - 1]!.id; return; }
    const at = list.findIndex((m) => m.id === spokenTo.current);
    const fresh = at < 0 ? [] : list.slice(at + 1);
    spokenTo.current = list[list.length - 1]!.id;
    for (const m of fresh) {
      if (m.userId === meId || m.deletedAt) continue;
      const dec = useStore.getState().text(m);
      if (dec.locked || !dec.text) continue;
      const name = m.user?.displayName ?? room?.members.find((u) => u.id === m.userId)?.displayName ?? 'Someone';
      say(`${name} says: ${strip(dec.text)}`);
    }
  }, [messages, newest, roomId, readAloud, meId, room]);
  useEffect(() => () => hush(), []);
  const peer = room ? roomPeer(room, meId) : undefined;
  const reads = room?.reads ?? [];
  const decrypted = store.text;
  const call = activeCalls[roomId];

  // Nudge and room notices sit among the messages by time, as in the Android app, so new messages arrive below them instead of above.
  const roomEvents = events[roomId];
  const notices = useMemo(() => {
    const before: { id: string; text: string; at: number }[] = [];
    const after = new Map<number, { id: string; text: string; at: number }[]>();
    const times = (list ?? []).map((m) => m.createdAt);
    for (const e of roomEvents ?? []) {
      let at = -1;
      for (let i = 0; i < times.length; i++) if (times[i]! <= e.at) at = i;
      // those from outside the part that is shown belong to what is not shown
      if (at < 0) { if (history[roomId] === 'done' || times.length === 0) before.push(e); }
      else if (at < times.length - 1 || !inPast) after.set(at, [...(after.get(at) ?? []), e]);
    }
    return { before, after };
  }, [roomEvents, list, history, roomId, inPast]);

  const rows = useMemo(() => {
    if (!list || !room) return [];
    return list.map((m, i) => {
      const prev = list[i - 1];
      const first = !prev || prev.userId !== m.userId || !sameDay(prev.createdAt, m.createdAt);
      const pend = pending[m.id];
      const read = !pend && reads.some((r) => r.userId !== meId && r.lastReadAt >= m.createdAt);
      const quote = m.replyTo ? decrypted({ roomId, body: m.replyTo.body }) : null;
      return { m, first, newDay: !prev || !sameDay(prev.createdAt, m.createdAt), status: (pend ? pend.state : read ? 'read' : 'sent') as BubbleProps['status'], quoteText: quote ? (quote.locked ? 'Sealed message' : oneLine(quote.text)) : '' };
    });
  }, [list, room, pending, reads, meId, decrypted, roomId]);

  // A Map keeps the shortened messages the same objects from one drawing to the next.
  const voiceless = useMemo(() => {
    const seen = new Map<Message, Message | null>();
    return (m: Message): Message | null => { if (!seen.has(m)) seen.set(m, withoutHiddenVoiceNotes(m, me)); return seen.get(m)!; };
  }, [me?.id, me?.voiceNotesOffSince]);

  if (!room || !me) return <div className="empty-main">This chat is not available.</div>;

  const title = roomTitle(room, meId);
  const firstName = (uid: string): string => room.members.find((u) => u.id === uid)?.displayName.split(' ')[0] ?? 'Someone';
  const senders = Object.entries(sending[roomId] ?? {});
  const typers = Object.entries(typing[roomId] ?? {}).filter(([uid, until]) => uid !== meId && until > Date.now() && !sending[roomId]?.[uid]).map(([uid]) => firstName(uid));
  const busy = busyLine(senders.map(([uid, x]) => ({ name: firstName(uid), what: x.what })), typers);
  const sub = room.kind === 'group' ? `${room.members.length} members` : (peer?.statusMessage ?? '');
  const sealedBlocked = room.encrypted && !e2ee.key;
  // Typing @ in a group lists its members; the list closes when the @ is part of something else (an email) or the name is finished.
  const mention = room.kind === 'group' && !sealedBlocked ? mentionTrigger(draft, caret) : null;
  const mentionOptions = mention ? mentionMatches(room.members, mention.query, meId) : [];
  const pickMention = (p: Person): void => {
    if (!mention) return;
    const next = insertMention(draft, mention, caret, p);
    setDraft(next.text);
    setCaret(next.caret);
    setMentionIdx(0);
    window.requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
      grow(el);
    });
  };
  const reply = replyTo[roomId] ?? null;
  const canSend = !sealedBlocked && (draft.trim().length > 0 || files.length > 0);

  async function submit(): Promise<void> {
    if (!canSend) return;
    const text = draft;
    const picked = files;
    setDraft('');
    setFiles([]);
    followNow();
    if (editing) {
      await store.edit(editing, text);
      return;
    }
    if (picked.length) await sendFiles(roomId, picked, text.trim());
    else await send(roomId, text);
    input.current?.focus();
  }

  const grow = (el: HTMLTextAreaElement): void => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    if (stick.current) toBottom();
  };

  function addFiles(list: FileList | File[] | null): void {
    const picked = Array.from(list ?? []);
    // Pictures and videos are looked at before they go; other files wait above the message box.
    const seen = picked.filter(isViewable);
    const rest = picked.filter((f) => !isViewable(f));
    if (seen.length && !editing) setLooking(seen.slice(0, 10));
    if (rest.length) setFiles((f) => [...f, ...rest].slice(0, 10));
  }

  /** Move one attachment earlier or later: the picker decides the order we receive, this decides the order we send. */
  function moveFile(i: number, by: number): void {
    setFiles((list) => {
      const to = i + by;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const held = next[i]!;
      next[i] = next[to]!;
      next[to] = held;
      return next;
    });
  }

  function insertEmoji(e: string): void {
    const el = input.current;
    const at = el?.selectionStart ?? draft.length;
    const to = el?.selectionEnd ?? at;
    const next = draft.slice(0, at) + e + draft.slice(to);
    setDraft(next);
    window.requestAnimationFrame(() => {
      if (!el) return;
      el.setSelectionRange(at + e.length, at + e.length);
      grow(el);
    });
    store.typingNow(roomId);
  }

  async function saveFavourite(m: Message): Promise<void> {
    const a = m.attachments.find((x) => isSticker(x) || /gif/i.test(x.mime) || /\.gif$/i.test(x.filename));
    if (!a) return;
    try {
      const blob = await attachmentBlob(a, m.roomId, e2ee.key);
      if (isSticker(a)) await keepSticker(a.filename, blob);
      else await addFav('gif', blob);
      store.showToast(isSticker(a) ? 'Sticker saved' : 'GIF saved');
    } catch (e) {
      store.showToast(e instanceof Error ? e.message : 'Could not save that.');
    }
  }

  const chosen = menu?.m ?? null;
  const mineMsg = chosen?.userId === meId;
  const savable = !!chosen && !chosen.deletedAt && chosen.attachments.some((x) => isSticker(x) || /gif/i.test(x.mime) || /\.gif$/i.test(x.filename));

  return (
    <div className={`chat${shaking ? ' shake' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!sealedBlocked) addFiles(e.dataTransfer.files); }}>
      {picked.length > 0 ? (
        <SelectionBar
          messages={picked.map((id) => (list ?? []).find((x) => x.id === id)).filter((x): x is Message => !!x)}
          meId={meId}
          copyable={(x) => decrypted(x).text}
          onClose={() => setPicked([])}
          onReply={(x) => { store.setReply(roomId, x); setPicked([]); input.current?.focus(); }}
          onCopy={(text) => { void navigator.clipboard?.writeText(text).then(() => store.showToast('Copied')).catch(() => undefined); setPicked([]); }}
          onForward={(xs) => setFwd(xs)}
          onDelete={(xs) => setDel(xs)}
          onPin={(x) => { void store.pin(x); setPicked([]); }}
          onEdit={(x) => { store.setEditing(x); setDraft(decrypted(x).text); setPicked([]); window.setTimeout(() => { const el = input.current; if (el) { el.focus(); grow(el); } }, 50); }}
        />
      ) : null}
      {wide && !picked.length ? (
        <nav className="chat-bar" aria-label="Chat">
          <button type="button" onClick={() => void startCall(roomId, true)}>Call</button>
          <button type="button" onClick={() => setFinding('shared')}>Shared</button>
          <button type="button" onClick={() => setFinding('pins')}>Pins</button>
          <button type="button" onClick={() => setFinding('search')}>Search</button>
          {room.kind === 'group' ? <button type="button" onClick={() => setInfo(true)}>Invite</button> : null}
          <button type="button" aria-label="More" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.left, y: r.bottom + 4 }); }}>»</button>
        </nav>
      ) : null}
      <header className={`chat-header${picked.length > 0 ? ' behind' : ''}`}>
        {!wide ? <button type="button" className="chat-back" aria-label="Back to chats" onClick={onBack}>‹</button> : null}
        <button type="button" className="who" onClick={() => setInfo(true)} aria-label={`${title}, details`}>
          <Avatar user={peer} name={title} src={room.kind === 'group' ? room.avatar : undefined} size={wide ? 64 : 58} presence={roomPresence(room, meId)} />
          <span style={{ minWidth: 0 }}>
            <span className="title">{title}{peer ? <small> ({STATUS_WORDS[presenceOf(peer)]})</small> : null}</span>
            {sub ? <span className="sub" aria-live="polite">{sub}</span> : null}
            {room.encrypted ? <span className="sub"><Icon name="lock" className="lock-ico" /> End-to-end encrypted</span> : null}
          </span>
        </button>
        {!wide ? <span className="chat-words"><button type="button" onClick={() => void startCall(roomId, true)}>Call</button> · <button type="button" aria-label="More" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.right, y: r.bottom + 4 }); }}>More</button></span> : null}
      </header>
      {finding === 'search' ? <ChatSearch room={room} onJump={(id) => store.setJump({ roomId, id })} onClose={() => setFinding(null)} /> : null}

      {call && !call.ringing ? (
        <button type="button" className="call-strip" onClick={() => void startCall(roomId, true, true)}>
          <Icon name="video" /><span className="grow">Call in progress</span><b>Join</b>
        </button>
      ) : null}
      <div className="over-chat"><PinBar room={room} onShow={(id) => store.setJump({ roomId, id })} /></div>

      <div className="messages scroll" ref={scroller} onScroll={onScroll} onLoadCapture={() => { if (stick.current) toBottom(); else holdStill(); }} role="log" aria-live="off" aria-label={`Messages with ${title}`}>
        {history[roomId] === 'loading' ? <div className="older">Loading…</div> : null}
        {notices.before.map((e) => <div key={e.id} className="event">{e.text}</div>)}
        {rows.map(({ m, first, newDay, status, quoteText }, rowIndex) => (
          <div key={m.id}>
            {newDay ? <div className="day"><span>{dayLabel(m.createdAt)}</span></div> : null}
            {voiceless(m) === null ? <div className="event" data-id={m.id}>{`${m.user?.displayName ?? 'Someone'} sent a voice note. You have voice notes turned off.`}</div> : <Bubble m={voiceless(m)!} room={room} meId={meId} mine={m.userId === meId} first={first} says={first && (room.kind === 'group' || says) ? (m.userId === meId ? 'You say:' : `${m.user?.displayName ?? 'Someone'} says:`) : ''} text={decrypted(m)} quoteText={quoteText} status={status}
              selected={picked.includes(m.id)} selecting={picked.length > 0} onPick={(x) => setPicked((p) => (p.includes(x.id) ? p : [...p, x.id]))} onToggle={(x) => setPicked((p) => (p.includes(x.id) ? p.filter((i) => i !== x.id) : [...p, x.id]))}
              onReply={(x) => { store.setReply(roomId, x); input.current?.focus(); }} onQuickForward={(x) => setFwd([x])}
              onMenu={(x, px, py) => setMenu({ m: x, x: px, y: py })} onOpenMedia={setViewer} onJump={(id) => store.setJump({ roomId, id })} onRetry={(x) => void store.retry(roomId, x.id)} onDiscard={(x) => store.discard(roomId, x.id)} onReact={(x, e) => void store.react(x, e)} />}
            {(notices.after.get(rowIndex) ?? []).map((e) => <div key={e.id} className="event">{e.text}</div>)}
          </div>
        ))}
        {rows.length === 0 && history[roomId] !== 'loading' ? <div className="empty">No messages yet.</div> : null}
        {below || away ? (
          <div className="new-below-wrap">
            {below
              ? <button type="button" className="new-below" onClick={goToNewest}>New messages</button>
              : <button type="button" className="new-below round" aria-label="Latest messages" title="Latest messages" onClick={goToNewest}><Icon name="down" /></button>}
          </div>
        ) : null}
      </div>

      {busy ? <div className="typing-line" aria-live="polite">{busy}</div> : null}
      {sealedBlocked ? <EncryptionBanner /> : null}

      <div className="composer-wrap">
        {mentionOptions.length > 0 ? (
          <div className="mention-list" role="listbox" aria-label="Mention someone">
            {mentionOptions.map((p, i) => (
              <button key={p.id} type="button" role="option" aria-selected={i === Math.min(mentionIdx, mentionOptions.length - 1)} className="mention-option" onMouseDown={(e) => e.preventDefault()} onClick={() => pickMention(p)}>
                <Avatar user={p as User} size={30} /><span className="grow">{p.displayName}</span><small>@{p.username}</small>
              </button>
            ))}
          </div>
        ) : null}
        {reply ? (
          <div className="reply-bar"><div className="grow"><b>{reply.userId === meId ? 'You' : room.members.find((u) => u.id === reply.userId)?.displayName}</b><span>{(() => { const t = decrypted(reply); return t.locked ? 'Sealed message' : oneLine(t.text) || 'Attachment'; })()}</span></div><IconButton icon="close" label="Cancel reply" onClick={() => store.setReply(roomId, null)} /></div>
        ) : null}
        {editing ? (
          <div className="reply-bar"><div className="grow"><b>Editing</b><span>{oneLine(decrypted(editing).text)}</span></div><IconButton icon="close" label="Cancel editing" onClick={() => { store.setEditing(null); setDraft(''); }} /></div>
        ) : null}
        {files.length > 0 ? (
          <div className="chip-list" aria-label="Attachments to send">
            {files.map((f, i) => (
              <span className="chip" key={`${f.name}${i}`}>
                <Icon name={f.type.startsWith('image/') ? 'photo' : 'file'} className="chip-ico" />
                {f.name.slice(0, 24)}
                <button type="button" aria-label={`Move ${f.name} earlier`} disabled={i === 0} onClick={() => moveFile(i, -1)}>{'\u25B2'}</button>
                <button type="button" aria-label={`Move ${f.name} later`} disabled={i === files.length - 1} onClick={() => moveFile(i, 1)}>{'\u25BC'}</button>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>{'\u00D7'}</button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="composer">
          {recording ? (
            <Recorder roomId={roomId} onDone={(file) => { setRecording(false); if (file) void sendFiles(roomId, [file]); }} />
          ) : (
            <>
              <div className="field">
                {!sealedBlocked ? <IconButton icon={panel ? 'keyboard' : 'emoji'} label={panel ? 'Keyboard' : 'Emoji, GIFs and stickers'} pressed={panel} onClick={() => { setAttach(false); if (!panel) input.current?.blur(); setPanel(!panel); if (panel) input.current?.focus(); }} /> : null}
                <textarea
                  ref={input}
                  rows={1}
                  placeholder={sealedBlocked ? 'Set up encryption first' : 'Message'}
                  aria-label="Message"
                  value={draft}
                  disabled={sealedBlocked}
                  spellCheck={spell}
                  autoCorrect={spell ? 'on' : 'off'}
                  autoCapitalize="sentences"
                  enterKeyHint={enterSends ? 'send' : 'enter'}
                  onChange={(e) => { setDraft(e.target.value); setCaret(e.target.selectionStart); setMentionIdx(0); grow(e.target); if (e.target.value) store.typingNow(roomId); }}
                  onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
                  onFocus={() => { setPanel(false); setAttach(false); if (!inPast) { stick.current = true; window.setTimeout(() => toBottom(), 250); } }}
                  onKeyDown={(e) => {
                    if (mentionOptions.length > 0) {
                      if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx((i) => (i + 1) % mentionOptions.length); return; }
                      if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx((i) => (i + mentionOptions.length - 1) % mentionOptions.length); return; }
                      if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) { e.preventDefault(); pickMention(mentionOptions[Math.min(mentionIdx, mentionOptions.length - 1)]!); return; }
                      if (e.key === 'Escape') { e.preventDefault(); setCaret(0); return; }
                    }
                    // Enter sends only if switched on (a phone keyboard's Enter is for new lines); Ctrl/Cmd+Enter always sends.
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && ((enterSends && !e.shiftKey) || e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit().then(() => { const el = input.current; if (el) grow(el); }); }
                    if (e.key === 'Escape' && editing) { store.setEditing(null); setDraft(''); }
                  }}
                  onPaste={(e) => {
                    const pf = Array.from(e.clipboardData.files);
                    const html = e.clipboardData.getData('text/html');
                    // Office apps put a picture of the copied text beside the text: the words win.
                    if (pf.length && !e.clipboardData.getData('text/plain')) { e.preventDefault(); addFiles(pf); return; }
                    const formatted = html ? fromHtml(html) : null;
                    // execCommand keeps the browser's own undo working.
                    if (formatted) { e.preventDefault(); if (!document.execCommand('insertText', false, formatted)) insertEmoji(formatted); }
                  }}
                />
                <button ref={clip} type="button" className="icon-btn" aria-label="Attach" title="Attach" aria-expanded={attach} disabled={sealedBlocked} onClick={() => { setPanel(false); setAttach(!attach); }}><Icon name="attach" className="tilt" /></button>
                {nudgeButton && !canSend ? <button type="button" className="icon-btn nudge" aria-label="Nudge" title="Nudge" onClick={() => store.sendNudge(roomId)}><NudgeIcon /></button> : null}
              {canSend || voiceNotesOff(me) ? <IconButton icon="send" label={editing ? 'Save' : 'Send'} className="send" onClick={() => { void submit().then(() => { const el = input.current; if (el) grow(el); }); }} /> : <IconButton icon="mic" label="Record a voice message" className="send" onClick={record} disabled={sealedBlocked} />}
              </div>
            </>
          )}
        </div>
        <Drawer open={(panel || attach) && !sealedBlocked} short={attach} onClose={closeDrawer}>
          {attach ? (
            <div className="attach-panel" role="group" aria-label="Attach">
              <b>Attach</b>
              <div className="attach-ways">
                {way('Photos and videos', <Icon name="photos" />, () => picker.current?.click())}
                {!wide ? way('Take a photo or video', <Icon name="camera" />, () => camera.current?.click()) : null}
                {way('File', <Icon name="file" />, () => docs.current?.click())}
                {/* Only for who took it out of the message box: it is not in both. */}
                {!nudgeButton ? way('Nudge', <NudgeIcon />, () => store.sendNudge(roomId)) : null}
              </div>
            </div>
          ) : (
            <MediaPanel onEmoji={insertEmoji} onSticker={(x) => { setPanel(false); followNow(); sendSticker(roomId, x).catch((e: Error) => store.showToast(e.message)); }} onSend={(file) => { setPanel(false); stick.current = true; void sendFiles(roomId, [file]); }} />
          )}
        </Drawer>
        <input ref={picker} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={camera} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => { keepCapture(e.target.files); addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={docs} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
      </div>

      {more ? (
        <Pop {...more} onClose={closeMore}>
          {!wide ? <><MenuItem label="Shared" onClick={() => setFinding('shared')} /><MenuItem label="Pins" onClick={() => setFinding('pins')} /><MenuItem label="Search" onClick={() => setFinding('search')} /></> : null}
          <MenuItem label="Details" onClick={() => setInfo(true)} />
          <MenuItem label={isMuted(room.mutedUntil) ? 'Unmute' : 'Mute'} onClick={() => void store.setMuted(roomId, isMuted(room.mutedUntil) ? null : -1).catch((e: Error) => store.showToast(e.message))} />
          <MenuItem label="Archive" onClick={() => void store.archiveRoom(roomId, true).then(onClose).catch((e: Error) => store.showToast(e.message))} />
        </Pop>
      ) : null}

      {menu && chosen && !chosen.deletedAt ? (
        <Pop x={menu.x} y={menu.y} onClose={closeMenu}>
          <div className="react-bar">{quickReactions().slice(0, 6).map((e) => <button key={e} type="button" aria-label={`React ${e}`} onClick={() => void store.react(chosen, e)}><Emoji emoji={e} size={24} /></button>)}<button type="button" aria-label="More reactions" onClick={() => setMoreReact(chosen)}><Icon name="add" /></button></div>
          <MenuItem label="Reply" onClick={() => { store.setReply(roomId, chosen); input.current?.focus(); }} />
          {decrypted(chosen).text ? <MenuItem label="Copy" onClick={() => void navigator.clipboard?.writeText(decrypted(chosen).text).then(() => store.showToast('Copied')).catch(() => undefined)} /> : null}
          {savable ? <MenuItem label="Save to favourites" onClick={() => void saveFavourite(chosen)} /> : null}
          <MenuItem label="Forward" onClick={() => setFwd([chosen])} />
          <MenuItem label={room.pinned?.some((p) => p.id === chosen.id) ? 'Unpin' : 'Pin'} onClick={() => void store.pin(chosen)} />
          <MenuItem label="Select" onClick={() => setPicked([chosen.id])} />
          {mineMsg && !chosen.attachments.length ? <MenuItem label="Edit" onClick={() => { store.setEditing(chosen); setDraft(decrypted(chosen).text); window.setTimeout(() => { const el = input.current; if (el) { el.focus(); grow(el); } }, 50); }} /> : null}
          {mineMsg ? <MenuItem label="Delete" danger onClick={() => setDel([chosen])} /> : null}
        </Pop>
      ) : null}
      {finding === 'pins' ? <ChatPins room={room} onShow={(id) => { setFinding(null); store.setJump({ roomId, id }); }} onClose={() => setFinding(null)} /> : null}
      {finding === 'shared' ? <SharedMedia roomId={roomId} onClose={() => setFinding(null)} onShow={(id) => { setFinding(null); store.setJump({ roomId, id }); }} /> : null}
      {moreReact ? (
        <Sheet title="React" onClose={() => setMoreReact(null)}>
          <div className="react-more"><EmojiPicker onPick={(e) => { void store.react(moreReact, e); setMoreReact(null); }} /></div>
        </Sheet>
      ) : null}
      {fwd ? <ForwardTo messages={fwd} onClose={() => { setFwd(null); setPicked([]); }} /> : null}
      {del ? <Confirm title={del.length > 1 ? `Delete ${del.length} messages?` : 'Delete this message?'} yes="Delete" danger onYes={() => { for (const d of del) void store.remove(d); setPicked([]); }} onClose={() => setDel(null)} /> : null}
      {looking ? <SendScreen first={looking} caption={draft} onClose={(words) => { setLooking(null); setDraft(words); }} onSend={(out, words, quality) => { setLooking(null); setDraft(''); followNow(); void sendFiles(roomId, out, words, quality); }} /> : null}
      {viewer ? <MediaViewer roomId={roomId} items={inViewer(viewer)} start={viewer} onClose={() => setViewer(null)} onShow={(id) => { setViewer(null); jump(id); }} /> : null}
      {info ? <RoomInfo room={room} onClose={() => setInfo(false)} onLeft={onClose} onShared={() => { setInfo(false); setFinding('shared'); }} /> : null}
    </div>
  );
}

/** The bar that replaces the chat's title while messages are picked: what can be done with them. */
function SelectionBar({ messages, meId, copyable, onClose, onReply, onCopy, onForward, onDelete, onPin, onEdit }: {
  messages: Message[]; meId: string; copyable: (m: Message) => string;
  onClose: () => void; onReply: (m: Message) => void; onCopy: (text: string) => void; onForward: (ms: Message[]) => void; onDelete: (ms: Message[]) => void; onPin: (m: Message) => void; onEdit: (m: Message) => void;
}) {
  const one = messages.length === 1 ? messages[0]! : null;
  const live = messages.filter((m) => !m.deletedAt);
  const text = live.map(copyable).filter(Boolean).join('\n');
  const allMine = messages.length > 0 && messages.every((m) => m.userId === meId);
  return (
    <div className="select-bar" role="toolbar" aria-label="Selected messages">
      <IconButton icon="close" label="Cancel selection" onClick={onClose} />
      <b className="grow" aria-live="polite">{messages.length} selected</b>
      {one && !one.deletedAt ? <IconButton icon="reply" label="Reply" onClick={() => onReply(one)} /> : null}
      {text ? <IconButton icon="copy" label="Copy" onClick={() => onCopy(text)} /> : null}
      {one && !one.deletedAt ? <IconButton icon="pin" label="Pin or unpin" onClick={() => onPin(one)} /> : null}
      {one && one.userId === meId && !one.deletedAt && !one.attachments.length ? <IconButton icon="edit" label="Edit" onClick={() => onEdit(one)} /> : null}
      {live.length > 0 ? <IconButton icon="forward" label="Forward" onClick={() => onForward(live)} /> : null}
      {allMine && live.length > 0 ? <IconButton icon="trash" label="Delete" onClick={() => onDelete(live)} /> : null}
    </div>
  );
}

function ForwardTo({ messages, onClose }: { messages: Message[]; onClose: () => void }) {
  const { rooms, me, forward } = useStore();
  return (
    <Sheet title="Forward to" onClose={onClose}>
      {rooms.filter((r) => !r.archived).map((r) => (
        <button key={r.id} type="button" className="check-row" onClick={() => { void (async () => { for (const m of messages) await forward(m, r.id); })(); onClose(); }}>
          <Avatar user={roomPeer(r, me!.id)} name={roomTitle(r, me!.id)} src={r.kind === 'group' ? r.avatar : undefined} size={40} presence={roomPresence(r, me!.id)} />
          <span>{roomTitle(r, me!.id)}</span>
        </button>
      ))}
    </Sheet>
  );
}

/** Shown above the message box when a chat is sealed and this browser does not have the key yet. */
function EncryptionBanner() {
  const { e2ee, setupE2ee } = useStore();
  return (
    <div className="banner" role="status">
      <Icon name="lock" />
      <span className="grow">
        {e2ee.status === 'waiting' ? 'Waiting for one of your other devices to approve this browser. Open Hearth Live Messenger on your phone and this will unlock.' : 'This chat is end-to-end encrypted. Set up encryption in this browser to read and write.'}
      </span>
      <button type="button" className="btn tonal" disabled={e2ee.busy} onClick={() => void setupE2ee(e2ee.status !== 'waiting')}>{e2ee.status === 'waiting' ? 'Check again' : 'Set up'}</button>
    </div>
  );
}
