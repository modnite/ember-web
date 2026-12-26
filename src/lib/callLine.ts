import { ConnectionState, LocalVideoTrack, Room, RoomEvent, Track, type TrackPublishOptions } from 'livekit-client';
import { Pulse, type Traffic } from './pulse';
import { fitSmall, giveWay, twoFit, watchScreen, type Watch } from './shareFit';
import { heldBack, Uplink, type Size } from './uplink';

/**
 * Looks after the line of a call: moves the call over at once when the network changes (wifi to mobile data and back), and sends the camera
 * the way the upload can take (see uplink.ts).
 */

/** Nothing heard for this long is a dead line. */
const SILENT_LIMIT = 5_000;
/** One attempt to move the call over gets this long before the next. */
const AGAIN_AFTER = 10_000;

interface Inner {
  engine?: { fullReconnectOnNext: boolean; pcManager?: { publisher?: Transport; subscriber?: Transport } };
}
interface Transport { getStats(): Promise<RTCStatsReport> }

/** What went over the call's connections so far; null when it can't be read. */
async function traffic(room: Room): Promise<Traffic | null> {
  const pcs = (room as unknown as Inner).engine?.pcManager;
  let total: Traffic | null = null;
  for (const pc of [pcs?.publisher, pcs?.subscriber]) {
    const stats = await pc?.getStats().catch(() => undefined);
    stats?.forEach((s: RTCIceCandidatePairStats & { type: string }) => {
      if (s.type !== 'candidate-pair') return;
      total ??= { received: 0, answers: 0, sent: 0 };
      total.received += s.bytesReceived ?? 0;
      total.answers += s.responsesReceived ?? 0;
      total.sent += s.bytesSent ?? 0;
    });
  }
  return total;
}

const networkKind = (): string | undefined => (navigator as Navigator & { connection?: { type?: string } }).connection?.type;

/** What my camera's second track is called, which is sent while the first one is sent anew. */
export const STAND_IN = 'camera-stand-in';
/** A camera sent anew counts as arrived this long after its first picture went out: the others need a moment to get it. */
const ARRIVES_AFTER = 3_000;
/** With nobody looking, no picture ever goes out. */
const FLOWS_WITHIN = 6_000;

export interface Line {
  stop(): void;
  /** Ends when the camera is not being sent anew, so that switching it on or off does not get in between. Hurries that along. */
  settled(): Promise<void>;
}

