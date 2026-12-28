// Instala un DOM de happy-dom en el ámbito global para las pruebas de componentes React.
import { GlobalRegistrator } from '@happy-dom/global-registrator';

if (typeof globalThis.document === 'undefined') GlobalRegistrator.register();
