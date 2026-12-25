import { ParticipantEvent, Room } from 'livekit-client';
import { afterEach, expect, it, vi } from 'vitest';
import { guardRoom } from './roomGuard';

type Inner = { startAudio: () => Promise<void>; selectDefaultDevices: () => Promise<void>; acquireAudioContext: () => Promise<void>; setupLocalParticipantEvents: () => void };
const unheard: unknown[] = [];
const hear = (e: unknown): void => { unheard.push(e); };
afterEach(() => { process.off('unhandledRejection', hear); unheard.length = 0; });
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

/** A room whose sound is cut off while it starts, as when a page closes or a call ends at that moment. */
function cutOff(): Room {
  const room = new Room();
  (room as unknown as Inner).acquireAudioContext = async () => { throw new DOMException('The operation was aborted.', 'AbortError'); };
  return room;
}

it('sound cut off while the microphone opens is not a crash', async () => {
  process.on('unhandledRejection', hear);
  const room = cutOff();
  guardRoom(room, vi.fn());
  (room as unknown as Inner).setupLocalParticipantEvents(); // what connecting does
  room.localParticipant.emit(ParticipantEvent.AudioStreamAcquired);
  await settle();
  expect(unheard).toEqual([]);
  await expect(room.startAudio()).resolves.toBeUndefined();
});

it('a camera that cannot be opened after the devices change is told, not thrown', async () => {
  const room = new Room();
  const inner = room as unknown as Inner;
  expect(typeof inner.selectDefaultDevices).toBe('function');
  inner.selectDefaultDevices = async () => { throw new DOMException('Failed to allocate videosource', 'NotReadableError'); };
  const refused = vi.fn();
  guardRoom(room, refused);
  await expect(inner.selectDefaultDevices()).resolves.toBeUndefined();
  expect(refused).toHaveBeenCalledOnce();
});
