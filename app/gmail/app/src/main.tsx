// Monta App y carga las hojas de estilo: fuentes y tokens de @suite/ui y las de Gmail.
import './language.ts';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import '@suite/ui/theme/fonts.css';
import '@suite/ui/theme/tokens.css';
import '@suite/ui/components/components.css';
import './gmail.css';

const container = document.getElementById('root');
if (container === null) throw new Error('No existe el contenedor #root en index.html.');

createRoot(container).render(<App />);
