// Compilación del preload con Vite en modo biblioteca: sale como CJS y `electron` y los
// módulos de Node son externos. Contactos no tiene ejecutable propio, así que no hay `main`.

import { builtinModules } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const ENTRIES = {
  preload: './src/preload.ts',
} as const;

export default defineConfig(({ mode }) => {
  if (!(mode in ENTRIES)) {
    throw new Error(`Modo de compilación desconocido: «${mode}». Usa --mode preload.`);
  }
  const entryName = mode as keyof typeof ENTRIES;
  return {
    resolve: {
      alias: [
        { find: /^@contactos\/app\/platform$/, replacement: fileURLToPath(new URL('../app/src/platform.ts', import.meta.url)) },
        { find: /^@contactos\/core\/node$/, replacement: fileURLToPath(new URL('../core/src/node.ts', import.meta.url)) },
        { find: /^@contactos\/core$/, replacement: fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) },
      ],
    },
    build: {
      ssr: true,
      minify: false,
      outDir: fileURLToPath(new URL('./out/main', import.meta.url)),
      emptyOutDir: true,
      lib: {
        entry: { [entryName]: fileURLToPath(new URL(ENTRIES[entryName], import.meta.url)) },
        formats: ['cjs'],
        fileName: () => `${entryName}.cjs`,
      },
      rollupOptions: {
        external: ['electron', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
      },
    },
  };
});
