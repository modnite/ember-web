// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadInPieces } from './pieces';

const CHUNK = 64 * 1024;
const film = new Uint8Array(200_000).map((_, i) => (i * 31) % 251);

/** Enough of the server to send a file to. `trouble` may answer instead of it: a status, or 0 for an answer that got lost after the bytes arrived. */
function server(trouble: (what: string, n: number) => number | undefined) {
  const kept: number[] = [];
  const asked: string[] = [];
  const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const what = `${init.method ?? 'GET'} ${url}`;
    asked.push(what);
    const no = trouble(what, asked.length);
    if (no) return answer(no, { error: 'no' });
    if (what.startsWith('PUT') && what.endsWith(`offset=${kept.length}`)) {
      kept.push(...new Uint8Array(await (init.body as Blob).arrayBuffer()));
      if (no === 0) throw new TypeError('gone');
      return answer(200, { received: kept.length });
    }
    if (no === 0) throw new TypeError('gone');
    if (what.startsWith('PUT')) return answer(409, { error: 'wrong place', received: kept.length });
    if (what === 'POST /api/rooms/r/uploads') return answer(200, { id: 'u', chunk: CHUNK });
    if (what.endsWith('/finish')) return answer(200, { message: { id: 'm1' } });
    return answer(200, { received: kept.length });
  });
  return { kept, asked };
}
const send = (progress?: (a: number, b: number) => void) => uploadInPieces('r', { blob: new Blob([film]), filename: 'film.mkv', body: '' }, progress, 1);

afterEach(() => vi.unstubAllGlobals());

describe('sending a file in pieces', () => {
  it('arrives whole and says how far it is', async () => {
    const s = server(() => undefined);
    const seen: number[] = [];
    expect((await send((done) => seen.push(done)))!.message.id).toBe('m1');
    expect(s.kept).toEqual([...film]);
    expect(seen).toEqual([0, CHUNK, 2 * CHUNK, 3 * CHUNK, film.length]);
  });

  it('goes on after a lost answer and a server that was away', async () => {
    const s = server((_, n) => ({ 3: 0, 5: 503, 6: 502 })[n]);
    expect((await send())!.message.id).toBe('m1');
    expect(s.kept).toEqual([...film]);
  });

  it('tells an old server from a refusal, and gives up in the end', async () => {
    server((w) => (w.endsWith('/uploads') ? 404 : undefined));
    expect(await send()).toBeNull();
    const refused = server((w) => (w.startsWith('PUT') ? 403 : undefined));
    await expect(send()).rejects.toMatchObject({ status: 403 });
    expect(refused.asked.at(-1)).toBe('DELETE /api/uploads/u');
    server((w) => (w.startsWith('PUT') ? 503 : undefined));
    await expect(send()).rejects.toMatchObject({ status: 503 });
  });
});
