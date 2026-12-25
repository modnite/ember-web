import { Track, type LocalParticipant, type LocalTrack } from 'livekit-client';
import { expect, it, vi } from 'vitest';
import { shareInstead } from './call';

const track = (source: Track.Source) => ({ source, mediaStreamTrack: { of: source }, replaceTrack: vi.fn(), stop: vi.fn() });
function setup(shared: Track.Source[]) {
  const old = new Map(shared.map((s) => [s, track(s)]));
  const me = { getTrackPublication: (s: Track.Source) => (old.has(s) ? { track: old.get(s) } : undefined), publishTrack: vi.fn(), unpublishTrack: vi.fn() };
  return { old, me, run: (picked: ReturnType<typeof track>[]) => shareInstead(me as unknown as LocalParticipant, picked as unknown as LocalTrack[], {}) };
}
const { ScreenShare: Picture, ScreenShareAudio: Sound } = Track.Source;

it('swaps the picture in the same video, without a new one', async () => {
  const { old, me, run } = setup([Picture]);
  const now = track(Picture);
  await run([now]);
  expect(old.get(Picture)!.replaceTrack).toHaveBeenCalledWith(now.mediaStreamTrack, false);
  expect(me.publishTrack).not.toHaveBeenCalled();
  expect(me.unpublishTrack).not.toHaveBeenCalled();
});

it('takes the sound away when the new share has none, and adds it when it has', async () => {
  const quiet = setup([Picture, Sound]);
  await quiet.run([track(Picture)]);
  expect(quiet.me.unpublishTrack).toHaveBeenCalledWith(quiet.old.get(Sound));
  const loud = setup([Picture]);
  const sound = track(Sound);
  await loud.run([track(Picture), sound]);
  expect(loud.me.publishTrack).toHaveBeenCalledWith(sound, {});
});

it('shares anew when the old share ended while picking', async () => {
  const { me, run } = setup([]);
  const now = track(Picture);
  await run([now]);
  expect(me.publishTrack).toHaveBeenCalledWith(now, {});
});
