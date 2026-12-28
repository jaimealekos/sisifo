// Registra la resolución de los paquetes internos (@contactos/core, @contactos/app/platform,
// @memento/desktop/host/*, @memento/core…) para `node --test`. En F: (unidad de red) npm no
// puede crear los enlaces de workspaces, así que los paquetes se resuelven por ruta.
// Vite y TypeScript hacen lo mismo con alias y `paths`.
import { registerHooks } from 'node:module';
import { load, resolve } from './resolve-hooks.mjs';

registerHooks({ load, resolve });
