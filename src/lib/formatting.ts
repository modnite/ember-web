/**
 * Message formatting: *bold* or **bold**, _italic_, ~struck~, `code`, headings, lists, quotes and named links.
 * The rules are the same as in the Android and desktop apps; src/test/data/formatting-cases.json is the list all of them are tested against.
 */
export interface Span { text: string; bold?: boolean; italic?: boolean; strike?: boolean; code?: boolean; link?: string }
export interface Block {
  kind: 'text' | 'heading' | 'item' | 'quote' | 'code' | 'rule';
  spans: Span[];
  marker: string;
  /** 1 (largest) to 3 for a heading, 0 to 3 deep for a list line. */
  level: number;
  /** An empty line stood before it. */
  gap: boolean;
}

const WORD = /[\p{L}\p{Nd}]/u;
const word = (c: string | undefined): boolean => !!c && WORD.test(c);
const space = (c: string | undefined): boolean => !!c && /\s/.test(c);
const blank = (s: string): boolean => s.trim() === '';

/** The message in blocks. Text with no block formatting comes back as one block with its line breaks and empty lines untouched. */
export function parseMessage(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const block = (kind: Block['kind'], spans: Span[], gap = false, level = 0, marker = ''): Block => ({ kind, spans, marker, level, gap });
  if (!lines.some((_, i) => startsBlock(lines, i))) return [block('text', joinLines(lines))];
  const out: Block[] = [];
  let gap = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(line)) { gap = out.length > 0; i++; continue; }
    const g = gap;
    gap = false;
    const fenced = fence(lines, i);
    const head = heading(line);
    const it = item(line);
    if (fenced) {
      out.push(block('code', [{ text: fenced.body, code: true }], g));
      i = fenced.next;
    } else if (isRule(line)) {
      out.push(block('rule', [], g));
      i++;
    } else if (head) {
      out.push(block('heading', inline(head.text), g, head.level));
      i++;
    } else if (it) {
      const body = [it.text];
      i++;
      // An indented line under a list line still belongs to it.
      while (i < lines.length && lines[i]!.startsWith('  ') && !blank(lines[i]!) && !startsBlock(lines, i)) body.push(lines[i++]!.trim());
      out.push(block('item', joinLines(body), g, it.level, it.marker));
    } else if (quote(line) !== null) {
      const body: string[] = [];
      for (let q = quote(line); q !== null; q = i < lines.length ? quote(lines[i]!) : null) { body.push(q); i++; }
      out.push(block('quote', joinLines(body), g));
    } else {
      const from = i++;
      while (i < lines.length && !blank(lines[i]!) && !startsBlock(lines, i)) i++;
      const spans = joinLines(lines.slice(from, i));
      // "**Merged**" straight above a list is that list's heading.
      const next = lines.slice(i).find((l) => !blank(l));
      out.push(i - from === 1 && spans.every((s) => s.bold) && next !== undefined && item(next) ? block('heading', spans, g, 3) : block('text', spans, g));
    }
  }
  return out;
}

export const plainOf = (b: Block): string => b.spans.map((s) => s.text).join('');

/** The words without their symbols, for the chat list, notices and quoted lines. */
export const strip = (text: string): string => parseMessage(text).filter((b) => b.kind !== 'rule').map((b) => (b.kind === 'item' ? `${b.marker} ` : '') + plainOf(b)).join('\n');
export const oneLine = (text: string): string => strip(text).replace(/\n/g, ' ');

const startsBlock = (lines: string[], i: number): boolean => {
  const l = lines[i]!;
  return !!fence(lines, i) || isRule(l) || !!heading(l) || !!item(l) || quote(l) !== null;
};

