// Registra el cargador que traduce los .tsx de las pruebas con TypeScript.
// Node quita los tipos de los .ts, pero no entiende JSX; TypeScript es JavaScript puro,
// así que funciona desde F: (unidad de red).
import { registerHooks } from 'node:module';
import { load } from './resolve-hooks.mjs';

registerHooks({ load });
