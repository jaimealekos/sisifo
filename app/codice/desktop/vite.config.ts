// Configuración del renderer (Vite): raíz en `desktop/`, alias de los paquetes internos
// y `__APP_VERSION__` tomado de package.json.

import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const desktop = fileURLToPath(new URL('.', import.meta.url));
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8')) as {
  version: string;
};

export default defineConfig({
  root: desktop,
  base: './',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@suite/ui': fileURLToPath(new URL('../../suite-ui/src/index.ts', import.meta.url)),
      // Las dependencias de suite-ui se resuelven desde el node_modules de la app.
      'lucide-react': fileURLToPath(new URL('../app/node_modules/lucide-react', import.meta.url)),
      'lucide-static': fileURLToPath(new URL('../app/node_modules/lucide-static', import.meta.url)),
      '@codice/app': fileURLToPath(new URL('../app/src/index.ts', import.meta.url)),
      '@codice/core/node': fileURLToPath(new URL('../core/src/adapters/node/index.ts', import.meta.url)),
      '@codice/core/browser': fileURLToPath(new URL('../core/src/adapters/browser/index.ts', import.meta.url)),
      '@codice/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
      'react-dom/client': fileURLToPath(new URL('../app/node_modules/react-dom/client.js', import.meta.url)),
      'react-dom': fileURLToPath(new URL('../app/node_modules/react-dom', import.meta.url)),
      react: fileURLToPath(new URL('../app/node_modules/react', import.meta.url)),
    },
  },
  build: {
    outDir: fileURLToPath(new URL('./out/renderer', import.meta.url)),
    emptyOutDir: true,
  },
});
