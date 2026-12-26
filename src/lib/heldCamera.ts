/**
 * Someone's camera can be sent anew in the middle of a call: their app picks another way to send it when their line changes. The old picture
 * stops then, and the new one takes a second or two. This keeps the old one for that long, so their camera doesn't seem to go off and on.
 *
 * The same rule and times are in the Android app (HeldCamera.kt) and the desktop app (hearth-call, lib.rs): change all three together.
 */

/** A camera that is gone for longer than this was turned off. */
export const GONE_MS = 2_000;
/** A new camera was announced: its picture gets longer to arrive. */
export const COMING_MS = 5_000;

export type CameraNow<T> =
  | { is: 'on'; track: T }
  /** Announced, but nothing has arrived yet. */
  | { is: 'coming' }
  /** Still there, switched off by the person. */
  | { is: 'muted' }
  | { is: 'none' };

export class HeldCameras<T> {
  private seen = new Map<string, { track: T; gone: number | null }>();

  /** What to show for this person. [again] is in how many ms to ask again, when a held picture is shown. */
  look(id: string, now: number, camera: CameraNow<T>): { track?: T; again?: number } {
    if (camera.is === 'on') {
      this.seen.set(id, { track: camera.track, gone: null });
      return { track: camera.track };
    }
    const last = this.seen.get(id);
    if (!last) return {};
    last.gone ??= now;
    const left = (camera.is === 'coming' ? COMING_MS : GONE_MS) - (now - last.gone);
    if (camera.is === 'muted' || left <= 0) {
      this.seen.delete(id);
      return {};
    }
    return { track: last.track, again: left };
  }

  /** Forgets everyone who is no longer in the call. */
  keepOnly(ids: Set<string>): void {
    for (const id of [...this.seen.keys()]) if (!ids.has(id)) this.seen.delete(id);
  }
}
