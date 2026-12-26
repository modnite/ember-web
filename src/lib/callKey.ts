import { api, ApiError } from './api';
import { bytesToBase64, generateGroupKey, generateIdentity, groupKeyId, publicKeyFromB64, publicKeyToB64, unwrapKey, wrapKey } from './crypto';
import { deviceId } from './device';
import { loadOrCreateDevice, type DeviceIdentity } from './group';
import type { CallKeyNow, CallWrap } from './types';

/**
 * One random key per call, whether the chat is encrypted or not. The first device in makes it and wraps it to the devices of the
 * chat's members; the server stores the wraps and can't open them. The key is only ever in memory.
 */
const POLL_MS = 500;
const GIVE_UP_MS = 10_000;
export const NO_KEY = "Couldn't get the key for this call. Try again.";

const purpose = (roomId: string): string => `hearth:callwrap:${roomId}`;

export function wrapCallKey(roomId: string, publicKey: Uint8Array, key: Uint8Array): CallWrap {
  const { eph, n, ct } = wrapKey(publicKey, key, purpose(roomId));
  return { eph, n, ct };
}

/** Null when the wrap isn't for this device or this room, or holds another key than it says. */
export function openCallWrap(roomId: string, secretKey: Uint8Array, keyId: string, wrap: CallWrap): Uint8Array | null {
  try {
    const key = unwrapKey(secretKey, wrap, purpose(roomId));
    return key.length === 32 && groupKeyId(key) === keyId ? key : null;
  } catch {
    return null;
  }
}

/** Whether this browser can encrypt a call at all. A browser that can't doesn't tell the server that it knows call keys. */
export function canSealCalls(): boolean {
  return typeof RTCRtpSender !== 'undefined' && ('createEncodedStreams' in RTCRtpSender.prototype || 'RTCRtpScriptTransform' in globalThis);
}

/** The key pair of this browser. With storage blocked it lasts as long as the call. */
function thisDevice(): DeviceIdentity {
  try {
    return loadOrCreateDevice();
  } catch {
    return { deviceId: deviceId(), ...generateIdentity() };
  }
}

const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

export class CallKey {
  private readonly device = thisDevice();
  private held: { id: string; key: Uint8Array } | null = null;
  private dropped = false;

  constructor(private readonly roomId: string) {}

  /** What the token request says about this device. */
  forToken(): { callKeys: 1; keyDevice: string; publicKey: string } | null {
    return canSealCalls() ? { callKeys: 1, keyDevice: this.device.deviceId, publicKey: publicKeyToB64(this.device.publicKey) } : null;
  }

  /** The call's key as LiveKit takes it. `now` is what the server said with the token. */
  async get(now: Partial<CallKeyNow>): Promise<string> {
    const until = Date.now() + GIVE_UP_MS;
    for (;;) {
      if (this.dropped) throw new Error(NO_KEY);
      if (!now.keyId) now = await this.claim();
      if (now.keyId && this.held?.id !== now.keyId) {
        const key = now.wrap ? openCallWrap(this.roomId, this.device.secretKey, now.keyId, now.wrap) : null;
        this.held = key && !this.dropped ? { id: now.keyId, key } : null;
      }
      if (now.keyId && this.held) return bytesToBase64(this.held.key);
      if (Date.now() + POLL_MS > until) throw new Error(NO_KEY);
      await pause(POLL_MS);
      now = await this.poll(now);
    }
  }

  /** A hiccup of the line isn't the end of it; the time limit is. */
  private async poll(last: Partial<CallKeyNow>): Promise<Partial<CallKeyNow>> {
    if (this.dropped) return last;
    try {
      return await api.callKey(this.roomId, this.device.deviceId);
    } catch (e) {
      if (e instanceof ApiError && e.status > 0 && e.status < 500) throw e;
      return { keyId: last.keyId, wrap: null };
    }
  }

  /** Makes a key and offers it. The first one the server gets is the call's key, so the answer may name someone else's. */
  private async claim(): Promise<CallKeyNow> {
    const key = generateGroupKey();
    const id = groupKeyId(key);
    const { devices } = await api.callDevices(this.roomId);
    const targets = new Map(devices.map((d) => [d.id, d.publicKey]));
    targets.set(this.device.deviceId, publicKeyToB64(this.device.publicKey));
    const wraps = [...targets].flatMap(([device, publicKey]) => this.wrapFor(device, publicKey, key));
    // Before the answer: someone may be asking for it by then.
    this.held = this.dropped ? null : { id, key };
    const now = await api.putCallKey(this.roomId, { keyDevice: this.device.deviceId, keyId: id, wraps });
    if (now.keyId !== id && this.held?.id === id) this.held = null;
    return now;
  }

  /** One device with a broken public key must not keep the others from the call. */
  private wrapFor(device: string, publicKey: string, key: Uint8Array): Array<CallWrap & { device: string }> {
    try {
      return [{ device, ...wrapCallKey(this.roomId, publicKeyFromB64(publicKey), key) }];
    } catch {
      return [];
    }
  }

  /** `call.key.want`: a device that came later needs the key. */
  answer(frame: Record<string, unknown>): void {
    const { t, roomId, keyId, device, publicKey } = frame;
    if (t !== 'call.key.want' || roomId !== this.roomId || !this.held || keyId !== this.held.id || typeof device !== 'string' || typeof publicKey !== 'string') return;
    const wraps = this.wrapFor(device, publicKey, this.held.key);
    if (wraps.length) void api.putCallKey(this.roomId, { keyDevice: this.device.deviceId, keyId: this.held.id, wraps }).catch(() => undefined);
  }

  drop(): void {
    this.dropped = true;
    this.held?.key.fill(0);
    this.held = null;
  }
}
