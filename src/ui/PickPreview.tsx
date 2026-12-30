import { useEffect, useRef, useState } from 'react';
import type { Sticker } from '../lib/stickers';
import { useStore } from '../lib/store';

/** A sticker or GIF picked in the drawer: the picture to show at once, and the file that is sent (a server sticker goes by its id instead). */
export interface Pick {
  src?: string;
  file?: File | Promise<File>;
  sticker?: Sticker;
}

/** The picked sticker or GIF, large, with Back and Send, over the drawer's grid. */
export function PickPreview({ pick, onBack, onSend, onSticker }: { pick: Pick; onBack: () => void; onSend: (file: File) => void; onSticker: (s: Sticker) => void }) {
  const showToast = useStore((s) => s.showToast);
  const [full, setFull] = useState('');
  const [sending, setSending] = useState(false);
  const send = useRef<HTMLButtonElement>(null);
  const here = useRef(true);
  useEffect(() => { here.current = true; send.current?.focus({ preventScroll: true }); return () => { here.current = false; }; }, []);
  useEffect(() => {
    let url = '';
    let gone = false;
    // A search result keeps showing its small picture until the one to send is in, or when it can't be had.
    void Promise.resolve(pick.file).then((f) => { if (f && !gone) { url = URL.createObjectURL(f); setFull(url); } }, () => undefined);
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [pick]);

  function go(): void {
    if (sending) return;
    if (pick.sticker) { onSticker(pick.sticker); return; }
    setSending(true);
    // Back while it is still being fetched calls it off.
    Promise.resolve(pick.file).then((f) => { if (f && here.current) onSend(f); }, (e: Error) => { if (here.current) { showToast(e.message); setSending(false); } });
  }

  const src = full || pick.src;
  return (
    <div className="mp-look" role="group" aria-label="Preview" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onBack(); } }}>
      <div className="mp-look-picture">{src ? <img src={src} alt="" referrerPolicy="no-referrer" draggable={false} /> : null}</div>
      <div className="mp-look-row">
        <button type="button" className="btn text" onClick={onBack}>Back</button>
        <button ref={send} type="button" className="btn" disabled={sending} onClick={go}>Send</button>
      </div>
    </div>
  );
}
