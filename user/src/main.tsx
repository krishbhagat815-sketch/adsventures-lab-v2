import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../frontend/src/index.css';
import UserApp from './UserApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <UserApp />
  </React.StrictMode>
);
