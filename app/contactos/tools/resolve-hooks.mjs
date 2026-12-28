// Hook de resolución: traduce los especificadores internos a ficheros del repositorio.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Especificador interno → fichero relativo a la raíz del repositorio. */
export const INTERNAL_PACKAGES = {
  '@contactos/core': 'core/src/index.ts',
  '@contactos/core/node': 'core/src/node.ts',
  '@contactos/app/platform': 'app/src/platform.ts',
  '@memento/core': '../memento/core/src/index.ts',
  '@memento/core/node': '../memento/core/src/node.ts',
  '@suite/ui': '../suite-ui/src/index.ts',
};

const MEMENTO_HOST_PREFIX = '@memento/desktop/host/';
// Los ficheros de suite-ui resuelven sus dependencias desde el node_modules de la app:
// así React es una sola copia al correr las pruebas.
const suiteUiPrefix = pathToFileURL(path.join(root, '..', 'suite-ui', path.sep)).href;
const appParent = pathToFileURL(path.join(root, 'app', 'package.json')).href;

export function resolve(specifier, context, nextResolve) {
  const target = INTERNAL_PACKAGES[specifier];
  if (target !== undefined) {
    return { url: pathToFileURL(path.join(root, target)).href, shortCircuit: true };
  }
  if (specifier.startsWith(MEMENTO_HOST_PREFIX)) {
    const rest = specifier.slice(MEMENTO_HOST_PREFIX.length);
    const file = rest.endsWith('.ts') ? rest : `${rest}.ts`;
    const full = path.join(root, '..', 'memento', 'desktop', 'src', 'host', file);
    return { url: pathToFileURL(full).href, shortCircuit: true };
  }
  const isBare = !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('node:');
  const fromShared = context.parentURL !== undefined && context.parentURL.startsWith(suiteUiPrefix);
  if (isBare && fromShared) {
    return nextResolve(specifier, { ...context, parentURL: appParent });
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
    const tsPath = path.join(root, 'app', 'node_modules', 'typescript', 'lib', 'typescript.js');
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
