import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../frontend/src/index.css';
import UserApp from './UserApp';
import { applyColorScheme, getSavedColorScheme } from '../../frontend/src/utils/theme';

applyColorScheme(getSavedColorScheme());

// Prevent leading zeros like "020" in every number input across the User portal.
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
    <UserApp />
  </React.StrictMode>
);
