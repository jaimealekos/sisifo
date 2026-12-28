// Plan de compilación de Sísifo: qué se copia a C: y qué paquetes se instalan.
// Lo consume `scripts/build.ps1`; la lógica vive aquí para poder probarla sin PowerShell ni red.
// Uso: `node scripts/build-plan.mjs <raíz del repo> <raíz de compilación>`. Imprime JSON.
//
// El repositorio sisifo lo contiene todo (suite, gmail, memento, codice, todo, contactos, suite-ui): se copia
// entero a la raíz de compilación, que queda como espejo del repo.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Carpetas que no se copian a la raíz de compilación (ni node_modules ni el historial). */
export const COPY_EXCLUDES = ['node_modules', '.git', 'out', 'dist'];

/** Paquetes con dependencias propias que se instalan en la copia de C: (rutas con «/»). */
export const PACKAGES = [
  'gmail/app',
  'gmail/desktop',
  'memento/core',
  'memento/app',
  'memento/desktop',
  'codice/core',
  'codice/app',
  'codice/desktop',
  'todo/core',
  'todo/app',
  'todo/desktop',
  'contactos/core',
  'contactos/app',
  'contactos/desktop',
  'suite',
  'suite/rail',
  // @suite/ui: los renderers importan sus fuentes; necesita sus propias dependencias (React…).
  'suite-ui',
];

/** Un único trabajo de copia: el repo entero a la raíz de compilación. */
export function copyJobs(repoRoot, targetRoot) {
  return [{
    name: 'sisifo',
    source: path.resolve(repoRoot),
    target: path.resolve(targetRoot),
    excludes: [...COPY_EXCLUDES],
  }];
}

/** Plan completo que ejecuta build.ps1. */
export function buildPlan(repoRoot, targetRoot) {
  return { copyJobs: copyJobs(repoRoot, targetRoot), packages: [...PACKAGES] };
}

const invoked =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invoked) {
  const [repoRoot, targetRoot] = process.argv.slice(2);
  if (repoRoot === undefined || targetRoot === undefined) {
    console.error('Uso: node scripts/build-plan.mjs <raíz del repo> <raíz de compilación>');
    process.exit(2);
  }
  console.log(JSON.stringify(buildPlan(repoRoot, targetRoot), null, 2));
}
