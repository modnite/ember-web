import { describe, expect, it } from 'vitest';
import cases from '../test/data/formatting-cases.json';
import { fromHtml, parseMessage, strip } from './formatting';

const HEAD = { text: 'p', heading: 'h', item: 'li', quote: 'q', code: 'pre', rule: 'hr' };
const dump = (text: string): string => parseMessage(text).map((b) => {
  const head = HEAD[b.kind] + (b.kind === 'heading' ? b.level : b.kind === 'item' ? `${b.level}${b.marker}` : '');
  return `${b.gap ? '+' : ''}${head}|${b.spans.map((s) => {
    const f = (s.bold ? 'b' : '') + (s.italic ? 'i' : '') + (s.strike ? 's' : '') + (s.code ? 'c' : '');
    return f || s.link ? `{${f}:${s.text}${s.link ? `->${s.link}` : ''}}` : s.text;
  }).join('')}`;
}).join('\n');

describe('message formatting, the cases every Hearth app shares', () => {
  it.each(cases.parse)('%j', (raw, want) => expect(dump(raw!)).toBe(want));
  it.each(cases.strip)('strip %j', (raw, want) => expect(strip(raw!)).toBe(want));
  it.each(cases.html)('pasted %j', (raw, want) => expect(fromHtml(raw!) ?? '(plain)').toBe(want));
});
