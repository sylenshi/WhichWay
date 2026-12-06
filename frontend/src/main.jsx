import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

const root = createRoot(document.getElementById('root'));
const cloudAccounts = import.meta.env.VITE_CLOUD_ACCOUNTS === '1';
if (cloudAccounts || (import.meta.env.DEV && import.meta.env.VITE_LOCAL_ACCOUNTS === '1')) {
  const { LocalAccountDevelopment } = await import('./LocalAccountDevelopment.jsx');
  root.render(<LocalAccountDevelopment cloud={cloudAccounts} />);
} else {
  root.render(<App />);
}
