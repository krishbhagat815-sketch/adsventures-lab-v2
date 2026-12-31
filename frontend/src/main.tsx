import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { applyColorScheme, getSavedColorScheme } from './utils/theme';

applyColorScheme(getSavedColorScheme());

// Prevent leading zeros like "020" in every number input across the app.
document.addEventListener(
  'input',
  (e) => {
    const el = e.target;
    if (el instanceof HTMLInputElement && el.type === 'number' && /^0+\d/.test(el.value)) {
      el.value = el.value.replace(/^0+(?=\d)/, '');
    }
  },
  true
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration is optional; ignore unsupported environments.
    });
  });
}