/** ``` to ```, with an optional language after the first. Unclosed fences are just text. */
function fence(lines: string[], i: number): { body: string; next: number } | null {
  const t = lines[i]!.trim();
  if (!t.startsWith('```')) return null;
  const first = t.slice(3);
  if (first.includes('```')) return null;
  let end = i + 1;
  while (end < lines.length && !lines[end]!.trimEnd().endsWith('```')) end++;
  if (end >= lines.length) return null;
  const body = /^[a-zA-Z0-9+\-#._]{0,20}$/.test(first) ? [] : [first];
  body.push(...lines.slice(i + 1, end));
  const last = lines[end]!.trimEnd().replace(/`+$/, '');
  if (!blank(last)) body.push(last);
  return { body: body.join('\n'), next: end + 1 };
}

const isRule = (line: string): boolean => /^(-{3,}|\*{3,})$/.test(line.trim());

function heading(line: string): { level: number; text: string } | null {
  const m = /^(#{1,6}) (.*)$/.exec(line);
  const text = m?.[2]?.trim();
  return m && text ? { level: Math.min(m[1]!.length, 3), text } : null;
}

function item(line: string): { level: number; marker: string; text: string } | null {
  const body = line.trimStart();
  const indent = [...line.slice(0, line.length - body.length)].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
  const level = Math.min(Math.floor(indent / 2), 3);
  const m = /^(?:([-*+•])|(\d{1,3})[.)]) (.*)$/.exec(body);
  const text = m?.[3]?.trim();
  return m && text ? { level, marker: m[1] ? '•' : `${m[2]}.`, text } : null;
}

/** "> " needs its space, so >:( and >.< stay faces. */
const quote = (line: string): string | null => (line.startsWith('> ') ? line.slice(2).trim() || null : null);

function joinLines(lines: string[]): Span[] {
  const out: Span[] = [];
  lines.forEach((l, i) => {
    if (i > 0) push(out, { text: '\n' });
    for (const s of inline(l)) push(out, s);
  });
  return out;
}

const alike = (a: Span, b: Span): boolean => !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.strike === !!b.strike && !!a.code === !!b.code && a.link === b.link;

function push(out: Span[], s: Span): void {
  if (!s.text) return;
  const l = out[out.length - 1];
  if (l && alike(l, s)) out[out.length - 1] = { ...l, text: l.text + s.text };
  else out.push(s);
}

/** The styles inside one line. */
function inline(line: string): Span[] {
  const out: Span[] = [];
  walk(line, 0, line.length, { text: '' }, out);
  return out;
}

function run(c: string, i: number, end: number): number {
  let j = i;
  while (j < end && c[j] === c[i]) j++;
  return j - i;
}

/** The end of a web address that starts at i. */
function address(c: string, i: number, end: number): number | null {
  if (i > 0 && word(c[i - 1])) return null;
  const head = /^(?:https?:\/\/|www\.)/i.exec(c.slice(i, Math.min(end, i + 8)))?.[0];
  if (!head) return null;
  let e = i;
  while (e < end && !space(c[e]) && !(c[e] === ']' && e + 1 < end && c[e + 1] === '(')) e++;
  while (e > i) {
    const l = c[e - 1]!;
    const open = c.indexOf('(', i);
    const paired = l === ')' && open >= i && open < e;
    const wrapped = l === '_' && i > 0 && c[i - 1] === '_';
    if (paired || !('.,;:!?)]}>\'"*~`'.includes(l) || wrapped)) break;
    e--;
  }
  return e > i + head.length ? e : null;
}

const target = (shown: string): string => (/^www\./i.test(shown) ? `https://${shown}` : shown);

/** The end of a `code` stretch whose ticks start at i. */
function ticks(c: string, i: number, end: number): { n: number; close: number } | null {
  const n = run(c, i, end);
  let j = i + n;
  while (j < end) {
    if (c[j] !== '`') { j++; continue; }
    const m = run(c, j, end);
    if (m === n) return { n, close: j };
    j += m;
  }
  return null;
}

/** Where the bracket that opens at i closes. */
function pair(c: string, i: number, end: number, open: string, close: string): number | null {
  let depth = 0;
  for (let j = i; j < end; j++) {
    if (c[j] === open) depth++;
    else if (c[j] === close) depth--;
    if (depth === 0) return j;
  }
  return null;
}

/** [words](address) at i: where the words end and where the address ends. */
function named(c: string, i: number, end: number): { close: number; stop: number } | null {
  const close = pair(c, i, end, '[', ']');
  if (close === null || close === i + 1 || close + 1 >= end || c[close + 1] !== '(') return null;
  const stop = pair(c, close + 1, end, '(', ')');
  if (stop === null) return null;
  const to = c.slice(close + 2, stop).toLowerCase();
  if (!/^(https?:\/\/|www\.|mailto:)\S+$/.test(to)) return null;
  // Words that are themselves an address must be the same one, so a link can't pretend to go elsewhere.
  const w = c.slice(i + 1, close).trim().toLowerCase();
  const same = (a: string): string => target(a).replace(/\/+$/, '');
  if ((w.includes('://') || w.startsWith('www.')) && same(w) !== same(to)) return null;
  return { close, stop };
}

/** Doubled stars may sit inside a word; everything else must stand at its edges, so 2*3*4 and snake_case stay as typed. */
const loose = (mark: string, n: number): boolean => mark === '*' && n >= 2;

/** Where the style that opens at i (n of the same symbol) closes. */
function closing(c: string, i: number, n: number, end: number): { words: number; next: number } | null {
  const mark = c[i]!;
  let j = i + n;
  while (j < end) {
    if (c[j] === '\\') { j += 2; continue; }
    if (c[j] === '`') { const t = ticks(c, j, end); j = t ? t.close + t.n : j + run(c, j, end); continue; }
    if (c[j] === '[') { const l = named(c, j, end); if (l) { j = l.stop + 1; continue; } }
    const a = address(c, j, end);
    if (a !== null) { j = a; continue; }
    if (c[j] !== mark) { j++; continue; }
    const m = run(c, j, end);
    const ends = !space(c[j - 1]) && (loose(mark, n) || j + m >= end || !word(c[j + m]));
    // "__a _b___": the last two close the bold, the one before closes the italic.
    if (ends && (m === n || (m === 3 && n < 3))) {
      const words = j + m - n;
      for (let k = i + n; k < words; k++) if (word(c[k]) || c.charCodeAt(k) > 127) return { words, next: j + m };
      return null;
    }
    j += m;
  }
  return null;
}

function walk(c: string, from: number, end: number, style: Span, out: Span[]): void {
  const say = (text: string): void => push(out, { ...style, text });
  let i = from;
  while (i < end) {
    const x = c[i]!;
    if (x === '\\' && i + 1 < end && '\\*_~`[]#>-'.includes(c[i + 1]!)) {
      // The shrug keeps its arm: ¯\_(ツ)_/¯
      say(i > 0 && c[i - 1] === '¯' ? c.slice(i, i + 2) : c[i + 1]!);
      i += 2;
      continue;
    }
    if (x === '`') {
      const t = ticks(c, i, end);
      if (!t) { const n = run(c, i, end); say(c.slice(i, i + n)); i += n; continue; }
      let words = c.slice(i + t.n, t.close);
      if (words.startsWith(' ') && words.endsWith(' ') && !blank(words)) words = words.slice(1, -1);
      push(out, { ...style, text: words, code: true });
      i = t.close + t.n;
      continue;
    }
    if (style.link === undefined) {
      const l = x === '[' ? named(c, i, end) : null;
      if (l) {
        walk(c, i + 1, l.close, { ...style, link: target(c.slice(l.close + 2, l.stop)) }, out);
        i = l.stop + 1;
        continue;
      }
      const e = address(c, i, end);
      if (e !== null) {
        const shown = c.slice(i, e);
        push(out, { ...style, text: shown, link: target(shown) });
        i = e;
        continue;
      }
    }
    if ('*_~'.includes(x)) {
      const n = run(c, i, end);
      const opens = n <= (x === '~' ? 2 : 3) && i + n < end && !space(c[i + n]) && (loose(x, n) || i === 0 || !word(c[i - 1]));
      const to = opens ? closing(c, i, n, end) : null;
      if (!to) { say(c.slice(i, i + n)); i += n; continue; }
      const s: Span = x === '~' ? { ...style, strike: true } : x === '*' ? { ...style, bold: true } : { ...style, bold: style.bold || n >= 2, italic: style.italic || n !== 2 };
      walk(c, i + n, to.words, s, out);
      i = to.next;
      continue;
    }
    say(x);
    i++;
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bull: '•', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
};
const entities = (t: string): string => t.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (all, n: string) => {
  if (n[0] !== '#') return ENTITIES[n] ?? all;
  const code = /^#x/i.test(n) ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10);
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
const attribute = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)'|(\\S+))`, 'i').exec(tag);
  return m ? entities(m[1] || m[2] || m[3] || '') : null;
};

/** Copied web text as message text, or null when it carries no formatting worth keeping (the plain copy is used then). */
export function fromHtml(source: string): string | null {
  const a = source.indexOf('<!--StartFragment-->');
  const b = source.indexOf('<!--EndFragment-->');
  const html = a >= 0 && b > a ? source.slice(a + 20, b) : source;
  let out = '';
  const lists: (number | null)[] = []; // null for bullets, else the next number
  const marks: [string, string][] = []; // the open tag and what closes it
  let kept = false;
  let pre = false;
  let skip: string | null = null;
  let quoted = false;
  const line = (breaks: number): void => {
    out = out.replace(/ +$/, '');
    if (out) out += '\n'.repeat(Math.max(0, breaks - /\n*$/.exec(out)![0].length));
  };
  const fresh = (): boolean => out === '' || out.endsWith('\n');
  let i = 0;
  while (i < html.length) {
    if (html.startsWith('<!--', i)) { const e = html.indexOf('-->', i); i = e < 0 ? html.length : e + 3; continue; }
    if (html[i] !== '<' || !/[a-zA-Z/!]/.test(html[i + 1] ?? '')) {
      const e = html.indexOf('<', i + 1);
      const t = entities(html.slice(i, e < 0 ? html.length : e));
      i = e < 0 ? html.length : e;
      if (skip) continue;
      if (pre) { out += t; continue; }
      for (const x of t) {
        const ch = space(x) ? ' ' : x;
        if (ch === ' ' && (fresh() || out.endsWith(' '))) continue;
        if (quoted && fresh()) out += '> ';
        out += ch;
      }
      continue;
    }
    const e = html.indexOf('>', i);
    if (e < 0) break;
    const tag = html.slice(i + 1, e);
    i = e + 1;
    const shut = tag.startsWith('/');
    const name = /^\/*([a-zA-Z0-9]*)/.exec(tag)![1]!.toLowerCase();
    if (skip) { if (shut && skip === name) skip = null; continue; }
    if (['style', 'script', 'head', 'title'].includes(name)) { if (!shut) skip = name; continue; }
    if (['b', 'strong', 'i', 'em', 's', 'del', 'strike', 'code', 'a'].includes(name)) {
      if (!shut) {
        let open = '';
        let close = '';
        if (!pre) {
          if (name === 'b' || name === 'strong') {
            // Google Docs wraps everything in <b style="font-weight:normal">.
            if (!/font-weight: ?normal/i.test(tag)) open = close = '**';
          } else if (name === 'i' || name === 'em') open = close = '_';
          else if (name === 'code') open = close = '`';
          else if (name === 'a') {
            const h = attribute(tag, 'href');
            if (h && /^(https?:\/\/|mailto:)/i.test(h)) { open = '['; close = `](${h.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')})`; }
          } else open = close = '~~';
        }
        if (quoted && open && fresh()) out += '> ';
        out += open;
        marks.push([name, close]);
      } else {
        const at = marks.map((m) => m[0]).lastIndexOf(name);
        if (at < 0) continue;
        const close = marks.splice(at, 1)[0]![1];
        if (!close) continue;
        const open = close.startsWith(']') ? '[' : close;
        const spaced = out.endsWith(' ');
        out = out.replace(/ +$/, '');
        if (out.endsWith(open)) out = out.slice(0, -open.length); // nothing in between
        else {
          // An address shown as itself needs no name.
          const from = open === '[' ? out.lastIndexOf('[') : -1;
          const bare = (s: string): string => s.replace(/\/+$/, '');
          if (from >= 0 && bare(out.slice(from + 1)) === bare(close.slice(2, -1))) out = out.slice(0, from) + out.slice(from + 1);
          else out += close;
          kept = true;
        }
        if (spaced) out += ' ';
      }
    } else if (/^h[1-6]$/.test(name)) {
      line(2);
      if (!shut) { kept = true; out += `${'#'.repeat(Math.min(3, Number(name[1])))} `; }
    } else if (name === 'ul' || name === 'ol') {
      if (shut) { lists.pop(); line(lists.length ? 1 : 2); } else { line(1); lists.push(name === 'ol' ? parseInt(attribute(tag, 'start') ?? '1', 10) || 1 : null); }
    } else if (name === 'li') {
      line(1);
      if (!shut) {
        kept = true;
        out += '  '.repeat(Math.max(0, lists.length - 1));
        const n = lists[lists.length - 1];
        if (typeof n === 'number') { out += `${n}. `; lists[lists.length - 1] = n + 1; } else out += '- ';
      }
    } else if (name === 'pre') { line(1); out += '```\n'; pre = !shut; kept = true; } else if (name === 'blockquote') { line(2); quoted = !shut; kept = true; } else if (name === 'br') out = `${out.replace(/ +$/, '')}\n`;
    else if (name === 'hr') { line(2); out += '---\n\n'; }
    // A paragraph inside a list line stays on that line.
    else if (['p', 'div', 'section', 'article', 'tr', 'table'].includes(name)) { if (!lists.length) line(name === 'p' ? 2 : 1); } else if ((name === 'td' || name === 'th') && shut) out += ' ';
  }
  return kept ? out.trim() || null : null;
}
