// Cambia en los ajustes de Codice las carpetas de vault que se movieron al restaurar una copia.
// La app no está arrancada: solo se lee y escribe `settings.json` de `dataDir`.

import { join, resolve } from 'node:path';
import type { FolderMove } from '../suite-contract.ts';
import { SettingsStore } from './settings-store.ts';

function sameFolder(a: string, b: string): boolean {
  const left = resolve(a);
  const right = resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** Aplica `moves` a `recentVaults`; conserva el resto de ajustes y campos ajenos. */
export async function relocateCodiceFolders(dataDir: string, moves: readonly FolderMove[]): Promise<void> {
  if (moves.length === 0) return;
  const store = new SettingsStore(join(dataDir, 'settings.json'));
  const settings = await store.load();
  let changed = false;
  const recentVaults = settings.recentVaults.map((ref) => {
    if (ref.folder === null) return ref;
    const move = moves.find((candidate) => sameFolder(ref.folder!, candidate.from));
    if (move === undefined) return ref;
    changed = true;
    return { ...ref, folder: move.to };
  });
  if (!changed) return;
  await store.save({ ...settings, recentVaults });
}
