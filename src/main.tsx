import { StrictMode } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './mobile.css';
import './polish.css';
import './marketing.css';
import './billing.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Le Web reçoit un shell hors ligne ; l'application Android charge ses assets
// depuis le bundle local Capacitor et n'a pas besoin de service worker.
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Le service worker est une amélioration hors ligne, pas une dépendance du démarrage.
    });
  });
}
