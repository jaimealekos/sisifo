// Registra la resolución de los paquetes internos de las apps (@memento/core, @codice/core…)
// para que `node --test` pueda importar los `module.ts` de las apps. En F: npm no
// puede crear enlaces de workspaces; Vite y TypeScript los resuelven con alias y `paths`.
import { registerHooks } from 'node:module';
import { load, resolve } from './resolve-hooks.mjs';

registerHooks({ load, resolve });
