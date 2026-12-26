import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomEvent, type RoomOptions } from 'livekit-client';
import { api, ApiError } from './api';
import { connectCall, leaveCall, startCall, useCall } from './call';
import { bytesToBase64, generateGroupKey, groupKeyId, mediaKeyFromGroup } from './crypto';
import { loadOrCreateDevice } from './group';
import { wrapCallKey } from './callKey';
import { useStore } from './store';
import type { CallEncryption, CallToken, Room as Chat } from './types';

/** What happened, in order, over all rooms. */
const { log, rooms, workers } = vi.hoisted(() => ({ log: [] as string[], rooms: [] as FakeRoom[], workers: { open: 0 } }));
interface FakeRoom { options: RoomOptions; fire(e: string, ...a: unknown[]): void }

vi.mock('livekit-client', async (original) => {
  const real = await original<typeof import('livekit-client')>();
  class Room {
    state = 'disconnected';
    remoteParticipants = new Map();
    listeners: Array<[string, (...a: unknown[]) => void]> = [];
    localParticipant = {
      identity: 'me', isMicrophoneEnabled: true, trackPublications: new Map(), on: () => undefined, getTrackPublication: () => undefined,
      setMicrophoneEnabled: async (on: boolean) => { if (on) log.push('mic'); }, setCameraEnabled: async () => undefined,
    };
    static getLocalDevices = async () => [];
    constructor(public options: RoomOptions) { rooms.push(this); log.push('room'); }
    on(e: string, f: () => void): this { this.listeners.push([e, f]); return this; }
    off(): this { return this; }
    fire(e: string, ...a: unknown[]): void { for (const [name, f] of this.listeners) if (name === e) f(...a); }
    async connect(): Promise<void> { this.state = 'connected'; }
    async disconnect(): Promise<void> { this.state = 'disconnected'; }
    async setE2EEEnabled(): Promise<void> { log.push('sealed'); }
    async startAudio(): Promise<void> { /* nothing to play */ }
  }
  class ExternalE2EEKeyProvider { async setKey(k: string): Promise<void> { log.push(`key ${k}`); } }
  return { ...real, Room, ExternalE2EEKeyProvider };
});
vi.mock('./roomAudio', () => ({ ownRoomAudio: () => () => undefined }));
vi.mock('./callLine', () => ({ holdLine: () => ({ stop: () => undefined, settled: async () => undefined }) }));
vi.mock('./sounds', () => ({ playSound: () => undefined }));
vi.stubGlobal('Worker', class { constructor() { workers.open++; } terminate(): void { workers.open--; } });
vi.stubGlobal('isSecureContext', true);
vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: () => undefined } }));

const ROOM = 'room-1';
const chatKey = generateGroupKey();
const callKeys = [generateGroupKey(), generateGroupKey()] as const;
const b64 = callKeys.map(bytesToBase64);
const call = (n: 0 | 1): CallEncryption => ({ mode: 'call', keyId: groupKeyId(callKeys[n]), wrap: wrapCallKey(ROOM, loadOrCreateDevice().publicKey, callKeys[n]) });
const token = vi.spyOn(api, 'callToken');
const place = (encryption?: CallEncryption): CallToken => ({ url: 'ws://x', token: 't', room: 'r', ...(encryption && { encryption }) });

async function join(encrypted: boolean, encryption?: CallEncryption): Promise<void> {
  useStore.setState((s) => ({ rooms: [{ id: ROOM, encrypted } as Chat], e2ee: { ...s.e2ee, key: chatKey } }));
  token.mockResolvedValue(place(encryption));
  await startCall(ROOM, false);
  await connectCall();
  expect(useCall.getState().phase).toBe('connected');
}
/** The line goes for good, and what the server says when asked again. */
async function dropped(answer: CallToken | Error): Promise<void> {
  log.length = 0;
  if (answer instanceof Error) token.mockRejectedValue(answer);
  else token.mockResolvedValue(answer);
  rooms.at(-1)!.fire(RoomEvent.Disconnected);
  await vi.waitFor(() => expect(useCall.getState().reconnecting).toBe(false));
}

beforeEach(async () => {
  await leaveCall(false);
  expect(workers.open).toBe(0);
  log.length = rooms.length = 0;
  token.mockReset();
});

describe('how a call is encrypted', () => {
  it('goes by the chat on a server that does not know call keys', async () => {
    await join(false);
    expect(log).toEqual(['room', 'mic']);
    expect(rooms[0]!.options.encryption).toBeUndefined();
    await leaveCall(false);
    log.length = 0;
    await join(true);
    expect(log).toEqual(['room', `key ${mediaKeyFromGroup(chatKey, ROOM)}`, 'sealed', 'mic']);
  });

  it('is up to the server, except that an encrypted chat never has an open call', async () => {
    await join(false, { mode: 'chat' });
    expect(log).toContain(`key ${mediaKeyFromGroup(chatKey, ROOM)}`);
    await leaveCall(false);
    log.length = 0;
    await join(true, { mode: 'none' });
    expect(log).toEqual(['room', `key ${mediaKeyFromGroup(chatKey, ROOM)}`, 'sealed', 'mic']);
  });

  it('has the key of the call set before the microphone goes out', async () => {
    await join(false, call(0));
    expect(log).toEqual(['room', `key ${b64[0]}`, 'sealed', 'mic']);
  });

  it('joins again in the same room with the same key, or with the new one', async () => {
    await join(false, call(0));
    await dropped(place({ ...call(0), wrap: null }));
    expect(log).toEqual([`key ${b64[0]}`, 'sealed', 'mic']);
    await dropped(place(call(1)));
    expect(log).toEqual([`key ${b64[1]}`, 'sealed', 'mic']);
    expect(rooms).toHaveLength(1);
  });

  it('takes another room when the way of encrypting changed', async () => {
    await join(false, { mode: 'none' });
    await dropped(place(call(0)));
    expect(log).toEqual(['room', `key ${b64[0]}`, 'sealed', 'mic']);
    expect(rooms[1]!.options.encryption).toBeDefined();
    // and that one is looked after too
    await dropped(place({ ...call(0), wrap: null }));
    expect(log).toEqual([`key ${b64[0]}`, 'sealed', 'mic']);
  });

  it('stops trying and says why when this app became too old for the call', async () => {
    await join(false, { mode: 'none' });
    await dropped(new ApiError(403, 'Update Hearth to join this call.', { code: 'call_encrypted' }));
    await vi.waitFor(() => expect(useCall.getState()).toMatchObject({ phase: 'error', error: 'Update Hearth to join this call.' }));
    expect(token).toHaveBeenCalledTimes(2);
  });
});
