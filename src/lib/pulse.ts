/**
 * Tells a dead line from a quiet one. After a phone moves from wifi to mobile data the network's own check-ups go on being answered over the
 * new line while the server still sends everything to the old one, so answers alone say nothing. But whoever sends sound or pictures gets
 * reports back all the time: sending with nothing coming back is a dead line. Only when nothing is sent do the answers count.
 *
 * The same rule is in the Android app (Pulse.kt) and the desktop app (line.rs): change all three together.
 */
export interface Traffic {
  /** Bytes that arrived, without the check-ups. */
  received: number;
  /** Check-ups that were answered. */
  answers: number;
  /** Bytes sent, without the check-ups. */
  sent: number;
}

/** Less than this is not worth a report. */
const WORTH_A_REPORT = 2_000;

export class Pulse {
  private last: Traffic | null = null;
  private sentThen = 0;
  private heardAt = 0;

  /** How long nothing has been heard, in the unit of [at]. */
  look(at: number, now: Traffic | null): number {
    if (!now || !this.last || now.received !== this.last.received || (now.answers !== this.last.answers && now.sent - this.sentThen < WORTH_A_REPORT)) {
      this.heardAt = at;
      this.sentThen = now?.sent ?? 0;
    }
    this.last = now;
    return at - this.heardAt;
  }

  /** A new connection: its counts start again. */
  reset(at: number): void {
    this.last = null;
    this.heardAt = at;
  }
}
