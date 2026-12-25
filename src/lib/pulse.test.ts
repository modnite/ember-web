import { describe, expect, it } from 'vitest';
import { Pulse } from './pulse';

describe('a dead line and a quiet one', () => {
  it('is not lost while nobody speaks', () => {
    const p = new Pulse();
    for (let at = 0; at < 60; at++) expect(p.look(at, { received: 500, answers: Math.floor(at / 3), sent: 900 })).toBeLessThan(4);
  });

  it('is lost when nothing comes at all', () => {
    const p = new Pulse();
    p.look(0, { received: 500, answers: 4, sent: 900 });
    expect(p.look(5, { received: 500, answers: 4, sent: 900 })).toBe(5);
  });

  it('is lost when I send and only check-ups are answered (wifi to mobile data)', () => {
    const p = new Pulse();
    let silent = 0;
    for (let at = 0; at <= 6; at++) silent = p.look(at, { received: 2955893, answers: 13 + at, sent: 9000 * at });
    expect(silent).toBeGreaterThanOrEqual(5);
  });

  it('is well again with the first thing that arrives', () => {
    const p = new Pulse();
    p.look(0, { received: 500, answers: 4, sent: 0 });
    p.look(9, { received: 500, answers: 4, sent: 90_000 });
    expect(p.look(10, { received: 620, answers: 4, sent: 99_000 })).toBe(0);
  });
});
