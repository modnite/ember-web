/**
 * How my camera goes out. Normally in three sizes at once, so that everyone in the call gets the one their own line can take. On a slow upload
 * (mobile data) the three compete: the small ones are paid for first, the big one never fits, and the other person sees 360 or 180 lines while
 * part of the line stays unused. With only one other person in the call one picture that adapts to the line looks much better, so that is sent then.
 *
 * The same rule and numbers are in the Android app (Uplink.kt) and the desktop app (uplink.rs): change all three together.
 */
export type Sending = 'all' | 'one';

/** What the connection said about my upload. */
export interface UplinkLook {
  /** Seconds, from any start. */
  at: number;
  /** What the network could take, in bits a second; null when it is not known yet. */
  available: number | null;
  /** The network is what holds the picture back (not the computer or the camera). */
  heldBack: boolean;
  /** Only one other person is in the call. */
  two: boolean;
}

/** A new picture needs this long before the estimate of the line means anything. */
const SETTLE = 10;
const WEAK_FOR = 6;
const GOOD_FOR = 10;
const GOOD_FOR_MOST = 300;
/** Going back to three sizes and failing again within this time makes the next try wait twice as long. */
const SOON = 60;

export class Uplink {
  sending: Sending = 'all';
  private changed: number | null = null;
  private weak: number | null = null;
  private good: number | null = null;
  private patience = GOOD_FOR;
  private triedBefore = false;

  /** [need]: what all sizes together may use, in bits a second. */
  constructor(private readonly need: number) {}

  /** What to send from now on. */
  look({ at, available, heldBack, two }: UplinkLook): Sending {
    this.changed ??= at;
    if (!two) {
      if (this.sending === 'one') this.change('all', at);
      return this.sending;
    }
    if (available === null || at - this.changed < SETTLE) return this.sending;
    if (this.sending === 'all') {
      this.weak = heldBack && available < this.need * 0.75 ? this.weak ?? at : null;
      if (this.weak !== null && at - this.weak >= WEAK_FOR) {
        this.patience = this.triedBefore && at - this.changed < SOON ? Math.min(this.patience * 2, GOOD_FOR_MOST) : GOOD_FOR;
        this.change('one', at);
      }
    } else {
      this.good = available >= this.need * 1.1 ? this.good ?? at : null;
      if (this.good !== null && at - this.good >= this.patience) {
        this.triedBefore = true;
        this.change('all', at);
      }
    }
    return this.sending;
  }

  /** The line is a different one: what was learned about the old one no longer counts. */
  newLine(at: number): void {
    this.changed = at;
    this.weak = this.good = null;
    this.patience = GOOD_FOR;
    this.triedBefore = false;
  }

  private change(to: Sending, at: number): void {
    this.sending = to;
    this.changed = at;
    this.weak = this.good = null;
  }
}

/** One of the sizes being sent, with its pictures a second and the reason the browser gives for holding it back. */
export interface Size { biggest: boolean; rate: number; reason?: string }

/**
 * Whether the network is what holds the biggest picture back. The reason is often left out when there are several sizes; then it shows in the
 * biggest one being sent only now and then while the small ones run on.
 */
export function heldBack(sizes: Size[]): boolean {
  const top = sizes.find((s) => s.biggest);
  if (!top || top.reason === 'cpu') return false;
  return top.reason === 'bandwidth' || top.rate * 2 < Math.max(...sizes.map((s) => s.rate));
}
