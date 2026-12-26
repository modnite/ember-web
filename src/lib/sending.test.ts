import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { busyLine, kindOf, Outgoing, REPEAT_MS } from './sending';

describe('what is being sent', () => {
  it('names the kind of file', () => {
    expect(kindOf('voice-123.m4a', 'audio/mp4', 10)).toBe('voice');
    expect(kindOf('song.flac', 'audio/flac', 10)).toBe('sound');
    expect(kindOf('a.png', 'image/png', 10)).toBe('photo');
    expect(kindOf('a.gif', 'image/gif', 10)).toBe('gif');
    expect(kindOf('a.mov', '', 10)).toBe('video');
    expect(kindOf('a.zip', 'application/zip', 10)).toBe('file');
  });

  it('writes the line', () => {
    expect(busyLine([], [])).toBe('');
    expect(busyLine([{ name: 'Mira', what: 'photo' }], [])).toBe('Mira is sending a photo…');
    expect(busyLine([{ name: 'Mira', what: 'hologram' }], ['Jonas'])).toBe('Mira is sending a file… Jonas is typing…');
    expect(busyLine([{ name: 'Mira', what: 'photo' }, { name: 'Jonas', what: 'recording' }], [])).toBe('Mira, Jonas are sending files…');
  });
});

describe('telling the others', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('repeats while it lasts and ends once', () => {
    const said: string[] = [];
    const out = new Outgoing((r, w) => said.push(`${r}:${w}`));
    const video = out.start('a', 'video');
    const photo = out.start('a', 'photo');
    vi.advanceTimersByTime(REPEAT_MS);
    photo();
    photo();
    video();
    vi.advanceTimersByTime(REPEAT_MS * 3);
    expect(said).toEqual(['a:video', 'a:photo', 'a:photo', 'a:video', 'a:null']);
  });
});
