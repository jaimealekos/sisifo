// Comprueba que las copias de los ficheros compartidos son idénticas byte a byte a su canónica.
// Uso: `node scripts/check-copies.mjs [raíz]`. La raíz por defecto es la del repositorio sisifo,
// que contiene la suite y las apps (gmail, memento, codice, todo, contactos). Sin dependencias externas.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Ficheros compartidos: canónica (relativa a la raíz) y copias que deben coincidir con ella.
const SHARED_FILES = [
  {
    canonical: 'suite/src/suite-contract.ts',
    copies: [
      'gmail/desktop/src/suite-contract.ts',
      'memento/desktop/src/suite-contract.ts',
      'codice/desktop/src/suite-contract.ts',
      'todo/desktop/src/suite-contract.ts',
      'contactos/desktop/src/suite-contract.ts',
    ],
  },
  {
    canonical: 'memento/desktop/src/app-lock.ts',
    copies: [
      'gmail/desktop/src/app-lock.ts',
      'codice/desktop/src/app-lock.ts',
      'todo/desktop/src/app-lock.ts',
      'contactos/desktop/src/app-lock.ts',
    ],
  },
];

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** Devuelve la lista de problemas encontrados (vacía si todas las copias coinciden). */
export function checkCopies(root = DEFAULT_ROOT) {
  const problems = [];
  for (const entry of SHARED_FILES) {
    let canonical;
    try {
      canonical = sha256(path.join(root, entry.canonical));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error; // EACCES y demás no son "falta": que se vean.
      problems.push(`falta la canónica ${entry.canonical}`);
      continue;
    }
    for (const copy of entry.copies) {
      let digest;
      try {
        digest = sha256(path.join(root, copy));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error; // EACCES y demás no son "falta": que se vean.
        problems.push(`falta ${copy}: copia ${entry.canonical} ahí`);
        continue;
      }
      if (digest !== canonical) {
        problems.push(`copia ${entry.canonical} sobre ${copy}`);
      }
    }
  }
  return problems;
}

const invoked = process.argv[1] !== undefined
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invoked) {
  const problems = checkCopies(process.argv[2]);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log('copias idénticas');
}
