// Hook de resolución: traduce los especificadores internos de Memento, Codice, To-do y @suite/ui a
// ficheros de sus repositorios (hermanos de sisifo), y transpila los .tsx de npm para que
// `node --test` pueda correr las pruebas del rail. Sin dependencias externas.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Especificador interno → fichero relativo a la raíz del repositorio sisifo. */
export const INTERNAL_PACKAGES = {
  '@gmail/app/platform': 'gmail/app/src/platform.ts',
  '@memento/core': 'memento/core/src/index.ts',
  '@memento/core/node': 'memento/core/src/node.ts',
  '@memento/app': 'memento/app/src/index.ts',
  '@memento/app/platform': 'memento/app/src/platform.ts',
  '@codice/core': 'codice/core/src/index.ts',
  '@codice/core/node': 'codice/core/src/adapters/node/index.ts',
  '@codice/app': 'codice/app/src/index.ts',
  '@codice/app/platform': 'codice/app/src/platform.ts',
  '@todo/core': 'todo/core/src/index.ts',
  '@todo/app/platform': 'todo/app/src/platform.ts',
  '@contactos/core': 'contactos/core/src/index.ts',
  '@contactos/core/node': 'contactos/core/src/node.ts',
  '@contactos/app/platform': 'contactos/app/src/platform.ts',
  '@suite/ui': 'suite-ui/src/index.ts',
};

/** Contactos reutiliza del escritorio de Memento la red, el retorno de OAuth y los secretos. */
const MEMENTO_HOST_PREFIX = '@memento/desktop/host/';

const railRoot = path.join(root, 'suite', 'rail');
const suiteUiRoot = path.join(root, 'suite-ui');
const suiteUiPrefix = pathToFileURL(path.join(suiteUiRoot, path.sep)).href;
const railPrefix = pathToFileURL(path.join(railRoot, path.sep)).href;

// Las dependencias de react (y @suite/ui) se resuelven desde el node_modules del rail; antes
// de instalarlo (pruebas en desarrollo) se toma el de suite-ui. Una sola copia de React.
const railHasModules = existsSync(path.join(railRoot, 'node_modules', 'react'));
const depsParent = pathToFileURL(path.join(railHasModules ? railRoot : suiteUiRoot, 'package.json')).href;

export function resolve(specifier, context, nextResolve) {
  const target = INTERNAL_PACKAGES[specifier];
  if (target !== undefined) {
    return { url: pathToFileURL(path.join(root, target)).href, shortCircuit: true };
  }
  if (specifier.startsWith(MEMENTO_HOST_PREFIX)) {
    const file = `${specifier.slice(MEMENTO_HOST_PREFIX.length)}.ts`;
    return { url: pathToFileURL(path.join(root, 'memento', 'desktop', 'src', 'host', file)).href, shortCircuit: true };
  }
  // Solo los especificadores de paquete del rail y de suite-ui: los relativos se resuelven normal.
  const isBare = !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('node:');
  const parent = context.parentURL ?? '';
  if (isBare && (parent.startsWith(railPrefix) || parent.startsWith(suiteUiPrefix))) {
    return nextResolve(specifier, { ...context, parentURL: depsParent });
  }
  return nextResolve(specifier, context);
}

// Node quita los tipos de los .ts, pero no entiende JSX: los .tsx se traducen con TypeScript
// (JavaScript puro, sin binarios nativos, así que funciona desde F:).
const require = createRequire(import.meta.url);
let typescript = null;

export function load(url, context, nextLoad) {
  if (!url.endsWith('.tsx')) return nextLoad(url, context);
  if (typescript === null) {
    const tsRoot = existsSync(path.join(railRoot, 'node_modules', 'typescript', 'lib', 'typescript.js'))
      ? railRoot
      : suiteUiRoot;
    const tsPath = path.join(tsRoot, 'node_modules', 'typescript', 'lib', 'typescript.js');
    typescript = require(tsPath);
  }
  const { source } = nextLoad(url, { ...context, format: 'module' });
  const output = typescript.transpileModule(String(source), {
    fileName: fileURLToPath(url),
    compilerOptions: {
      module: typescript.ModuleKind.ESNext,
      target: typescript.ScriptTarget.ES2023,
      jsx: typescript.JsxEmit.ReactJSX,
      verbatimModuleSyntax: true,
      allowImportingTsExtensions: true,
    },
  });
  return { format: 'module', source: output.outputText, shortCircuit: true };
}
