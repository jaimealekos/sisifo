// Copias de conflicto y bloques para la pantalla de resolución.

import { splitPath } from '@codice/core';
import { t } from '../i18n/index.ts';

/** Patrón del nombre de una copia de conflicto (formato de conflictCopyPath de core-merge). */
const CONFLICT_NAME = /^(.*) \(conflicto (.+) (\d{4}-\d{2}-\d{2} \d{4})( \d+)?\)(\.[^./]+)?$/;

/** Copia de conflicto detectada por su nombre. */
export interface ConflictCopy {
  /** Ruta de la copia. */
  path: string;
  /** Ruta del original que le corresponde. */
  originalPath: string;
  device: string;
  /** «AAAA-MM-DD HHmm» tal cual aparece en el nombre. */
  stamp: string;
}

/** null si el nombre no es de copia de conflicto. */
export function parseConflictCopy(path: string): ConflictCopy | null {
  const { dir, name } = splitPath(path);
  const match = CONFLICT_NAME.exec(name);
  if (match === null) return null;
  const base = match[1] ?? '';
  const device = match[2] ?? '';
  const stamp = match[3] ?? '';
  const extension = match[5] ?? '';
  const prefix = dir === '' ? '' : `${dir}/`;
  return { path, originalPath: `${prefix}${base}${extension}`, device, stamp };
}

export type ConflictBlock =
  | { kind: 'same'; lines: string[] }
  | { kind: 'differ'; mine: string[]; theirs: string[] };

/** Compara líneas ignorando el retorno de carro final (el estilo lo fija el dueño del texto). */
function sameContent(a: string | undefined, b: string | undefined): boolean {
  return stripCr(a) === stripCr(b);
}

function stripCr(line: string | undefined): string {
  return line === undefined ? '' : line.replace(/\r$/, '');
}

/** Bloques para la pantalla de resolución: líneas comunes y tramos distintos (diff por líneas, LCS). */
export function conflictBlocks(mine: string, theirs: string): ConflictBlock[] {
  const a = mine.split('\n');
  const b = theirs.split('\n');
  const n = a.length;
  const m = b.length;

  // dp[i][j] = longitud de la subsecuencia común más larga de a[i..] y b[j..].
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const below = dp[i + 1]!;
    for (let j = m - 1; j >= 0; j -= 1) {
      row[j] = sameContent(a[i], b[j]) ? below[j + 1]! + 1 : Math.max(below[j]!, row[j + 1]!);
    }
  }

  const blocks: ConflictBlock[] = [];
  let same: string[] = [];
  let mineLines: string[] = [];
  let theirsLines: string[] = [];
  let i = 0;
  let j = 0;

  const flushSame = (): void => {
    if (same.length > 0) {
      blocks.push({ kind: 'same', lines: same });
      same = [];
    }
  };
  const flushDiffer = (): void => {
    if (mineLines.length > 0 || theirsLines.length > 0) {
      blocks.push({ kind: 'differ', mine: mineLines, theirs: theirsLines });
      mineLines = [];
      theirsLines = [];
    }
  };

  while (i < n || j < m) {
    if (i < n && j < m && sameContent(a[i], b[j])) {
      flushDiffer();
      same.push(a[i]!);
      i += 1;
      j += 1;
      continue;
    }
    flushSame();
    if (j >= m || (i < n && dp[i + 1]![j]! >= dp[i]![j + 1]!)) {
      mineLines.push(a[i]!);
      i += 1;
    } else {
      theirsLines.push(b[j]!);
      j += 1;
    }
  }
  flushDiffer();
  flushSame();
  return blocks;
}

/** Une los bloques con la elección de cada tramo `differ` ('mine' | 'theirs'), en orden; lanza si faltan elecciones. Respeta el fin de línea de `mine`. */
export function combineBlocks(blocks: ConflictBlock[], choices: ('mine' | 'theirs')[]): string {
  const total = blocks.reduce((count, block) => (block.kind === 'differ' ? count + 1 : count), 0);
  if (choices.length < total) {
    throw new Error(
      t('Faltan {missing} elecciones para combinar los bloques.', { missing: total - choices.length }),
    );
  }
  const eol = detectEol(blocks);
  const lines: string[] = [];
  let index = 0;
  for (const block of blocks) {
    if (block.kind === 'same') {
      lines.push(...block.lines.map(stripEol));
      continue;
    }
    const choice = choices[index]!;
    index += 1;
    const chosen = choice === 'mine' ? block.mine : block.theirs;
    lines.push(...chosen.map(stripEol));
  }
  return lines.join('\n').replace(/\n/g, eol);
}

/** Quita el retorno de carro final de una línea para volver a unir con un EOL uniforme. */
function stripEol(line: string): string {
  return line.replace(/\r$/, '');
}

/** Fin de línea del texto `mine`, deducido de las líneas que conservan el suyo. */
function detectEol(blocks: ConflictBlock[]): string {
  for (const block of blocks) {
    const lines = block.kind === 'same' ? block.lines : block.mine;
    if (lines.some((line) => line.endsWith('\r'))) return '\r\n';
  }
  return '\n';
}
