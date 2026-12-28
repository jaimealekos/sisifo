// Monta App y carga las hojas de estilo: fuentes y tokens de @suite/ui, los de Contactos y las
// pantallas.
import './language.ts';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import '@suite/ui/theme/fonts.css';
import '@suite/ui/theme/tokens.css';
import '@suite/ui/components/components.css';
import './tokens-contactos.css';
import './shell/shell.css';
import './accounts/accounts.css';
import './list/list.css';
import './card/card.css';
import './editor/editor.css';

const container = document.getElementById('root');
if (container === null) throw new Error('No existe el contenedor #root en index.html.'); // sin traducir

createRoot(container).render(<App />);
