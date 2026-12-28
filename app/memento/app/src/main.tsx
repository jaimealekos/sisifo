// Monta App y carga las hojas de estilo en el orden del diseño:
// fuentes, tokens de Codice, tokens de agenda y estilos de la app.
import './language.ts';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './theme/fonts.css';
import './theme/tokens.css';
import './theme/tokens-agenda.css';
import './components/components.css';
import './sidebar/sidebar.css';
import './views/views.css';
import './event/event.css';
import './datepicker/datepicker.css';
import './shell/shell.css';

const container = document.getElementById('root');
if (container === null) throw new Error('No existe el contenedor #root en index.html.');

createRoot(container).render(<App />);
