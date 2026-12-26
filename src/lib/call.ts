import { STORED } from './storedNames';
import {
  ConnectionState, DisconnectReason, ExternalE2EEKeyProvider, ParticipantEvent, RemoteParticipant, Room, RoomEvent, Track,
  type LocalAudioTrack, type LocalParticipant, type LocalTrack, type LocalVideoTrack, type Participant, type RoomOptions, type ScreenShareCaptureOptions, type TrackPublishOptions, type VideoCaptureOptions, type VideoTrack,
  VideoPreset,
} from 'livekit-client';
import { create } from 'zustand';
import { api, ApiError } from './api';
import { CallKey } from './callKey';
import { mediaKeyFromGroup } from './crypto';
import { RoomFilter, canChangeBackground, type Background } from './background';
import { installFrontFlip } from './frontCameraFlip';
import { GONE_MS, HeldCameras, HeldPeople, type CameraNow } from './heldCamera';
import { realtime } from './realtime';
import { playSound } from './sounds';
import { usePrefs } from './prefs';
import { useStore } from './store';
import type { CallEncryption, CallToken } from './types';
import { ownRoomAudio } from './roomAudio';
import { guardRoom } from './roomGuard';
import { holdLine, type Line } from './callLine';

export interface CallPerson {
  identity: string;
  userId: string;
  name: string;
  isLocal: boolean;
  micOn: boolean;
  camOn: boolean;
  speaking: boolean;
  /** Silenced for this person only: the others still hear them. */
  mutedByMe: boolean;
  camera?: VideoTrack;
  screen?: VideoTrack;
}

type Phase = 'idle' | 'lobby' | 'connecting' | 'connected' | 'error';

interface CallState {
  phase: Phase;
  roomId: string | null;
  /** True when this person is joining a call somebody else already started (or answering a ring). */
  joining: boolean;
  video: boolean;
  micOn: boolean;
  camOn: boolean;
  facing: 'user' | 'environment';
  canFlip: boolean;
  sharing: boolean;
  /** How my screen is being sent, while I share it. */
  shareQuality: ShareQuality | null;
  error: string | null;
  startedAt: number;
  people: CallPerson[];
  lowBattery: number | null;
  peerBattery: Record<string, { name: string; level: number }>;
  /** The call shrinks to a small window so the rest of the app can be used. */
  minimized: boolean;
  /** The line dropped and the call is on its way back. */
  reconnecting: boolean;
}

export const useCall = create<CallState>(() => ({
  phase: 'idle', roomId: null, joining: false, video: false, micOn: true, camOn: false, facing: 'user', canFlip: false, sharing: false, shareQuality: null,
  error: null, startedAt: 0, people: [], lowBattery: null, peerBattery: {}, minimized: false, reconnecting: false,
}));

const set = useCall.setState;
let room: Room | null = null;
let stopAudio: (() => void) | null = null;
let line: Line | null = null;
/** How the room above is encrypted. That can't change in an open room, so another way takes another room. */
let seal: { mode: CallEncryption['mode']; provider?: ExternalE2EEKeyProvider; worker?: Worker } = { mode: 'none' };
let callKey: CallKey | null = null;
realtime.on((frame) => callKey?.answer(frame));
let generation = 0;
let wake: WakeLockSentinel | null = null;
let battery: { stop: () => void } | null = null;

export const BATTERY_TOPIC = 'hearth.battery';
/** What apps from before 24 December 2026 call it. */
const OLD_BATTERY_TOPIC = `${STORED}.battery`;
export const BATTERY_STEPS = [20, 15, 10, 5];

/** Whether the battery crossed a step that has not been announced yet (the same rule as the Android app). */
export function batteryCrossed(level: number, charging: boolean, announced: Set<number>): boolean {
  if (charging || level > BATTERY_STEPS[0]!) {
    announced.clear();
    return false;
  }
  const passed = BATTERY_STEPS.filter((s) => level <= s && !announced.has(s));
  if (!passed.length) return false;
  for (const s of passed) announced.add(s);
  return true;
}

