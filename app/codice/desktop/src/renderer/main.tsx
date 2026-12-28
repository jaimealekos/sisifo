// Arranque del renderer: crea el Platform de escritorio y monta la interfaz común.

import './language.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@codice/app';
import { createPlatform } from './platform-bridge.ts';

const container = document.getElementById('root');
if (container === null) throw new Error('No se encontró el contenedor #root en index.html.');

createRoot(container).render(
  <StrictMode>
    <App platform={createPlatform()} />
  </StrictMode>,
);
