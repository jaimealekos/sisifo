// Compilación de la PWA: la app y, a continuación, el service worker en una compilación aparte.
// El service worker sale como `sw.js` sin hash, clásico (iife) y con la lista de recursos inyectada.
// (no se usa vite-plugin-pwa).

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin, type Rollup } from 'vite';

type RollupOutput = Rollup.RollupOutput;

const pwaRoot = fileURLToPath(new URL('.', import.meta.url));
const src = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const appVersion =
  (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '0.1.0';

/** Ficheros de `public/` que también se precargan: manifiesto e iconos. */
function publicAssets(): string[] {
  const icons = readdirSync(src('./public/icons')).map((name) => `icons/${name}`);
  return ['manifest.webmanifest', ...icons];
}

/** Detecta `import`/`export` de nivel superior: un service worker clásico no los admite. */
export function hasTopLevelModuleSyntax(code: string): boolean {
  return /(^|[;}\n])\s*(import|export)\s*[{*"'\w]/.test(code);
}

/**
 * Compila el service worker como script clásico autocontenido (iife) tras la compilación
 * principal, e inyecta la lista de recursos y la versión de caché (hash de la compilación).
 * Una compilación aparte evita que Rollup lo parta en chunks compartidos con la app.
 */
function buildServiceWorker(): Plugin {
  let built: string[] = [];
  let outDir = '';
  return {
    name: 'codice-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      built = Object.values(bundle).map((item) => item.fileName);
    },
    async closeBundle() {
      const result = await build({
        configFile: false,
        root: pwaRoot,
        publicDir: false,
        logLevel: 'warn',
        build: {
          write: false,
          emptyOutDir: false,
          rollupOptions: {
            input: src('./src/sw.ts'),
            output: { format: 'iife', entryFileNames: 'sw.js' },
          },
        },
      });
      const outputs = (Array.isArray(result) ? result : [result as RollupOutput]).flatMap((r) => r.output);
      const swChunk = outputs.find((item) => item.type === 'chunk' && item.fileName === 'sw.js');
      if (swChunk === undefined || swChunk.type !== 'chunk') {
        throw new Error('No se generó sw.js. Revisa pwa/src/sw.ts.');
      }
      const assets = [...new Set([...built, ...publicAssets()])].sort();
      const version = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 12);
      const code = `self.__CODICE_ASSETS=${JSON.stringify(assets)};self.__CODICE_VERSION__=${JSON.stringify(version)};${swChunk.code}`;
      if (hasTopLevelModuleSyntax(code)) {
        throw new Error('sw.js contiene import/export de nivel superior y no se puede registrar como script clásico. Evita que sw.ts comparta módulos con la app.');
      }
      writeFileSync(resolve(outDir, 'sw.js'), code);
    },
  };
}

export default defineConfig({
  root: pwaRoot,
  plugins: [react(), buildServiceWorker()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  resolve: {
    alias: {
      // Las subrutas van antes que el paquete raíz: la primera coincidencia gana.
      '@suite/ui': src('../../suite-ui/src/index.ts'),
      // Las dependencias de suite-ui se resuelven desde el node_modules de app/.
      'lucide-react': src('../app/node_modules/lucide-react'),
      'lucide-static': src('../app/node_modules/lucide-static'),
      '@codice/core/browser': src('../core/src/adapters/browser/index.ts'),
      '@codice/core': src('../core/src/index.ts'),
      '@codice/app/platform': src('../app/src/platform.ts'),
      '@codice/app': src('../app/src/index.ts'),
      // Una sola copia de React (la de app/): con dos, los hooks fallan en tiempo de ejecución.
      'react-dom/client': src('../app/node_modules/react-dom/client.js'),
      'react-dom': src('../app/node_modules/react-dom'),
      react: src('../app/node_modules/react'),
    },
  },
  build: {
    outDir: 'C:/sisifo/build/codice/out/pwa',
    emptyOutDir: true,
    rollupOptions: {
      input: { main: src('./index.html') },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