/** Open the pre-call screen: camera preview and switches, then Start or Join. */
export function startCall(roomId: string, video: boolean, joining = false): Promise<void> {
  if (useCall.getState().phase !== 'idle') return Promise.resolve();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    useStore.getState().showToast('Calls need a secure connection (https).');
    return Promise.resolve();
  }
  // A video call starts with the camera on; joining or answering starts the way the camera was left last time.
  set({ phase: 'lobby', roomId, joining, video, micOn: true, camOn: video || rememberedCamera(), facing: 'user', error: null, people: [], lowBattery: null, peerBattery: {}, sharing: false, minimized: false, reconnecting: false });
  return Promise.resolve();
}

const CAMERA_KEY = `${STORED}.call.camera`;
function rememberedCamera(): boolean {
  try {
    return localStorage.getItem(CAMERA_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberCamera(on: boolean): void {
  try {
    localStorage.setItem(CAMERA_KEY, on ? '1' : '0');
  } catch {
    /* storage blocked: the camera starts the default way */
  }
}

export function setLobby(p: Partial<Pick<CallState, 'micOn' | 'camOn' | 'facing'>>): void {
  if (p.camOn !== undefined) rememberCamera(p.camOn);
  set(p);
}

export function cancelLobby(): void {
  const { roomId, joining } = useCall.getState();
  // Declining a ring from the pre-call screen.
  if (roomId && joining && useStore.getState().ring?.roomId === roomId) realtime.send({ t: 'call.decline', roomId });
  set({ phase: 'idle', roomId: null });
}

/** People silenced for this person on this device (not told to anyone). Cleared when the call ends. */
/**
 * The microphone can be "enabled" in LiveKit's state while the device track is dead: after the
 * phone dialer or another app takes the microphone, the browser ends or mutes the track and the
 * participant keeps reporting itself unmuted. Re-publishing is what the manual mute/unmute dance
 * does, so do it once here instead of asking the person to.
 */
async function reassertMic(r: Room, want: boolean): Promise<void> {
  if (!want) return;
  const pub = r.localParticipant.getTrackPublication(Track.Source.Microphone);
  const media = pub?.track?.mediaStreamTrack;
  const live = !!pub && !pub.isMuted && !!media && media.readyState === 'live' && !media.muted;
  if (live) return;
  await r.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
  await r.localParticipant.setMicrophoneEnabled(true).catch(() => undefined);
}

const mutedForMe = new Set<string>();

export const isMutedForMe = (identity: string): boolean => mutedForMe.has(identity);

export function toggleMuteForMe(identity: string): void {
  if (mutedForMe.has(identity)) mutedForMe.delete(identity);
  else mutedForMe.add(identity);
  refresh();
}

const held = new HeldCameras<VideoTrack>();
const heldPeople = new HeldPeople<CallPerson>();
let heldTimer = 0;
const refreshIn = (ms: number): void => {
  window.clearTimeout(heldTimer);
  heldTimer = window.setTimeout(refresh, Math.min(ms, GONE_MS) + 20);
};

/** The camera to show for someone else: the last one for a moment longer when it is sent anew. */
function shownCamera(id: string, now: CameraNow<VideoTrack>): VideoTrack | undefined {
  const { track, again } = held.look(id, performance.now(), now);
  if (again !== undefined) refreshIn(again);
  return track;
}

function personOf(p: Participant, local: boolean): CallPerson {
  const userId = p.identity.split(':')[0] ?? p.identity;
  const user = useStore.getState().users[userId];
  // While a camera is sent anew there can be two for a moment: the last one that works counts.
  const cams = [...p.trackPublications.values()].filter((t) => t.source === Track.Source.Camera);
  const cam = cams.filter((t) => t.track && !t.isMuted).at(-1) ?? cams.at(-1);
  const on = !!cam && !cam.isMuted && !!cam.track;
  const camera = local ? (cam?.track as VideoTrack | undefined) : shownCamera(p.identity, on ? { is: 'on', track: cam.track as VideoTrack } : { is: !cam ? 'none' : cam.isMuted ? 'muted' : 'coming' });
  const scr = p.getTrackPublication(Track.Source.ScreenShare);
  return {
    identity: p.identity,
    userId,
    name: local ? useStore.getState().me?.displayName ?? 'You' : user?.displayName || p.name || 'Someone',
    isLocal: local,
    micOn: p.isMicrophoneEnabled,
    camOn: local ? on : !!camera,
    speaking: p.isSpeaking,
    mutedByMe: !local && mutedForMe.has(p.identity),
    camera,
    screen: scr?.track as VideoTrack | undefined,
  };
}

function refresh(): void {
  // While a dropped call is on its way back the room is empty: who was in it stays on screen, and my microphone and camera stay chosen.
  if (!room || room.state !== ConnectionState.Connected) return;
  for (const p of room.remoteParticipants.values()) p.setVolume(mutedForMe.has(p.identity) ? 0 : 1);
  const { people: others, again } = heldPeople.look(performance.now(), [...room.remoteParticipants.values()].map((p) => personOf(p, false)));
  if (again !== undefined) refreshIn(again);
  held.keepOnly(new Set(others.map((p) => p.identity)));
  const people = [personOf(room.localParticipant, true), ...others];
  const localCam = room.localParticipant.getTrackPublication(Track.Source.Camera);
  set({
    people,
    micOn: room.localParticipant.isMicrophoneEnabled,
    camOn: !!localCam && !localCam.isMuted,
    sharing: !!room.localParticipant.getTrackPublication(Track.Source.ScreenShare),
  });
}

async function keepAwake(): Promise<void> {
  try {
    wake = (await navigator.wakeLock?.request('screen')) ?? null;
  } catch {
    wake = null;
  }
}

function watchBattery(r: Room): void {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void }> };
  if (!nav.getBattery) return;
  let dead = false;
  const announced = new Set<number>();
  let told = false;
  const send = (level: number, charging: boolean): void => {
    void r.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ level, charging })), { reliable: true, topic: BATTERY_TOPIC }).catch(() => undefined);
  };
  void nav.getBattery().then((b) => {
    if (dead) return;
    const check = (): void => {
      const level = Math.round(b.level * 100);
      if ((b.charging || level > BATTERY_STEPS[0]!) && useCall.getState().lowBattery !== null) {
        set({ lowBattery: null });
        if (told) send(level, b.charging);
        told = false;
      }
      if (batteryCrossed(level, b.charging, announced)) {
        set({ lowBattery: level });
        told = true;
        send(level, false);
        navigator.vibrate?.([250, 120, 250]);
      }
    };
    for (const e of ['levelchange', 'chargingchange']) b.addEventListener(e, check);
    check();
    battery = { stop: () => { dead = true; for (const e of ['levelchange', 'chargingchange']) b.removeEventListener(e, check); } };
  }).catch(() => undefined);
}

