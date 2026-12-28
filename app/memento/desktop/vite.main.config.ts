// Compilación del proceso principal y del preload con Vite en modo biblioteca.
// Ambos salen como CJS; `electron` y los módulos de Node son externos.
// Se compilan por separado (`--mode main` y `--mode preload`): el preload corre aislado
// y no puede cargar trozos compartidos, así que debe salir en un único fichero.

import { builtinModules } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const ENTRIES = {
  main: './src/main.ts',
  preload: './src/preload.ts',
} as const;

export default defineConfig(({ mode }) => {
  if (!(mode in ENTRIES)) {
    throw new Error(`Modo de compilación desconocido: «${mode}». Usa --mode main o --mode preload.`);
  }
  const entryName = mode as keyof typeof ENTRIES;
  return {
    resolve: {
      alias: {
        '@memento/app/platform': fileURLToPath(new URL('../app/src/platform.ts', import.meta.url)),
        '@memento/app': fileURLToPath(new URL('../app/src', import.meta.url)),
        '@memento/core/node': fileURLToPath(new URL('../core/src/node.ts', import.meta.url)),
        '@memento/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
      },
    },
    build: {
      ssr: true,
      minify: false,
      outDir: fileURLToPath(new URL('./out/main', import.meta.url)),
      emptyOutDir: entryName === 'main',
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
