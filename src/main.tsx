import { render } from 'preact';
import { App } from './app/App';
import './styles/app.css';

render(<App />, document.getElementById('app')!);

// PWA offline shell on Web only. Inside the Android APK the assets are
// already local, and a service worker could pin a stale shell across
// APK updates, so it is never registered when the native bridge exists.
if ('serviceWorker' in navigator && import.meta.env.PROD
    && !(globalThis as any).AndroidBridge) {
  // Best-effort offline shell: registration failure only loses
  // offline caching, the page itself works online (review9 audit).
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
