// Configuración del renderer (Vite): raíz en `desktop/`, alias de los paquetes internos
// y `__APP_VERSION__` tomado de package.json.

import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const desktop = fileURLToPath(new URL('.', import.meta.url));
const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8')) as {
  version: string;
};

export default defineConfig({
  root: desktop,
  base: './',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    // Alias exactos (^…$) para que un prefijo no capture rutas más largas.
    alias: [
      { find: /^@suite\/ui$/, replacement: path('../../suite-ui/src/index.ts') },
      { find: /^@suite\/ui\//, replacement: path('../../suite-ui/src/') },
      // Las dependencias de suite-ui se resuelven desde el node_modules de la app.
      { find: /^lucide-react$/, replacement: path('../app/node_modules/lucide-react') },
      { find: /^lucide-static\//, replacement: path('../app/node_modules/lucide-static/') },
      { find: /^@contactos\/app\/platform$/, replacement: path('../app/src/platform.ts') },
      { find: /^@contactos\/core\/node$/, replacement: path('../core/src/node.ts') },
      { find: /^@contactos\/core$/, replacement: path('../core/src/index.ts') },
      { find: /^react-dom\/client$/, replacement: path('../app/node_modules/react-dom/client.js') },
      { find: /^react-dom$/, replacement: path('../app/node_modules/react-dom') },
      { find: /^react$/, replacement: path('../app/node_modules/react') },
      { find: /^react\//, replacement: path('../app/node_modules/react/') },
    ],
  },
  build: {
    outDir: fileURLToPath(new URL('./out/renderer', import.meta.url)),
    emptyOutDir: true,
  },
});
