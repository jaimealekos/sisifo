import type { ContactFields, FieldName } from './model.ts';
import { changedFields } from './person.ts';

export interface Rebased {
  /** `latest` con los cambios del usuario aplicados encima. */
  fields: ContactFields;
  /** Campos que cambiaron los dos lados con resultados distintos. En `fields` va el valor del usuario. */
  clashes: FieldName[];
}

/**
 * Traslada a la versión más reciente (`latest`) lo que el usuario cambió entre `base` y `edited`.
 * Los grupos se funden como conjunto (altas y bajas), así que nunca chocan. Las demás listas, si
 * cambiaron en los dos lados (reordenar no cuenta), chocan, pero en `fields` tampoco se pierde lo que añadió el servidor.
 */
export function rebaseFields(base: ContactFields, edited: ContactFields, latest: ContactFields): Rebased {
  const fields = structuredClone(latest);
  const changedByServer = new Set(changedFields(base, latest));
  const stillDifferent = new Set(changedFields(latest, edited));
  const clashes: FieldName[] = [];
  for (const name of changedFields(base, edited)) {
    if (name === 'groups') {
      fields.groups = mergeList(base.groups, edited.groups, latest.groups);
      continue;
    }
    const [before, mine, theirs]: unknown[] = [base[name], edited[name], latest[name]];
    const isList = Array.isArray(before) && Array.isArray(mine) && Array.isArray(theirs);
    const clash = changedByServer.has(name) && stillDifferent.has(name) && !(isList && sameMembers(before, theirs));
    if (clash) clashes.push(name);
    const merged = clash && isList ? mergeList(before, mine, theirs) : mine;
    Object.assign(fields, { [name]: structuredClone(merged) });
  }
  return { fields, clashes };
}

/** `latest` sin lo que el usuario quitó y con lo que añadió. Editar un elemento es quitarlo y añadir otro. */
function mergeList<T>(base: T[], edited: T[], latest: T[]): T[] {
  const has = (list: T[], item: T): boolean => list.some((other) => sameItem(other, item));
  const kept = latest.filter((item) => !has(base, item) || has(edited, item));
  const added = edited.filter((item) => !has(base, item) && !has(kept, item));
  return [...kept, ...added];
}

function sameMembers(a: unknown[], b: unknown[]): boolean {
  const key = (list: unknown[]): string => JSON.stringify(list.map((item) => JSON.stringify(item)).sort());
  return key(a) === key(b);
}

function sameItem(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
