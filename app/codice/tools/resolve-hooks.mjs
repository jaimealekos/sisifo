// Hook de resolución: traduce los especificadores internos a ficheros del repositorio.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Especificador interno → fichero relativo a la raíz del repositorio. */
export const INTERNAL_PACKAGES = {
  '@codice/core': 'core/src/index.ts',
  '@codice/core/node': 'core/src/adapters/node/index.ts',
  '@codice/core/browser': 'core/src/adapters/browser/index.ts',
  '@codice/app': 'app/src/index.ts',
  '@codice/app/platform': 'app/src/platform.ts',
  // El paquete compartido vive en el repositorio hermano `suite-ui`.
  '@suite/ui': '../suite-ui/src/index.ts',
};

// Los ficheros de suite-ui resuelven sus dependencias (react, lucide-react…) desde el
// node_modules de la app: así React es una sola copia al correr las pruebas.
const suiteUiPrefix = pathToFileURL(path.join(root, '..', 'suite-ui', path.sep)).href;
const appParent = pathToFileURL(path.join(root, 'app', 'package.json')).href;

export function resolve(specifier, context, nextResolve) {
  const target = INTERNAL_PACKAGES[specifier];
  if (target !== undefined) {
    return { url: pathToFileURL(path.join(root, target)).href, shortCircuit: true };
  }
  // Solo los especificadores de paquete: los relativos de suite-ui se resuelven normal.
  const isBare = !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('node:');
  if (isBare && context.parentURL !== undefined && context.parentURL.startsWith(suiteUiPrefix)) {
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
