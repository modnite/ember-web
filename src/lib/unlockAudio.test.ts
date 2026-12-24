import { afterEach, describe, expect, it, vi } from 'vitest';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('unlockAudio', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('a refused audio device is not an unhandled error, and the next gesture tries again', async () => {
    const page = new EventTarget();
    let working = false;
    let tries = 0;
    class FakeContext {
      state = 'suspended';
      resume(): Promise<void> {
        tries++;
        if (!working) return Promise.reject(new DOMException('Failed to start the audio device', 'InvalidStateError'));
        this.state = 'running';
        return Promise.resolve();
      }
    }
    vi.stubGlobal('window', Object.assign(page, { AudioContext: FakeContext }));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { unlockAudio } = await import('./sounds');
      unlockAudio();
      page.dispatchEvent(new Event('pointerdown'));
      await flush();
      expect(tries).toBe(1);
      expect(unhandled).not.toHaveBeenCalled();
      working = true;
      page.dispatchEvent(new Event('keydown'));
      await flush();
      expect(tries).toBe(2);
      page.dispatchEvent(new Event('pointerdown')); // running now: the listeners go
      page.dispatchEvent(new Event('pointerdown'));
      expect(tries).toBe(2);
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
