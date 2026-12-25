import type { Room } from 'livekit-client';

/**
 * LiveKit starts some work by itself and nobody hears when that work fails: sound that is started again when the microphone opens or the page comes
 * back to the screen, and moving to another camera or microphone when the devices change. A failure there showed up as a crash. Here it is caught.
 * [refused] is told when a device could not be used.
 */
export function guardRoom(room: Room, refused: (e: Error) => void): void {
  const inner = room as unknown as { startAudio: () => Promise<void>; selectDefaultDevices?: () => Promise<void> };
  const start = inner.startAudio;
  // The room still says so itself (AudioPlaybackStatusChanged), and the next tap or return to the page tries again.
  // Set before connecting: that is when the room hands it to its own participant.
  inner.startAudio = () => start.call(room).catch(() => undefined);
  const pick = inner.selectDefaultDevices?.bind(room);
  if (pick) inner.selectDefaultDevices = () => pick().catch((e: Error) => refused(e));
}
