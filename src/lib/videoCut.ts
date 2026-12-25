/** Cut a video to a stretch of it, without its sound if asked, as an MP4. The video code is only fetched when it is needed. */
export async function cutVideo(file: File, start: number, end: number, muted: boolean, onProgress: (part: number) => void): Promise<File> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  // Only pictures and sound that every browser and app can play in an MP4: an old codec carried over as it is stays black in some of them.
  const track = await input.getPrimaryVideoTrack();
  const has = await track?.getCodec();
  const video = has && ['avc', 'hevc', 'vp9', 'av1'].includes(has) ? undefined : { codec: (await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'])) ?? undefined };
  const job = await mb.Conversion.init({ input, output, trim: { start, end }, ...(video ? { video } : {}), ...(muted ? { audio: { discard: true } } : {}), showWarnings: false });
  // A sound or picture track this browser can't write would be left out silently.
  const lost = job.discardedTracks.some((d) => d.reason !== 'discarded_by_user');
  if (!job.isValid || lost) throw new Error("This browser can't cut that video.");
  job.onProgress = (p) => onProgress(p);
  await job.execute();
  const data = output.target.buffer;
  if (!data) throw new Error("This browser can't cut that video.");
  return new File([data], `${file.name.replace(/\.[^./\\]+$/, '') || 'video'}.mp4`, { type: 'video/mp4' });
}

export const secondsText = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t * 10) % 10)}`;