/** Trying again doesn't help: the person has to do something first. */
class Refused extends Error {}

/** A place in the call. How it is encrypted is up to the server; it never becomes less than that here. */
async function askToken(roomId: string, key: CallKey): Promise<CallToken & { encryption: CallEncryption }> {
  const t = await api.callToken(roomId, key.forToken());
  const { rooms, e2ee } = useStore.getState();
  // A server that says nothing doesn't know call keys yet. And none can switch off the encryption of an encrypted chat's calls.
  let encryption: CallEncryption = t.encryption ?? { mode: 'none' };
  if (encryption.mode === 'none' && rooms.find((r) => r.id === roomId)?.encrypted) encryption = { mode: 'chat' };
  if (!['none', 'chat', 'call'].includes(encryption.mode)) throw new Refused('Reload Hearth to join this call.');
  if (encryption.mode === 'chat' && !e2ee.key) throw new Refused('This call is end-to-end encrypted. Set up encryption in this browser first.');
  return { ...t, encryption };
}

/** Joins with the key set before anything of mine can go out. The key is fetched while the line is made. */
async function enter(r: Room, roomId: string, { url, token, encryption }: CallToken & { encryption: CallEncryption }, key: CallKey): Promise<void> {
  const { provider } = seal;
  const setKey = async (): Promise<void> => {
    if (encryption.mode === 'none') return;
    const group = useStore.getState().e2ee.key;
    const media = encryption.mode === 'call' ? await key.get(encryption) : group && mediaKeyFromGroup(group, roomId);
    if (!media || !provider) throw new Error('This call has no key.');
    await provider.setKey(media);
  };
  // Let LiveKit supply its configured STUN/TURN routes and transport fallback.
  await Promise.all([r.connect(url, token), setKey()]);
  if (encryption.mode !== 'none') await r.setE2EEEnabled(true);
}

