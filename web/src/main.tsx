import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

async function enableMocking() {
  if (!import.meta.env.VITE_ENABLE_MOCKS) {
    return;
  }
  const { worker } = await import('./api/fixtures/browserWorker');
  await worker.start({
    quiet: true,
    onUnhandledRequest: 'bypass',
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
  });
}

// No StrictMode: breadcrumb fetches are one-per-crumb even in development.
enableMocking().then(() => {
  const container = document.getElementById('root');
  if (!container) {
    throw new Error('Missing #root element');
  }
  createRoot(container).render(<App />);
});
