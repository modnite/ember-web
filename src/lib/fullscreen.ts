/** The whole page over the whole screen, and back. */
export const toggleFullscreen = (): void => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen().catch(() => undefined);
};

export const fullscreenOn = (): boolean => !!document.fullscreenElement;
export const canFullscreen = (): boolean => !!document.fullscreenEnabled;