/** Everything that hangs on the room, and its worker, which holds the key too. */
async function closeRoom(): Promise<void> {
  line?.stop(); line = null;
  stopAudio?.(); stopAudio = null;
  battery?.stop(); battery = null;
  const [r, { worker }] = [room, seal];
  room = null;
  seal = { mode: 'none' };
  await r?.disconnect().catch(() => undefined);
  worker?.terminate();
}

function makeRoom(roomId: string, attempt: number, mode: CallEncryption['mode']): Room {
  const prefs = usePrefs.getState();
  const options: RoomOptions = {
    adaptiveStream: true,
    dynacast: true,
    // The browser's own echo cancelling and noise suppression, as in the Hearth web client.
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: prefs.lessNoise, autoGainControl: true },
    videoCaptureDefaults: prefs.camId ? { deviceId: prefs.camId } : { facingMode: useCall.getState().facing },
  };
  if (prefs.micId) options.audioCaptureDefaults = { ...options.audioCaptureDefaults, deviceId: prefs.micId };
  seal = { mode };
  if (mode !== 'none') {
    seal.provider = new ExternalE2EEKeyProvider();
    seal.worker = new Worker(new URL('livekit-client/e2ee-worker', import.meta.url), { type: 'module' });
    options.encryption = { keyProvider: seal.provider, worker: seal.worker };
  }
  const r = new Room(options);
  room = r;
  guardRoom(r, (e) => { if (room === r) useStore.getState().showToast(e.message || 'The camera or microphone could not be changed.'); });
  stopAudio = ownRoomAudio(r);
  installFrontFlip(r);
  held.keepOnly(new Set());
  for (const e of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged]) r.on(e, refresh);
  r.localParticipant.on(ParticipantEvent.IsSpeakingChanged, refresh);
  r.on(RoomEvent.ParticipantDisconnected, (p) => set((st) => { const { [p.identity]: _gone, ...rest } = st.peerBattery; void _gone; return { peerBattery: rest }; }));
  r.on(RoomEvent.DataReceived, (data, p, _kind, topic) => {
    if ((topic !== BATTERY_TOPIC && topic !== OLD_BATTERY_TOPIC) || !p) return;
    try {
      const m = JSON.parse(new TextDecoder().decode(data)) as { level: number; charging?: boolean };
      set((st) => {
        const rest = { ...st.peerBattery };
        if (m.charging || m.level > 20) delete rest[p.identity];
        else rest[p.identity] = { name: personOf(p, false).name, level: m.level };
        return { peerBattery: rest };
      });
      if (!m.charging && m.level <= 20 && usePrefs.getState().lowBatteryNotes) navigator.vibrate?.([200, 100, 200]);
    } catch {
      /* not a battery message */
    }
  });
  r.on(RoomEvent.Disconnected, (reason) => {
    if (room !== r || rejoining || useCall.getState().phase !== 'connected') return;
    if (reason !== undefined && FINAL.includes(reason)) void leaveCall(false);
    else void rejoin(r, roomId, attempt);
  });
  r.on(RoomEvent.Reconnecting, () => { if (room === r) set({ reconnecting: true }); });
  r.on(RoomEvent.SignalReconnecting, () => { if (room === r) set({ reconnecting: true }); });
  // A reconnected session keeps the published track, but the device behind it may be gone.
  r.on(RoomEvent.Reconnected, () => { if (room === r) { held.renew(); heldPeople.renew(); set({ reconnecting: false }); refresh(); } void reassertMic(r, useCall.getState().micOn); });
  return r;
}

/** What goes on for as long as the call does, once it is connected. */
function lookAfter(r: Room): void {
  watchBattery(r);
  line = holdLine(r, () => { const q = useCall.getState().shareQuality; return q ? SHARE_SPEC[q].giveWay : null; });
}

