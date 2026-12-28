// Escribe `suite/out/versions.json` a partir del estado de git del repositorio sisifo, que
// contiene toda la suite (memento, codice, todo y suite-ui incluidos). Lo consume `suite/src/main.ts` para el diálogo «Acerca de Sísifo».
// Uso: `node scripts/versions.mjs <versions.json> <raíz del repo>`. Sin dependencias externas.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Repositorios que se sellan: desde que la suite es un solo repo, solo sisifo. */
export const REPO_NAMES = ['sisifo'];

/** Ejecuta git en `repoDir` y devuelve su salida (stdout) como texto. */
function runGit(repoDir, args) {
  return execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8' });
}

/**
 * Rama, commit corto y si hay cambios sin commit de `repoDir`.
 * `run` es inyectable para las pruebas: recibe (repoDir, args) y devuelve texto.
 */
export function gitStamp(repoDir, run = runGit) {
  try {
    const branch = run(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    const commit = run(repoDir, ['rev-parse', '--short', 'HEAD']).trim();
    const dirty = run(repoDir, ['status', '--porcelain']).trim() !== '';
    return { branch, commit, dirty };
  } catch (error) {
    throw new Error(`No se pudo leer el estado de git en «${repoDir}»: ${error.message}`);
  }
}

/**
 * Contenido de versions.json: fecha de compilación y el sello del repositorio,
 * en el formato que espera `parseVersions` del rail (`{ builtAt, repos: [{name,…}] }`).
 */
export function collectVersions(repoRoot, { run = runGit, now = () => new Date() } = {}) {
  return {
    builtAt: now().toISOString(),
    repos: REPO_NAMES.map((name) => ({ name, ...gitStamp(repoRoot, run) })),
  };
}

const invoked =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invoked) {
  const [output, repoRoot] = process.argv.slice(2);
  if (output === undefined || repoRoot === undefined) {
    console.error('Uso: node scripts/versions.mjs <versions.json> <raíz del repo>');
    process.exit(2);
  }
  const versions = collectVersions(repoRoot);
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(versions, null, 2)}\n`, 'utf8');
  console.log(`versions.json escrito en ${output}`);
}
