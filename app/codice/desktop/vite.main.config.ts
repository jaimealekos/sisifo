// Compilación del proceso principal y del preload con Vite en modo biblioteca.
// El preload se emite como CJS por el sandbox; `electron` y los módulos de Node son externos.

import { builtinModules } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: {
      '@codice/app': fileURLToPath(new URL('../app/src/index.ts', import.meta.url)),
      '@codice/core/node': fileURLToPath(new URL('../core/src/adapters/node/index.ts', import.meta.url)),
      '@codice/core/browser': fileURLToPath(new URL('../core/src/adapters/browser/index.ts', import.meta.url)),
      '@codice/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
    },
  },
  build: {
    ssr: true,
    minify: false,
    outDir: fileURLToPath(new URL('./out/main', import.meta.url)),
    emptyOutDir: true,
    lib: {
      entry: {
        main: fileURLToPath(new URL('./src/main.ts', import.meta.url)),
        preload: fileURLToPath(new URL('./src/preload.ts', import.meta.url)),
      },
      formats: ['cjs'],
      fileName: (_format, entryName) => `${entryName}.cjs`,
    },
    rollupOptions: {
      external: ['electron', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
    },
  },
});