/** Connect for real: from the lobby's Start or Join. */
export async function connectCall(): Promise<void> {
  const s = useCall.getState();
  if (s.phase !== 'lobby' || !s.roomId) return;
  const roomId = s.roomId;
  set({ phase: 'connecting', error: null });
  const attempt = ++generation;
  const key = callKey = new CallKey(roomId);
  try {
    // First, so that nobody's phone rings for a call I can't be in.
    const place = await askToken(roomId, key);
    if (attempt !== generation) return;
    if (!s.joining) realtime.send({ t: 'call.start', roomId });
    heldPeople.clear();
    const r = makeRoom(roomId, attempt, place.encryption.mode);
    await enter(r, roomId, place, key);
    if (attempt !== generation) { await r.disconnect(); return; }
    await r.startAudio().catch(() => undefined);
    realtime.send({ t: 'call.join', roomId });
    if (s.joining && useStore.getState().ring?.roomId === roomId) realtime.send({ t: 'call.accept', roomId });
    set({ phase: 'connected', startedAt: Date.now() });
    await Promise.allSettled([
      reassertMic(r, s.micOn),
      s.camOn ? r.localParticipant.setCameraEnabled(true, cameraOptions()).catch(cameraRefused) : Promise.resolve(),
    ]);
    if (attempt !== generation) return;
    const speaker = usePrefs.getState().speakerId;
    if (speaker) await r.switchActiveDevice('audiooutput', speaker).catch(() => undefined);
    const devices = await Room.getLocalDevices('videoinput').catch(() => []);
    set({ canFlip: devices.length > 1 });
    refresh();
    void keepAwake();
    lookAfter(r);
  } catch (e) {
    if (attempt !== generation) return;
    dropKey();
    void closeRoom();
    set({ phase: 'error', error: e instanceof Error ? e.message : 'The call could not start.' });
  }
}

/** The call was ended on purpose: it was closed, I was taken out of it, or I joined it somewhere else. */
const FINAL = [DisconnectReason.CLIENT_INITIATED, DisconnectReason.DUPLICATE_IDENTITY, DisconnectReason.PARTICIPANT_REMOVED, DisconnectReason.ROOM_DELETED, DisconnectReason.ROOM_CLOSED];
const GIVE_UP = 10 * 60_000;
let rejoining = false;

/** The line was gone for longer than LiveKit tries. The call goes on for the others, so it is joined again until that works or I leave. */
async function rejoin(r: Room, roomId: string, attempt: number): Promise<void> {
  const key = callKey;
  if (!key) return;
  let refused: string | null = null;
  let fresh = false;
  const { micOn, camOn } = useCall.getState();
  const since = Date.now();
  rejoining = true;
  heldPeople.clear();
  // The picture that stood still is gone; the name and avatar stay.
  set((s) => ({ reconnecting: true, sharing: false, people: s.people.map((p) => ({ ...p, camera: undefined, screen: undefined, speaking: false })) }));
  try {
    for (let n = 0; attempt === generation && Date.now() - since < GIVE_UP; n++) {
      if (n > 0) await waitForNetwork(Math.min(1000 * 2 ** (n - 1), 10_000));
      if (attempt !== generation) return;
      try {
        const place = await askToken(roomId, key);
        if (attempt !== generation) return;
        if (place.encryption.mode !== seal.mode) {
          await closeRoom();
          if (attempt !== generation) return;
          r = makeRoom(roomId, attempt, place.encryption.mode);
          fresh = true;
        }
        await enter(r, roomId, place, key);
      } catch (e) {
        if (attempt !== generation) return;
        // The app is too old for this call, or lacks what it takes.
        if (e instanceof Refused || (e instanceof ApiError && e.body?.code === 'call_encrypted')) { refused = e.message; break; }
        // Not in this chat any more.
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) break;
        console.warn('call: could not join again yet', e);
        // It may be in already, only without the key.
        await r.disconnect().catch(() => undefined);
        continue;
      }
      if (attempt !== generation) { await r.disconnect(); return; }
      rejoining = false;
      realtime.send({ t: 'call.join', roomId });
      await Promise.allSettled([
        reassertMic(r, micOn),
        camOn ? r.localParticipant.setCameraEnabled(true, cameraOptions()).catch(cameraRefused) : Promise.resolve(),
      ]);
      if (attempt === generation) {
        if (fresh) lookAfter(r);
        set({ reconnecting: false });
        refresh();
      }
      return;
    }
  } finally {
    if (attempt === generation) rejoining = false;
  }
  if (attempt !== generation) return;
  await leaveCall();
  if (refused) set({ phase: 'error', error: refused });
}

