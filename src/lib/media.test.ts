import { describe, expect, it } from 'vitest';
import { emojiUrls, isJumbo, splitEmoji } from './emoji';
import { at, snippet } from './search';

describe('emoji', () => {
  it('splits text around emoji, keeping joined and flag sequences whole', () => {
    expect(splitEmoji('hi 😀 there')).toEqual([{ emoji: false, value: 'hi ' }, { emoji: true, value: '😀' }, { emoji: false, value: ' there' }]);
    expect(splitEmoji('👨‍👩‍👧')).toEqual([{ emoji: true, value: '👨‍👩‍👧' }]);
    expect(splitEmoji('🇸🇪')).toEqual([{ emoji: true, value: '🇸🇪' }]);
    expect(splitEmoji('1️⃣')[0]!.emoji).toBe(true);
    expect(splitEmoji('😀😀').map((p) => p.value)).toEqual(['😀', '😀']);
  });
  it('does not treat plain digits as emoji', () => {
    expect(splitEmoji('call 112').every((p) => !p.emoji)).toBe(true);
  });
  it('finds the picture names the set uses', () => {
    expect(emojiUrls('😀')[0]).toBe('/emoji/google/64/1f600.png');
    expect(emojiUrls('❤️')).toContain('/emoji/google/64/2764-fe0f.png');
    expect(emojiUrls('❤')).toContain('/emoji/google/64/2764-fe0f.png');
  });
  it('draws one to three emoji large and nothing else', () => {
    expect(isJumbo('😀')).toBe(true);
    expect(isJumbo(' 😀 🎉 ')).toBe(true);
    expect(isJumbo('😀😀😀😀')).toBe(false);
    expect(isJumbo('ok 😀')).toBe(false);
    expect(isJumbo('')).toBe(false);
  });
});

describe('message search helpers', () => {
  it('finds text in any case', () => {
    expect(at('Nine works. There is a Bakery', 'bakery')).toBe(23);
    expect(at('abc', 'x')).toBe(-1);
  });
  it('cuts a short piece around the match', () => {
    const s = snippet('a'.repeat(120) + ' bakery ' + 'b'.repeat(120), 'bakery');
    expect(s.match).toBe('bakery');
    expect(s.before.startsWith('…')).toBe(true);
    expect(s.after.endsWith('…')).toBe(true);
    expect(s.before.length + s.match.length + s.after.length).toBeLessThan(100);
  });
  it('shows the start of the text when nothing matches', () => {
    expect(snippet('hello there', 'zzz')).toEqual({ before: 'hello there', match: '', after: '' });
  });
});
