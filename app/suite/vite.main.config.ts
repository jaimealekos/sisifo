// Compilación del proceso principal y del preload de Sísifo con Vite en modo biblioteca.
// Ambos salen como CJS; `electron` y los módulos de Node son externos. El preload debe ser
// un único fichero (lo carga la vista del rail), así que se compila aparte con `--mode preload`
// y se escribe en `out/rail/suite-preload.cjs`, junto al index.html del rail; el principal va
// a `out/main/main.cjs`. Los alias replican los de `memento/desktop` y `codice/desktop`: la
// suite empaqueta sus `module.ts` por ruta relativa.

import { builtinModules } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

const ENTRIES = {
  main: './src/main.ts',
  preload: './src/suite-preload.ts',
} as const;

export default defineConfig(({ mode }) => {
  if (!(mode in ENTRIES)) {
    throw new Error(`Modo de compilación desconocido: «${mode}». Usa --mode main o --mode preload.`);
  }
  const entryName = mode as keyof typeof ENTRIES;
  const isPreload = entryName === 'preload';
  return {
    resolve: {
      alias: {
        '@gmail/app/platform': fileURLToPath(new URL('../gmail/app/src/platform.ts', import.meta.url)),
        '@memento/app/platform': fileURLToPath(new URL('../memento/app/src/platform.ts', import.meta.url)),
        '@memento/app': fileURLToPath(new URL('../memento/app/src', import.meta.url)),
        '@memento/core/node': fileURLToPath(new URL('../memento/core/src/node.ts', import.meta.url)),
        '@memento/core': fileURLToPath(new URL('../memento/core/src/index.ts', import.meta.url)),
        '@codice/app': fileURLToPath(new URL('../codice/app/src/index.ts', import.meta.url)),
        '@codice/core/node': fileURLToPath(new URL('../codice/core/src/adapters/node/index.ts', import.meta.url)),
        '@codice/core/browser': fileURLToPath(new URL('../codice/core/src/adapters/browser/index.ts', import.meta.url)),
        '@codice/core': fileURLToPath(new URL('../codice/core/src/index.ts', import.meta.url)),
        '@todo/core': fileURLToPath(new URL('../todo/core/src/index.ts', import.meta.url)),
        '@todo/app/platform': fileURLToPath(new URL('../todo/app/src/platform.ts', import.meta.url)),
        '@contactos/app/platform': fileURLToPath(new URL('../contactos/app/src/platform.ts', import.meta.url)),
        '@contactos/core/node': fileURLToPath(new URL('../contactos/core/src/node.ts', import.meta.url)),
        '@contactos/core': fileURLToPath(new URL('../contactos/core/src/index.ts', import.meta.url)),
        '@memento/desktop/host': fileURLToPath(new URL('../memento/desktop/src/host', import.meta.url)),
      },
    },
    build: {
      ssr: true,
      minify: false,
      // El preload acompaña al rail y no debe vaciar su carpeta compilada.
      outDir: fileURLToPath(new URL(isPreload ? './out/rail' : './out/main', import.meta.url)),
      emptyOutDir: !isPreload,
      lib: {
        entry: {
          [isPreload ? 'suite-preload' : 'main']: fileURLToPath(new URL(ENTRIES[entryName], import.meta.url)),
        },
        formats: ['cjs'],
        fileName: () => (isPreload ? 'suite-preload.cjs' : 'main.cjs'),
      },
      rollupOptions: {
        external: ['electron', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
      },
    },
  };
});
