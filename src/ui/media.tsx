import { documentKind } from './MediaViewer';
import { useEffect, useRef, useState } from 'react';
import { attachmentUrl } from '../lib/api';
import { decodeEnvelope, decryptBytes, openBytes, roomKeyFromGroup } from '../lib/crypto';
import { fileSize, isRecording, isSticker, realType } from '../lib/format';
import { useStore } from '../lib/store';
import type { Attachment } from '../lib/types';
import { Icon } from './kit';

/**
 * The address to show an attachment from. A plain file is just its URL (the session cookie goes with it). A sealed file is downloaded, opened
 * with the room key and shown from an object URL, which is released again when the picture leaves the screen.
 */
/** The picture or file of an attachment as a Blob, opened with the room key when it is sealed. */
export async function attachmentBlob(a: Attachment, roomId: string, key: Uint8Array | null): Promise<Blob> {
  const res = await fetch(attachmentUrl(a.id), { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Could not download that.');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!a.encrypted) return new Blob([bytes as BlobPart], { type: a.mime || 'application/octet-stream' });
  if (!key) throw new Error('Set up encryption in this browser first.');
  const env = decodeEnvelope(a.envelope ?? '');
  const plain = env.v === 2 ? openBytes(roomKeyFromGroup(useStore.getState().e2ee.keys[env.kid] ?? key, roomId, 'file'), env, bytes) : decryptBytes({ kid: env.kid } as never, roomId, env, bytes);
  return new Blob([plain as BlobPart], { type: env.mime || a.mime || 'application/octet-stream' });
}

export function useAttachment(a: Attachment, roomId: string): { url: string | null; locked: boolean; failed: boolean } {
  const key = useStore((s) => s.e2ee.key);
  const sealed = !!a.encrypted;
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: sealed ? null : attachmentUrl(a.id), failed: false });
  useEffect(() => {
    if (!sealed) {
      setState({ url: attachmentUrl(a.id), failed: false });
      return;
    }
    if (!key) return;
    let dead = false;
    let made: string | null = null;
    void (async () => {
      try {
        const res = await fetch(attachmentUrl(a.id), { credentials: 'same-origin' });
        if (!res.ok) throw new Error('download');
        const bytes = new Uint8Array(await res.arrayBuffer());
        const env = decodeEnvelope(a.envelope ?? '');
        const plain = env.v === 2 ? openBytes(roomKeyFromGroup(useStore.getState().e2ee.keys[env.kid] ?? key, roomId, 'file'), env, bytes) : decryptBytes({ kid: env.kid } as never, roomId, env, bytes);
        made = URL.createObjectURL(new Blob([plain as BlobPart], { type: env.mime || a.mime || 'application/octet-stream' }));
        if (!dead) setState({ url: made, failed: false });
      } catch {
        if (!dead) setState({ url: null, failed: true });
      }
    })();
    return () => {
      dead = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [a.id, a.envelope, a.mime, sealed, key, roomId]);
  return { url: state.url, locked: sealed && !key, failed: state.failed };
}

/** What an attachment is shown as: 'voice' was recorded in Hearth, 'audio' is a sound file someone sent. */
export const kind = (a: Attachment): 'image' | 'video' | 'voice' | 'audio' | 'file' => {
  // A sealed file keeps its real type in the envelope.
  let said = a.mime || '';
  if (a.encrypted && a.envelope) {
    try {
      said = decodeEnvelope(a.envelope).mime || said;
    } catch {
      /* unreadable envelope: shown as a file */
    }
  }
  const type = realType(a.filename, said, a.size);
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return isRecording(a.filename) ? 'voice' : 'audio';
  return 'file';
};

export function AttachmentView({ a, roomId, onOpen }: { a: Attachment; roomId: string; onOpen: (a: Attachment, url: string) => void }) {
  const { url, locked, failed } = useAttachment(a, roomId);
  const k = kind(a);
  const sticker = isSticker(a);
  // An iPhone's HEIC, for one, only Safari draws: anywhere else it is a file.
  const [undrawn, setUndrawn] = useState(false);
  if (locked) return <div className="file-chip"><Icon name="lock" /><span><b>Sealed {k === 'voice' ? 'voice message' : k === 'audio' ? 'sound file' : k}</b><small>{a.filename}</small></span></div>;
  if (failed) return <div className="file-chip"><Icon name="file" /><span><b>Could not open</b><small>{a.filename}</small></span></div>;
  if (k === 'image' && !undrawn) {
    const ratio = a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : undefined;
    return (
      <button type="button" className={`media${sticker ? ' sticker' : ''}`} style={{ ...ratio, width: sticker ? 160 : Math.min(a.width || 320, 320) }} onClick={() => url && onOpen(a, url)} aria-label={`Open ${a.filename}`}>
        {url ? <img src={url} alt={a.filename} loading="lazy" decoding="async" draggable={false} onError={() => { if (/\.(hei[cf]|avif|bmp)$/i.test(a.filename)) setUndrawn(true); }} /> : null}
      </button>
    );
  }
  if (k === 'video') {
    return (
      <button type="button" className="media video" style={{ width: 300, aspectRatio: a.width && a.height ? `${a.width} / ${a.height}` : '16 / 9' }} onClick={() => url && onOpen(a, url)} aria-label={`Play ${a.filename}`}>
        {url ? <video src={url} muted playsInline preload="metadata" onLoadedMetadata={(e) => showFirstPicture(e.currentTarget)} /> : null}
        <span className="play"><Icon name="play" /></span>
      </button>
    );
  }
  if (k === 'voice') return url ? <AudioPlayer src={url} /> : null;
  if (k === 'audio') return url ? <AudioPlayer src={url} file={a} /> : null;

  if (documentKind(a) && url) return <button type="button" className="file-chip" onClick={() => onOpen(a, url)}><Icon name="file" /><span><b>{a.filename}</b><small>{fileSize(a.size)}</small></span></button>;
  return (
    <a className="file-chip" href={url ?? '#'} download={a.filename} style={{ textDecoration: 'none', color: 'inherit' }}>
      <Icon name="file" />
      <span><b>{a.filename || 'File'}</b><small>{fileSize(a.size)}</small></span>
    </a>
  );
}

const mmss = (s: number): string => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** Voice messages, and sound files with their name and Save ([file]): iOS needs the sound started from a tap and plays it inline, which is what a button and an audio element give. */
export function AudioPlayer({ src, file, about }: { src: string; file?: Attachment; about?: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [len, setLen] = useState(0);
  const [failed, setFailed] = useState(false);
  /** Moves to where the bar was pressed or dragged to. */
  const seek = (e: React.PointerEvent<HTMLDivElement>): void => {
    const a = ref.current;
    if (!a || !Number.isFinite(a.duration) || (e.type === 'pointermove' && !e.buttons)) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * a.duration;
    setT(a.currentTime);
  };
  const bar = <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={Math.round(len) || 0} aria-valuenow={Math.round(t)}><i style={{ width: len ? `${Math.min(100, (t / len) * 100)}%` : 0 }} /></div>;
  return (
    <div className={file ? 'audio named' : 'audio'}>
      <audio
        ref={ref}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => setLen(e.currentTarget.duration)}
        onDurationChange={(e) => setLen(e.currentTarget.duration)}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setT(0); }}
        onError={() => setFailed(true)}
      />
      <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { const a = ref.current; if (!a) return; if (a.paused) void a.play().catch(() => undefined); else a.pause(); }}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      {file ? (
        <>
          <div className="about">
            <b>{file.filename}</b>
            <div className="seek" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seek(e); }} onPointerMove={seek}>{bar}</div>
            <small>{failed ? 'Could not play' : playing || t > 0 ? `${mmss(t)} / ${mmss(len)}` : fileSize(file.size)}{about ? ` · ${about}` : ''}</small>
          </div>
          <a className="save" href={src} download={file.filename} aria-label={`Save ${file.filename}`} title="Save"><Icon name="download" /></a>
        </>
      ) : <>{bar}<small>{failed ? 'Could not play' : mmss(playing || t > 0 ? t : len)}</small></>}
    </div>
  );
}

/** Firefox paints nothing of a video until it has moved to a moment in it. */
export const showFirstPicture = (v: HTMLVideoElement): void => { if (v.paused && v.currentTime < 0.05) v.currentTime = Math.min(0.1, (v.duration || 0.2) / 2); };
