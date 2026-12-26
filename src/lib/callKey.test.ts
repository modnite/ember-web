import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { connectCall, startCall, useCall } from './call';
import { CallKey, NO_KEY, openCallWrap, wrapCallKey } from './callKey';
import { bytesToBase64, generateGroupKey, generateIdentity, groupKeyId, publicKeyFromB64, publicKeyToB64, wrapGroupKey } from './crypto';
import { loadOrCreateDevice } from './group';
import { realtime } from './realtime';

const ROOM = 'room-1';
const key = generateGroupKey();
const id = groupKeyId(key);

describe('wrap', () => {
  const me = generateIdentity();
  const wrap = wrapCallKey(ROOM, me.publicKey, key);

  it('opens for the device it was made for, and only there', () => {
    expect(openCallWrap(ROOM, me.secretKey, id, wrap)).toEqual(key);
    expect(openCallWrap(ROOM, generateIdentity().secretKey, id, wrap)).toBeNull();
  });
  it('does not open in another room', () => expect(openCallWrap('room-2', me.secretKey, id, wrap)).toBeNull());
  it('is ignored when it holds another key than it says', () => expect(openCallWrap(ROOM, me.secretKey, groupKeyId(generateGroupKey()), wrap)).toBeNull());
  it('is not mixed up with a chat key wrap', () => expect(openCallWrap(ROOM, me.secretKey, id, wrapGroupKey(me.publicKey, key))).toBeNull());
  it('survives rubbish', () => expect(openCallWrap(ROOM, me.secretKey, id, { eph: '!', n: '', ct: 'AA==' })).toBeNull());
});

