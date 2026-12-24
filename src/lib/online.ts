// GIF search goes through the Hearth server, which holds the key and asks the search service. The pictures come from where they live.
import { api } from './api';

export interface GifItem {
  id: string;
  title: string;
  preview: { url: string; width: number; height: number };
  full: { url: string; width: number; height: number; mime: string };
}
export interface GifPage { items: GifItem[]; page: number; hasNext: boolean }
export interface GifStatus { enabled: boolean; provider: string; placeholder: string }

const MAX_BYTES = 24 * 1024 * 1024;
const get = async (url: string): Promise<Blob | null> => {
  try {
    const r = await fetch(url, url.startsWith('/') ? {} : { credentials: 'omit', referrerPolicy: 'no-referrer' });
    const b = r.ok ? await r.blob() : null;
    return b && b.size > 0 && b.size <= MAX_BYTES && b.type.startsWith('image/') ? b : null;
  } catch {
    return null;
  }
};
const local = (url: string): string => (url.startsWith(location.origin) ? url.slice(location.origin.length) : url);

/** The GIF as a file. Many sites refuse a browser's download; then the server's own smaller copy is sent. */
export async function download(item: GifItem): Promise<File> {
  const blob = (await get(item.full.url)) ?? (await get(local(item.preview.url)));
  if (!blob) throw new Error('Could not download that GIF.');
  const id = item.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'x';
  const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'gif';
  return new File([blob], `gif-${id}.${ext}`, { type: blob.type });
}

export const searchGifs = (q: string, page = 1): Promise<GifPage> => (q.trim() ? api.gifSearch(q.trim(), page) : api.gifTrending(page));