/** `share`: what gives way in my shared screen, or 'content' when that depends on what it shows. */
export function holdLine(room: Room, share: () => RTCDegradationPreference | 'content' | null): Line {
  let stopped = false;
  const pulse = new Pulse();
  let movedAt = 0;
  let uplink: Uplink | null = null;
  let measured: LocalVideoTrack | null = null;
  let full: TrackPublishOptions | undefined;
  let sending: Promise<void> = Promise.resolve();
  const seconds = (): number => Date.now() / 1000;

  const move = (why: string): void => {
    if (stopped || !navigator.onLine || room.state !== ConnectionState.Connected || Date.now() - movedAt < AGAIN_AFTER) return;
    movedAt = Date.now();
    console.info(`call: ${why}, moving the call over`);
    uplink?.newLine(seconds());
    // A new connection, not a repair of the old one: after a repair the server goes on believing the line to be as slow as in the old network's
    // last moments, and pictures stay tiny for minutes.
    void room.simulateScenario('full-reconnect').catch(() => undefined);
  };

  let kind = networkKind();
  const networkChanged = (): void => {
    const now = networkKind();
    if (now === kind) return; // the browser also reports every change of speed here
    kind = now;
    if (now !== 'none') move('the network changed');
  };
  const online = (): void => move('the network is back');
  const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
  connection?.addEventListener?.('change', networkChanged);
  window.addEventListener('online', online);

  const reconnected = (): void => { pulse.reset(Date.now()); uplink?.newLine(seconds()); };
  room.on(RoomEvent.Reconnected, reconnected);

  const listen = async (): Promise<void> => {
    if (room.state !== ConnectionState.Connected) return;
    if (pulse.look(Date.now(), await traffic(room)) >= SILENT_LIMIT) move('nothing arrives');
  };

  let resending = false;
  let hurry: (() => void) | null = null;
  let hurried: Promise<void> = Promise.resolve();
  const pause = (ms: number): Promise<void> => {
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([hurried, new Promise<void>((done) => { timer = setTimeout(done, ms); })]).finally(() => clearTimeout(timer));
  };
  /** Waits until the others can be expected to see this track. */
  const arrived = async (track: LocalVideoTrack, skip: () => boolean): Promise<void> => {
    const until = Date.now() + FLOWS_WITHIN;
    let flows = false;
    while (!flows && !skip() && Date.now() < until) {
      (await track.sender?.getStats())?.forEach((s) => { if (s.type === 'outbound-rtp' && s.kind === 'video' && s.framesSent > 0) flows = true; });
      if (!flows) await pause(200);
    }
    if (flows && !skip()) await pause(ARRIVES_AFTER);
  };

  /**
   * A track keeps the sizes it was published with, so it is published anew. A second track with the same picture goes out meanwhile: the others
   * always have one that runs. The camera itself is not stopped.
   */
  const resend = async (track: LocalVideoTrack, one: boolean): Promise<void> => {
    const me = room.localParticipant;
    const pub = me.getTrackPublication(Track.Source.Camera);
    if (stopped || room.state !== ConnectionState.Connected || pub?.track !== track || pub.isMuted) return;
    if (one) full = pub.options;
    const biggest = Math.max(0, ...(track.sender?.getParameters().encodings ?? []).map((e) => e.maxBitrate ?? 0));
    const options: TrackPublishOptions = one
      ? { ...full, source: Track.Source.Camera, simulcast: false, videoEncoding: { maxBitrate: biggest || 1_700_000, maxFramerate: 30 } }
      : { ...full, source: Track.Source.Camera };
    let quick = false;
    hurried = new Promise<void>((done) => { hurry = () => { quick = true; done(); }; });
    const skip = (): boolean => stopped || quick;
    const standIn = new LocalVideoTrack(track.mediaStreamTrack.clone(), undefined, true);
    try {
      await me.publishTrack(standIn, { ...options, name: STAND_IN });
      await arrived(standIn, skip);
      if (stopped) return;
      await me.unpublishTrack(track, false);
      // The camera must not stay away because of one failure.
      await me.publishTrack(track, options).catch(() => me.publishTrack(track, options));
      await arrived(track, skip);
    } finally {
      hurry = null;
      await me.unpublishTrack(standIn, true).catch(() => undefined);
      standIn.stop();
    }
  };

  const measure = async (): Promise<void> => {
    if (resending) return; // two are being sent
    const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = pub?.track as LocalVideoTrack | undefined;
    if (!track?.sender || pub?.isMuted || room.state !== ConnectionState.Connected) return;
    if (!uplink || measured !== track) {
      const need = track.sender.getParameters().encodings.reduce((n, e) => n + (e.maxBitrate ?? 0), 0);
      if (!need) return;
      uplink = new Uplink(need);
      measured = track;
    }
    let available: number | null = null;
    const sizes: Size[] = [];
    (await track.sender.getStats()).forEach((s) => {
      if (s.type === 'candidate-pair' && s.nominated && s.availableOutgoingBitrate) available = Math.max(available ?? 0, s.availableOutgoingBitrate);
      if (s.type === 'outbound-rtp' && s.kind === 'video' && s.active !== false) sizes.push({ biggest: s.rid === 'f', rate: s.framesPerSecond ?? 0, reason: s.qualityLimitationReason });
    });
    const before = uplink.sending;
    const now = uplink.look({ at: seconds(), available, heldBack: heldBack(sizes), two: room.remoteParticipants.size === 1 });
    if (now === before) return;
    console.info(`call: upload of about ${Math.round((available ?? 0) / 1000)} kbit/s, sending ${now === 'one' ? 'one picture that adapts' : 'every size'}`);
    resending = true;
    sending = resend(track, now === 'one').catch((e: unknown) => { console.warn('call: the camera could not be sent anew', e); }).finally(() => { resending = false; });
  };

  let watched: MediaStreamTrack | null = null;
  let watch: Watch | null = null;
  const watchShare = (screen: MediaStreamTrack | null): void => {
    if (screen === watched) return;
    watch?.stop();
    watched = screen;
    watch = screen && watchScreen(screen);
  };
  let two = true;
  let tight = 0;
  const fitShare = async (): Promise<void> => {
    if (stopped) return;
    const track = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track as LocalVideoTrack | undefined;
    const what = share();
    watchShare(track && what === 'content' ? track.mediaStreamTrack : null);
    if (!track?.sender || !what || room.state !== ConnectionState.Connected) return;
    await giveWay(track.sender, what !== 'content' ? what : !watch || watch.moving() ? 'balanced' : 'maintain-resolution');
    let line = 0;
    (await track.sender.getStats()).forEach((s) => { if (s.type === 'candidate-pair' && s.nominated) line = Math.max(line, s.availableOutgoingBitrate ?? 0); });
    // every line looks slow in the first seconds
    tight = line && !twoFit(line, two) ? tight + 1 : 0;
    if (line && (!two || tight >= 3)) two = twoFit(line, two);
    await fitSmall(track.sender, two);
  };

  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void listen().then(measure).catch(() => undefined).then(fitShare).catch(() => undefined).finally(() => { busy = false; });
  }, 1000);

  return {
    settled: () => { hurry?.(); return sending; },
    stop: () => {
      stopped = true;
      hurry?.();
      clearInterval(timer);
      watchShare(null);
      room.off(RoomEvent.Reconnected, reconnected);
      connection?.removeEventListener?.('change', networkChanged);
      window.removeEventListener('online', online);
    },
  };
}
