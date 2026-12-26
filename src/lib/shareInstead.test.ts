import { Track, type LocalParticipant, type LocalTrack } from 'livekit-client';
import { expect, it, vi } from 'vitest';
import { sendInQuality, shareInstead } from './call';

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

it('sends the shared screen in the newly picked quality', async () => {
  const setParameters = vi.fn();
  const applyConstraints = vi.fn();
  const picture = { contentHint: '', getConstraints: () => ({ width: 1920 }), applyConstraints };
  const shared = { mediaStreamTrack: picture, sender: { getParameters: () => ({ encodings: [{ maxBitrate: 9_000_000, maxFramerate: 60 }] }), setParameters } };
  await sendInQuality({ getTrackPublication: () => ({ track: shared }) } as unknown as LocalParticipant, 'sharp');
  expect(setParameters).toHaveBeenCalledWith({ encodings: [{ maxBitrate: 3_500_000, maxFramerate: 15 }] });
  expect(applyConstraints).toHaveBeenCalledWith({ width: 1920, frameRate: 15 });
  expect(picture.contentHint).toBe('text');
});

it('leaves the small size for slow lines alone', async () => {
  const setParameters = vi.fn();
  const small = { rid: 'q', scaleResolutionDownBy: 2, maxBitrate: 450_000, maxFramerate: 15 };
  const shared = {
    mediaStreamTrack: { contentHint: '', getConstraints: () => ({}), applyConstraints: vi.fn() },
    sender: { getParameters: () => ({ encodings: [{ ...small }, { rid: 'h', maxBitrate: 4_500_000, maxFramerate: 30 }] }), setParameters },
  };
  await sendInQuality({ getTrackPublication: () => ({ track: shared }) } as unknown as LocalParticipant, 'gaming');
  expect(setParameters).toHaveBeenCalledWith({ encodings: [small, { rid: 'h', maxBitrate: 9_000_000, maxFramerate: 60 }] });
});