/** The key goes with the call. */
function dropKey(): void {
  callKey?.drop();
  callKey = null;
}

/** Waits [ms], or less when the network comes back before that. */
function waitForNetwork(ms: number): Promise<void> {
  return new Promise((done) => {
    const go = (): void => { clearTimeout(timer); window.removeEventListener('online', go); done(); };
    const timer = setTimeout(go, ms);
    window.addEventListener('online', go);
  });
}

export async function leaveCall(playEnd = true): Promise<void> {
  generation++;
  rejoining = false;
  dropKey();
  mutedForMe.clear();
  const { roomId } = useCall.getState();
  if (roomId) realtime.send({ t: 'call.leave', roomId });
  void wake?.release().catch(() => undefined);
  wake = null;
  await closeRoom();
  set({ phase: 'idle', roomId: null, people: [], sharing: false, lowBattery: null, peerBattery: {}, minimized: false, reconnecting: false });
  if (playEnd) playSound('end');
}

export const setMinimized = (minimized: boolean): void => set({ minimized });

export function dismissError(): void {
  set({ phase: 'idle', roomId: null, error: null });
}

export async function toggleMic(): Promise<void> {
  if (!room || rejoining) return;
  await room.localParticipant.setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled).catch((e: Error) => useStore.getState().showToast(e.message));
  refresh();
}

/** The camera as it is to be opened. A background goes on before anything is sent, so the room is never seen. */
function cameraOptions(): VideoCaptureOptions {
  const p = usePrefs.getState();
  const from = p.camId ? { deviceId: p.camId } : { facingMode: useCall.getState().facing };
  return p.background !== 'off' && canChangeBackground() ? { ...from, processor: new RoomFilter(backgroundFailed) } : from;
}

const NO_BACKGROUND = "Your background could not be made, so your camera is off.";
let offForBackground = false;

function cameraRefused(e: Error): void {
  const say = /background/i.test(e.message);
  if (say) offForBackground = true;
  useStore.getState().showToast(say ? NO_BACKGROUND : e.name === 'NotAllowedError' ? 'Allow the camera to be seen in the call.' : e.message);
}

function backgroundFailed(): void {
  offForBackground = true;
  useStore.getState().showToast(NO_BACKGROUND);
  void dropCamera().then(refresh);
}

/** Take the camera out of the call altogether; the next time it opens with the choices made by then. */
async function dropCamera(): Promise<void> {
  await line?.settled();
  const track = room?.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
  if (room && track) await room.localParticipant.unpublishTrack(track, true).catch(() => undefined);
}

/** Your room, your room blurred, or one plain colour. */
export async function setBackground(background: Background): Promise<void> {
  const was = usePrefs.getState().background;
  usePrefs.getState().set({ background });
  if (!room || was === background || (was !== 'off' && background !== 'off')) return;
  await line?.settled();
  if (!room) return;
  const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
  const track = pub?.track as LocalVideoTrack | undefined;
  try {
    if (track && pub?.isMuted === false) {
      if (background === 'off') await track.stopProcessor();
      else await track.setProcessor(new RoomFilter(backgroundFailed));
    } else {
      await dropCamera();
      if (background === 'off' && offForBackground) await room.localParticipant.setCameraEnabled(true, cameraOptions());
    }
    if (background === 'off') offForBackground = false;
  } catch {
    if (background !== 'off') backgroundFailed();
  }
  refresh();
}

/** Another microphone, camera or speaker, also in the middle of a call. */
export async function chooseDevice(kind: MediaDeviceKind, id: string): Promise<void> {
  usePrefs.getState().set(kind === 'audioinput' ? { micId: id } : kind === 'videoinput' ? { camId: id } : { speakerId: id });
  if (kind === 'videoinput') await line?.settled();
  await room?.switchActiveDevice(kind, id || 'default').catch((e: Error) => useStore.getState().showToast(e.message));
}

