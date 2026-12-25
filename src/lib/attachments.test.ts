import { expect, it } from 'vitest';
import cases from '../test/data/attachment-cases.json';
import { kind } from '../ui/media';
import { documentKind } from '../ui/MediaViewer';
import { isSticker } from './format';
import type { Attachment } from './types';

it('sorts files the way the desktop and Android apps do', () => {
  for (const c of cases) {
    const a = { id: 'x', filename: c.name, mime: c.mime, size: c.size } as Attachment;
    const k = kind(a);
    const got = isSticker(a) && k === 'image' ? 'sticker' : k === 'image' ? 'photo' : k === 'file' ? documentKind(a) ?? 'file' : k;
    expect(got, `${c.name} (${c.mime})`).toBe(c.kind);
  }
});
