// Monta App y carga las hojas de estilo: fuentes y tokens de @suite/ui, los de To-do y las
// pantallas.
import './language.ts';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import '@suite/ui/theme/fonts.css';
import '@suite/ui/theme/tokens.css';
import '@suite/ui/components/components.css';
import './tokens-todo.css';
import './shell/shell.css';
import './shell/welcome.css';
import './board/board.css';
import './tasks/tasks.css';
import './import/import.css';

const container = document.getElementById('root');
if (container === null) throw new Error('No existe el contenedor #root en index.html.');

createRoot(container).render(<App />);