/** Noise cancelling on or off, also in the middle of a call: the browser opens the microphone again with the new choice. */
export async function setLessNoise(on: boolean): Promise<void> {
  usePrefs.getState().set({ lessNoise: on });
  if (!room) return;
  const capture = { ...room.options.audioCaptureDefaults, noiseSuppression: on };
  room.options.audioCaptureDefaults = capture;
  const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
  // A muted microphone may be closed; it takes the choice when it opens.
  if (track && !track.isMuted) await track.restartTrack(capture).catch((e: Error) => useStore.getState().showToast(e.message));
}

export async function toggleCamera(): Promise<void> {
  if (!room || rejoining) return;
  await line?.settled();
  rememberCamera(room.localParticipant.getTrackPublication(Track.Source.Camera)?.isMuted !== false);
  const on = room.localParticipant.getTrackPublication(Track.Source.Camera)?.isMuted === false;
  await room.localParticipant.setCameraEnabled(!on, cameraOptions()).catch(cameraRefused);
  refresh();
}

export async function flipCamera(): Promise<void> {
  if (!room || rejoining) return;
  await line?.settled();
  const next = useCall.getState().facing === 'user' ? 'environment' : 'user';
  const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
  try {
    usePrefs.getState().set({ camId: '' });
    if (track) await track.restartTrack({ facingMode: next });
    set({ facing: next });
  } catch (e) {
    useStore.getState().showToast(e instanceof Error ? e.message : 'Could not switch the camera.');
  }
  refresh();
}

/**
 * How a shared screen is sent. The default of a call library is a still-picture mode (15 frames a second), which is poor for a game. Gaming keeps
 * the frame rate up and lets the sharpness give way when the line is short; Sharp text does the opposite. A higher bitrate is asked for in each.
 */
export type ShareQuality = 'gaming' | 'everyday' | 'sharp';
export interface ShareChoice { quality: ShareQuality; sound: boolean }

export const SHARE_QUALITIES: Array<{ id: ShareQuality; label: string }> = [
  { id: 'gaming', label: 'Gaming' },
  { id: 'everyday', label: 'Everyday' },
  { id: 'sharp', label: 'Sharp text' },
];

const SHARE_SPEC = {
  gaming: { fps: 60, bitrate: 9_000_000, hint: 'motion', giveWay: 'maintain-framerate' },
  everyday: { fps: 30, bitrate: 4_500_000, hint: 'motion', giveWay: 'content' },
  sharp: { fps: 15, bitrate: 3_500_000, hint: 'text', giveWay: 'maintain-resolution' },
} as const;

/** A shared screen goes out in this size too. Whoever has a slow line gets it from the call server; the whole one wouldn't get through. */
const SMALL_SHARE = new VideoPreset(960, 540, 450_000, 15);

/** How a shared screen is published. */
export function shareAs(quality: ShareQuality): TrackPublishOptions {
  const spec = SHARE_SPEC[quality];
  return {
    screenShareEncoding: { maxBitrate: spec.bitrate, maxFramerate: spec.fps },
    screenShareSimulcastLayers: [SMALL_SHARE],
    degradationPreference: spec.giveWay === 'content' ? 'balanced' : spec.giveWay,
    simulcast: true,
  };
}

const SHARE_KEY = `${STORED}.share`;
export function savedShareChoice(): ShareChoice {
  try {
    const v = JSON.parse(localStorage.getItem(SHARE_KEY) ?? 'null') as Partial<ShareChoice> | null;
    if (v && (v.quality === 'gaming' || v.quality === 'everyday' || v.quality === 'sharp')) return { quality: v.quality, sound: v.sound !== false };
  } catch {
    /* nothing saved */
  }
  return { quality: 'everyday', sound: true };
}

export function saveShareChoice(choice: ShareChoice): void {
  try { localStorage.setItem(SHARE_KEY, JSON.stringify(choice)); } catch { /* the choice is not remembered */ }
}

/**
 * Start sharing the screen the way chosen in the call settings. The browser asks which screen or window. While sharing, what is picked
 * takes the old share's place in the same video; closing the browser's picker leaves everything as it was.
 */
