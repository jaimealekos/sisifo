// Fusión a tres bandas de texto plano por líneas, con resolución de conflictos por caracteres.

import { diff3Merge } from 'node-diff3';
import DiffMatchPatch from 'diff-match-patch';

export interface MergeResult {
  clean: boolean;
  text: string;
}

const BOM = '\uFEFF';

/** Quita el BOM inicial y normaliza CRLF a LF. */
function stripEol(s: string): string {
  return s.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

interface Hunk {
  start: number;
  end: number;
  text: string;
}

/** Convierte un diff de diff-match-patch en cambios sobre las coordenadas del texto base. */
function diffToHunks(diff: Array<[number, string]>): Hunk[] {
  const hunks: Hunk[] = [];
  let pos = 0;
  let i = 0;
  while (i < diff.length) {
    const entry = diff[i];
    if (entry === undefined) break;
    if (entry[0] === DiffMatchPatch.DIFF_EQUAL) {
      pos += entry[1].length;
      i += 1;
      continue;
    }
    const start = pos;
    let removed = 0;
    let inserted = '';
    while (i < diff.length) {
      const change = diff[i];
      if (change === undefined || change[0] === DiffMatchPatch.DIFF_EQUAL) break;
      if (change[0] === DiffMatchPatch.DIFF_DELETE) {
        removed += change[1].length;
        pos += change[1].length;
      } else {
        inserted += change[1];
      }
      i += 1;
    }
    hunks.push({ start, end: start + removed, text: inserted });
  }
  return hunks;
}

/** Dos cambios se pisan si sus rangos del base se solapan o si son inserciones en el mismo punto. */
function hunksConflict(local: Hunk[], remote: Hunk[]): boolean {
  for (const l of local) {
    for (const r of remote) {
      if (l.start === r.start && l.end === r.end && l.text === r.text) continue;
      const overlap = l.start < r.end && r.start < l.end;
      const sameInsertPoint = l.start === l.end && r.start === r.end && l.start === r.start;
      if (overlap || sameInsertPoint) return true;
    }
  }
  return false;
}

/** Aplica cambios que no se pisan; los idénticos repetidos se cuentan una sola vez. */
function applyHunks(base: string, hunks: Hunk[]): string {
  const sorted = [...hunks].sort((a, b) => a.start - b.start || a.end - b.end);
  let result = '';
  let cursor = 0;
  let previous: Hunk | undefined;
  for (const hunk of sorted) {
    if (
      previous !== undefined &&
      previous.start === hunk.start &&
      previous.end === hunk.end &&
      previous.text === hunk.text
    ) {
      continue;
    }
    result += base.slice(cursor, hunk.start) + hunk.text;
    cursor = hunk.end;
    previous = hunk;
  }
  return result + base.slice(cursor);
}

/**
 * Intenta resolver un bloque en conflicto con los cambios de cada lado sobre el base. Solo es
 * limpio si los cambios no se pisan; si se pisan (misma palabra o inserción distinta en el mismo
 * punto), el bloque queda en conflicto.
 */
function resolveBlock(dmp: DiffMatchPatch, base: string, local: string, remote: string): MergeResult {
  const localHunks = diffToHunks(dmp.diff_main(base, local));
  const remoteHunks = diffToHunks(dmp.diff_main(base, remote));
  if (hunksConflict(localHunks, remoteHunks)) return { clean: false, text: remote };
  return { clean: true, text: applyHunks(base, [...localHunks, ...remoteHunks]) };
}

/** Fusión a tres bandas de texto. Si clean = false, text = remote (el llamante crea la copia de conflicto). */
export function mergeText(base: string, local: string, remote: string): MergeResult {
  if (local === remote) return { clean: true, text: local };
  if (base === local) return { clean: true, text: remote };
  if (base === remote) return { clean: true, text: local };

  const hasBom = local.startsWith(BOM);
  const usesCrlf = local.includes('\r\n');

  const baseLines = stripEol(base).split('\n');
  const localLines = stripEol(local).split('\n');
  const remoteLines = stripEol(remote).split('\n');

  const dmp = new DiffMatchPatch();

  const merged: string[] = [];
  for (const region of diff3Merge<string>(localLines, baseLines, remoteLines)) {
    if (region.conflict !== undefined) {
      const { a, o, b } = region.conflict;
      const resolved = resolveBlock(dmp, o.join('\n'), a.join('\n'), b.join('\n'));
      if (!resolved.clean) return { clean: false, text: remote };
      merged.push(...resolved.text.split('\n'));
    } else if (region.ok !== undefined) {
      merged.push(...region.ok);
    }
  }

  let text = merged.join('\n');
  if (usesCrlf) text = text.replace(/\n/g, '\r\n');
  if (hasBom) text = BOM + text;
  return { clean: true, text };
}
