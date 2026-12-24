import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    const notifyUpdate = () => {
      window.dispatchEvent(new CustomEvent('mesowise-sw-update'));
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) {
        notifyUpdate();
      }
    });

    void navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        if (reg.waiting && hadController) {
          notifyUpdate();
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && hadController) {
              notifyUpdate();
            }
          });
        });
      })
      .catch(() => {
        // Ignore SW registration failures in restricted environments
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
