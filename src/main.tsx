import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { installCrashReporter } from './lib/crashReport';
import { openLinksOutside } from './lib/desktop';
import { listenForInstall } from './lib/install';
import { usePrefs } from './lib/prefs';
import { applyLook } from './lib/theme';
import { drawScrollbars } from './lib/scrollbars';
import { unlockAudio } from './lib/sounds';
import { ignoreStrayDrops } from './lib/strayDrops';
import { startServiceWorker } from './lib/update';
import { installViewport } from './lib/viewport';
import { App } from './ui/App';
import { watchFloat } from './lib/float';

{
  const p = usePrefs.getState();
  void applyLook({ theme: p.theme, accent: p.accent, wallpaper: p.wallpaper, doodles: p.doodles, wallpaperDim: p.wallpaperDim });
}
installViewport();
installCrashReporter();
listenForInstall();
openLinksOutside();
ignoreStrayDrops();
unlockAudio();
startServiceWorker();
watchFloat();
drawScrollbars();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
