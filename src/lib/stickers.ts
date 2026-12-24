// Stickers belong to the account: packs, favourites, recents and your own ones are on the server and the same in every Hearth app.
import { create } from 'zustand';
import { api } from './api';
import { listFavs, removeFav, stickerFrom } from './favourites';
import { useStore } from './store';

export interface Sticker { id: string; packId: string | null; mine: boolean; emoji: string; keywords: string; animated: boolean; url: string; thumb: string }
export interface StickerPack { id: string; title: string; author: string; animated: boolean; count: number; cover: Sticker | null; installed?: boolean; stickers?: Sticker[] }
export interface MyStickers { rev: number; packs: StickerPack[]; favourites: Sticker[]; recents: Sticker[]; mine: Sticker[]; signalPacks: { id: string; key: string; title: string }[] }

export const useStickers = create<{ me: MyStickers | null }>(() => ({ me: null }));
let loading: Promise<void> | null = null;

/** Fetch my stickers again, unless they are the ones we have. */
export function loadStickers(rev?: number): Promise<void> {
  if (rev !== undefined && useStickers.getState().me?.rev === rev) return Promise.resolve();
  return (loading ??= api.myStickers().then((me) => { useStickers.setState({ me }); }).finally(() => { loading = null; }));
}
export const forgetStickers = (): void => useStickers.setState({ me: null });

/** Stickers this browser kept before packs moved to the server go to the account, once each. */
export async function moveOldStickers(): Promise<void> {
  for (const f of await listFavs('sticker')) {
    try { await api.addMySticker(f.blob, f.name); } catch { return; }
    await removeFav('sticker', f.id);
  }
}

export async function favouriteSticker(id: string, on: boolean): Promise<void> {
  await (on ? api.addStickerFav(id) : api.removeStickerFav(id));
  await loadStickers();
}

/** Keep a sticker someone sent: one from a pack by its id, any other as a picture of my own. */
export async function keepSticker(filename: string, blob: Blob): Promise<void> {
  const id = /^sticker-([\w-]+)\.webp$/.exec(filename)?.[1];
  if (id) { try { await favouriteSticker(id, true); return; } catch { /* not one of the server's */ } }
  await api.addMySticker(blob, filename);
  await loadStickers();
}

export async function makeSticker(picture: Blob): Promise<void> {
  const animated = picture.type === 'image/gif';
  const blob = animated ? picture : await stickerFrom(picture);
  await api.addMySticker(blob, animated ? 'sticker.gif' : 'sticker.webp');
  await loadStickers();
}

/** Send one of the server's stickers. A sealed chat gets it as a sealed file, since the server may not know what is in there. */
export async function sendSticker(roomId: string, s: Sticker): Promise<void> {
  const st = useStore.getState();
  const reply = st.replyTo[roomId]?.id;
  if (!st.rooms.find((r) => r.id === roomId)?.encrypted) {
    await api.sendSticker(roomId, s.id, reply);
    if (reply) st.setReply(roomId, null);
    return;
  }
  const blob = await (await fetch(s.url)).blob();
  await st.sendFiles(roomId, [new File([blob], `sticker-${s.id}.webp`, { type: 'image/webp' })]);
  void api.usedSticker(s.id).catch(() => undefined);
}
