// Hook de carga: traduce los .tsx a JavaScript con TypeScript (sin binarios nativos).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);
let typescript = null;

export function load(url, context, nextLoad) {
  if (!url.endsWith('.tsx')) return nextLoad(url, context);
  if (typescript === null) {
    const tsPath = path.join(root, 'node_modules', 'typescript', 'lib', 'typescript.js');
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
