// Big files, sent in pieces. What stands in front of the server limits one request (Cloudflare: 100 MB), not a file, and a connection
// that drops costs one piece instead of everything. The rules are the desktop's hearth-core/src/uploads.rs; the server's side is chunkedUploads.ts.

import { ApiError, req } from './api';
import type { Message } from './types';

/** Smaller files go in one request, as they always did. */
export const PIECES_FROM = 8 * 1024 * 1024;
/** The biggest file for an encrypted chat: the phones have to hold all of it in memory to open it. */
export const SEALED_MAX = 200 * 1024 * 1024;
/** How often in a row a step may fail before the file is given up: a little over a minute. */
const TRIES = 8;

export interface Parcel {
  blob: Blob;
  filename: string;
  body: string;
  encrypted?: boolean;
  envelope?: string;
}

/** Worth another try: the connection broke, the server is restarting, or it is somewhere else in the file than we thought. */
const passing = (e: unknown): boolean =>
  e instanceof ApiError && (e.status === 0 || (e.status >= 500 && e.status !== 507) || [408, 409, 429].includes(e.status));

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Sends a file in pieces. Null: this server is too old to take them. */
export async function uploadInPieces(roomId: string, p: Parcel, progress: (done: number, size: number) => void = () => {}, step = 1000): Promise<{ message: Message } | null> {
  const size = p.blob.size;
  let opened: { id: string; chunk: number };
  try {
    opened = await req(`/api/rooms/${roomId}/uploads`, {
      method: 'POST',
      body: JSON.stringify({ filename: p.filename, mime: p.blob.type || 'application/octet-stream', size, body: p.body, ...(p.encrypted ? { encrypted: true, envelope: p.envelope ?? '' } : {}) }),
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
  const path = `/api/uploads/${opened.id}`;
  const chunk = Math.min(Math.max(opened.chunk || 0, 64 * 1024), 32 * 1024 * 1024);
  let at = 0;
  let tries = 0;
  try {
    progress(0, size);
    for (;;) {
      try {
        if (at >= size) return await req<{ message: Message }>(`${path}/finish`, { method: 'POST', body: '{}' });
        const { received } = await req<{ received: number }>(`${path}?offset=${at}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/octet-stream' },
          body: p.blob.slice(at, at + chunk),
        });
        if (!(received > at && received <= size)) throw new Error('The upload failed.');
        at = received;
        tries = 0;
        progress(at, size);
      } catch (e) {
        if (!passing(e) || tries >= TRIES) throw e;
        await wait(Math.min(step * 2 ** Math.min(tries, 4), step * 15));
        tries++;
        // What did get there, when the server can say so.
        try {
          at = Math.min((await req<{ received: number }>(path)).received, size);
        } catch (gone) {
          if (gone instanceof ApiError && gone.status === 404) throw gone;
        }
      }
    }
  } catch (e) {
    void req(path, { method: 'DELETE' }).catch(() => {});
    throw e;
  }
}