export async function startScreenShare(choice: ShareChoice = savedShareChoice()): Promise<void> {
  if (!room) return;
  const spec = SHARE_SPEC[choice.quality];
  const me = room.localParticipant;
  try {
    // The browser never gives more pictures than asked for here, so the most, and then what this quality needs.
    const capture: ScreenShareCaptureOptions = { audio: choice.sound, systemAudio: 'include', contentHint: spec.hint, resolution: { width: 1920, height: 1080, frameRate: SHARE_SPEC.gaming.fps }, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' };
    const send = shareAs(choice.quality);
    if (!me.getTrackPublication(Track.Source.ScreenShare)) {
      await me.setScreenShareEnabled(true, capture, send);
    } else {
      const picked = await me.createScreenTracks(capture);
      try {
        await shareInstead(me, picked, send);
      } catch (e) {
        for (const t of picked) t.stop();
        throw e;
      }
    }
    set({ shareQuality: choice.quality });
    await sendInQuality(me, choice.quality).catch(() => undefined);
  } catch {
    /* the person closed the picker */
  }
  refresh();
}

/** Another quality for the screen that is shared now, without asking again what to share. */
export async function changeShareQuality(quality: ShareQuality): Promise<void> {
  const now = useCall.getState().shareQuality;
  if (!room || !now || now === quality) return;
  set({ shareQuality: quality });
  try {
    await sendInQuality(room.localParticipant, quality);
  } catch {
    /* the share ended meanwhile, or this browser can't change it while it runs */
  }
}

/** A video keeps the limits it was published with, also when another screen takes its place, so they are set anew. */
export async function sendInQuality(me: LocalParticipant, quality: ShareQuality): Promise<void> {
  const track = me.getTrackPublication(Track.Source.ScreenShare)?.track as LocalVideoTrack | undefined;
  if (!track) return;
  const spec = SHARE_SPEC[quality];
  track.mediaStreamTrack.contentHint = spec.hint;
  const limits = track.sender?.getParameters();
  if (track.sender && limits?.encodings?.length) {
    // "q" is the small size, which stays as it is; a window too small for two sizes has only that name
    for (const e of limits.encodings) if (e.rid !== 'q' || limits.encodings.length === 1) Object.assign(e, { maxBitrate: spec.bitrate, maxFramerate: spec.fps });
    await track.sender.setParameters(limits);
  }
  await track.mediaStreamTrack.applyConstraints({ ...track.mediaStreamTrack.getConstraints(), frameRate: spec.fps });
}

/** Puts newly picked screen tracks where the ones shared now are. The old share may have ended while the picker was open. */
export async function shareInstead(me: LocalParticipant, picked: LocalTrack[], send: TrackPublishOptions): Promise<void> {
  for (const source of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
    const old = me.getTrackPublication(source)?.track as LocalVideoTrack | LocalAudioTrack | undefined;
    const now = picked.find((t) => t.source === source);
    if (old && now) await old.replaceTrack(now.mediaStreamTrack, false);
    else if (now) await me.publishTrack(now, send);
    else if (old) await me.unpublishTrack(old);
  }
}

/** What the shared screen is being sent as (frames a second, size, bitrate), for checking a quality setting. Also reachable from the console. */
export async function shareStats(): Promise<Array<{ fps: number; width: number; height: number; kbps: number; codec: string; limited: string }>> {
  const track = room?.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track as LocalVideoTrack | undefined;
  const stats = (await track?.getSenderStats()) ?? [];
  return stats.map((s) => ({ fps: s.framesPerSecond ?? 0, width: s.frameWidth ?? 0, height: s.frameHeight ?? 0, kbps: Math.round((s.targetBitrate ?? 0) / 1000), codec: '', limited: s.qualityLimitationReason ?? '' }));
}
(window as unknown as { __hearthShareStats?: typeof shareStats }).__hearthShareStats = shareStats;

export async function stopScreenShare(): Promise<void> {
  if (!room) return;
  try {
    await room.localParticipant.setScreenShareEnabled(false);
  } catch {
    /* already stopped */
  }
  set({ shareQuality: null });
  refresh();
}

export const canShareScreen = (): boolean => !!navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices;
export { RemoteParticipant };
