import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/anek-latin/standard.css';
import App from './App';
import './styles.css';

// After a new deployment, an open tab may ask for a page file that no longer exists.
// Load the new version, at most once a minute so a real outage cannot cause a loop.
window.addEventListener('vite:preloadError', () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('bhoorakshak.reload') ?? 0) < 60000) return;
    sessionStorage.setItem('bhoorakshak.reload', String(Date.now()));
    location.reload();
  } catch { /* no session storage: the page shows its Reload button instead */ }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
