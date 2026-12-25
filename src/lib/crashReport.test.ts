import { afterEach, expect, it, vi } from 'vitest';
import { notACrash } from './crashReport';
import { openLinksOutside } from './desktop';

afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; });

it('something stopped on purpose is not reported as a crash', () => {
  expect(notACrash(new DOMException('The operation was aborted.', 'AbortError'))).toBe(true);
  expect(notACrash('Command plugin:webview|internal_toggle_devtools not allowed by ACL')).toBe(true);
  expect(notACrash(new DOMException('Failed to allocate videosource', 'NotReadableError'))).toBe(false);
  expect(notACrash(new TypeError('x is undefined'))).toBe(false);
  expect(notACrash(undefined)).toBe(false);
});

it('web links in the old desktop app open in the browser instead of being refused', () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = { invoke: vi.fn(async () => undefined) };
  const open = vi.fn();
  vi.stubGlobal('open', open);
  openLinksOutside();
  document.body.innerHTML = '<a id="web" href="https://example.com/a" target="_blank"><b>words</b></a><a id="in" href="#/chat/1">chat</a>';
  // what the old app does with a click that nobody has dealt with
  const refused = vi.fn();
  const shell = (e: Event): void => { if (!e.defaultPrevented) { refused(); e.preventDefault(); } };
  window.addEventListener('click', shell);
  document.querySelector<HTMLElement>('#web b')!.click();
  expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener');
  expect(refused).not.toHaveBeenCalled();
  document.querySelector<HTMLElement>('#in')!.click();
  expect(open).toHaveBeenCalledOnce();
  window.removeEventListener('click', shell);
});
