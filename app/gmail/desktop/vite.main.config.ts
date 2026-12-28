// Compilación del preload de Gmail con Vite en modo biblioteca. Sale como CJS; `electron`
// y los módulos de Node son externos. Solo hay un punto de entrada: el preload, que corre
// aislado y debe salir en un único fichero.

import { builtinModules } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const ENTRIES = {
  preload: './src/preload.ts',
} as const;

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig(({ mode }) => {
  if (!(mode in ENTRIES)) {
    throw new Error(`Modo de compilación desconocido: «${mode}». Usa --mode preload.`);
  }
  const entryName = mode as keyof typeof ENTRIES;
  return {
    resolve: {
      alias: [{ find: /^@gmail\/app\/platform$/, replacement: path('../app/src/platform.ts') }],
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
