import './app.css';
import App from './App.svelte';
import { BASE } from './lib/base';

const app = new App({ target: document.getElementById('app')! });

// kept on the device, to open without a connection (sw.js)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }).catch(() => {}));
}
// installed: ask that the games and ratings kept here aren't cleared to make room
if (matchMedia('(display-mode: standalone)').matches) void navigator.storage?.persist?.().catch(() => {});

export default app;
