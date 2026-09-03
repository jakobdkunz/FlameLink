import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/orbitron/400.css';
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/900.css';
import { RuntimeErrorGuard } from '@flamelink/ui';
import '../../student-web/app/globals.css';
import './mobile.css';
import App from './App';
import { MobileProviders } from './MobileProviders';
import { initializeNativeAuthCallbacks } from './native-auth';
import { initializeTheme } from './theme';

initializeTheme();

async function start() {
  if (!await initializeNativeAuthCallbacks()) return;

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <RuntimeErrorGuard product="Student">
        <MobileProviders>
          <App />
        </MobileProviders>
      </RuntimeErrorGuard>
    </React.StrictMode>
  );
}

void start();