describe('getting the key', () => {
  const other = generateIdentity();
  const forMe = () => wrapCallKey(ROOM, loadOrCreateDevice().publicKey, key);
  const put = vi.spyOn(api, 'putCallKey');
  const poll = vi.spyOn(api, 'callKey');
  const devices = vi.spyOn(api, 'callDevices');

  beforeEach(() => {
    vi.useFakeTimers();
    for (const m of [put, poll, devices]) m.mockReset();
    devices.mockImplementation(async () => ({ devices: [{ id: 'other', publicKey: publicKeyToB64(other.publicKey) }, { id: 'broken', publicKey: 'AA==' }] }));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('opens the wrap that came with the token, as standard base64', async () => {
    expect(await new CallKey(ROOM).get({ keyId: id, wrap: forMe() })).toBe(bytesToBase64(key));
    expect(put).not.toHaveBeenCalled();
  });

  it('makes a key when there is none and wraps it for everyone, this device too', async () => {
    put.mockImplementation(async (_room, b) => ({ keyId: b.keyId, wrap: null }));
    const got = await new CallKey(ROOM).get({ keyId: null });
    const { keyId, wraps } = put.mock.calls[0]![1];
    expect(wraps.map((w) => w.device).sort()).toEqual(['other', loadOrCreateDevice().deviceId].sort());
    const theirs = openCallWrap(ROOM, other.secretKey, keyId, wraps.find((w) => w.device === 'other')!)!;
    expect(bytesToBase64(theirs)).toBe(got);
  });

  it('takes the key of whoever was first', async () => {
    put.mockImplementation(async () => ({ keyId: id, wrap: forMe() }));
    expect(await new CallKey(ROOM).get({ keyId: null })).toBe(bytesToBase64(key));
  });

  it('asks again until someone has wrapped it, also when the line hiccups or a wrap is wrong', async () => {
    put.mockImplementation(async () => ({ keyId: id, wrap: null }));
    poll.mockResolvedValueOnce({ keyId: id, wrap: null }).mockRejectedValueOnce(new ApiError(0, 'offline'))
      .mockResolvedValueOnce({ keyId: id, wrap: wrapCallKey(ROOM, other.publicKey, key) }).mockImplementation(async () => ({ keyId: id, wrap: forMe() }));
    const got = new CallKey(ROOM).get({ keyId: null });
    await vi.advanceTimersByTimeAsync(2000);
    expect(await got).toBe(bytesToBase64(key));
    expect(poll).toHaveBeenCalledTimes(4);
  });

  it('gives up after 10 seconds', async () => {
    poll.mockImplementation(async () => ({ keyId: id, wrap: null }));
    const got = expect(new CallKey(ROOM).get({ keyId: id, wrap: null })).rejects.toThrow(NO_KEY);
    await vi.advanceTimersByTimeAsync(10_000);
    await got;
    expect(poll).toHaveBeenCalledTimes(20);
  });

  it('keeps the key on joining again, and takes the new one when there is another', async () => {
    const k = new CallKey(ROOM);
    await k.get({ keyId: id, wrap: forMe() });
    expect(await k.get({ keyId: id, wrap: null })).toBe(bytesToBase64(key));
    const next = generateGroupKey();
    expect(await k.get({ keyId: groupKeyId(next), wrap: wrapCallKey(ROOM, loadOrCreateDevice().publicKey, next) })).toBe(bytesToBase64(next));
    expect(poll).not.toHaveBeenCalled();
  });

  it('wraps the key for a device that asks, only for the key it holds', async () => {
    put.mockImplementation(async (_room, b) => ({ keyId: b.keyId, wrap: null }));
    const k = new CallKey(ROOM);
    await k.get({ keyId: id, wrap: forMe() });
    const want = { t: 'call.key.want', roomId: ROOM, keyId: id, device: 'other', publicKey: publicKeyToB64(other.publicKey) };
    k.answer({ ...want, keyId: 'ffffffffffff' });
    k.answer({ ...want, roomId: 'room-2' });
    expect(put).not.toHaveBeenCalled();
    k.answer(want);
    expect(put).toHaveBeenCalledTimes(1);
    expect(openCallWrap(ROOM, other.secretKey, id, put.mock.calls[0]![1].wraps[0]!)).toEqual(key);
    k.drop();
    k.answer(want);
    expect(put).toHaveBeenCalledTimes(1);
  });
});

describe('the token request', () => {
  const token = vi.spyOn(api, 'callToken');
  const send = vi.spyOn(realtime, 'send').mockImplementation(() => undefined);
  beforeEach(async () => {
    token.mockReset();
    send.mockClear();
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: () => undefined } }));
    useCall.setState({ phase: 'idle' });
    await startCall(ROOM, false);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('says so when this app is too old for the call, and rings nobody', async () => {
    token.mockRejectedValue(new ApiError(403, 'Update Hearth to join this call.', { code: 'call_encrypted' }));
    await connectCall();
    expect(useCall.getState()).toMatchObject({ phase: 'error', error: 'Update Hearth to join this call.' });
    expect(send).not.toHaveBeenCalled();
  });

  it('never joins openly in a way of encrypting it does not know', async () => {
    token.mockResolvedValue({ url: 'ws://x', token: 't', room: 'r', encryption: { mode: 'later' as 'call' } });
    await connectCall();
    expect(useCall.getState().phase).toBe('error');
    expect(send).not.toHaveBeenCalled();
  });

  it('needs the chat key where the server says so', async () => {
    token.mockResolvedValue({ url: 'ws://x', token: 't', room: 'r', encryption: { mode: 'chat' } });
    await connectCall();
    expect(useCall.getState().error).toMatch(/Set up encryption/);
  });

  it('tells the server about call keys only in a browser that can encrypt', async () => {
    token.mockRejectedValue(new ApiError(403, 'x'));
    await connectCall();
    expect(token).toHaveBeenLastCalledWith(ROOM, null);
    vi.stubGlobal('RTCRtpSender', class { createEncodedStreams(): void { /* there */ } });
    const device = loadOrCreateDevice();
    expect(new CallKey(ROOM).forToken()).toEqual({ callKeys: 1, keyDevice: device.deviceId, publicKey: publicKeyToB64(device.publicKey) });
    expect(publicKeyFromB64(new CallKey(ROOM).forToken()!.publicKey)).toHaveLength(32);
  });
});
