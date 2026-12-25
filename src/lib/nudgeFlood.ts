/**
 * Any number of nudges a second, without the page doing that much work: every nudge is counted, but what it costs (drawing the line, the shake, the
 * notice) happens at most once per `every` milliseconds. The first of a run acts at once, the rest are handed over together.
 */
export class Batch {
  private waiting = new Map<string, number>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly every: number, private readonly act: (key: string, count: number) => void) {}

  add(key: string, count = 1): void {
    if (this.timers.has(key)) {
      this.waiting.set(key, (this.waiting.get(key) ?? 0) + count);
      return;
    }
    this.act(key, count);
    this.wait(key);
  }

  private wait(key: string): void {
    this.timers.set(key, setTimeout(() => {
      const n = this.waiting.get(key) ?? 0;
      this.waiting.delete(key);
      if (n === 0) { this.timers.delete(key); return; }
      this.act(key, n);
      this.wait(key);
    }, this.every));
  }
}

/** True at most once per `ms`. */
export function every(ms: number): () => boolean {
  let last = -Infinity;
  return () => {
    const now = Date.now();
    if (now - last < ms) return false;
    last = now;
    return true;
  };
}
