import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './ipc';
import './styles.css';
import App from './App';

// GPU guardrail: pause CSS animations when document is hidden
document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('webbox-anims-paused', document.hidden);
});

window.addEventListener('error', (event) => {
  const stack = event.error && event.error.stack ? String(event.error.stack) : undefined;
  void api.logClientMessage('error', `[JS Error] ${event.message}`, stack);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
  const stack = event.reason instanceof Error ? event.reason.stack : undefined;
  void api.logClientMessage('error', `[Unhandled Rejection] ${reason}`, stack);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
