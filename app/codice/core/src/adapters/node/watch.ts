// Vigilancia recursiva de la carpeta del vault sobre fs.watch.

import { watch } from 'node:fs';
import { checkPath, isSyncExcluded, toVaultPath } from '../../paths/paths.ts';

/** Agrupación de eventos de una misma ruta, en ms. */
const WATCH_DEBOUNCE_MS = 200;

/** Una carpeta excluida recibe un evento con su propia ruta (`.trash` al escribir dentro). */
function isIgnored(vaultPath: string): boolean {
  return isSyncExcluded(vaultPath) || isSyncExcluded(vaultPath + '/');
}

/**
 * Vigila la carpeta (fs.watch recursivo) y llama a onChange con la ruta de vault afectada,
 * agrupando eventos repetidos de la misma ruta en `debounceMs` (por defecto WATCH_DEBOUNCE_MS).
 * Ignora rutas con isSyncExcluded y las que no pasan checkPath. Devuelve la función que deja de vigilar.
 */
export function watchVault(
  root: string,
  onChange: (path: string) => void,
  debounceMs: number = WATCH_DEBOUNCE_MS,
): () => void {
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const watcher = watch(root, { recursive: true }, (_event, filename) => {
    if (filename === null) return;
    const vaultPath = toVaultPath(filename);
    if (checkPath(vaultPath) !== null) return;
    if (isIgnored(vaultPath)) return;
    const previous = pending.get(vaultPath);
    if (previous !== undefined) clearTimeout(previous);
    pending.set(
      vaultPath,
      setTimeout(() => {
        pending.delete(vaultPath);
        onChange(vaultPath);
      }, debounceMs),
    );
  });

  // El contrato no define callback de error: cerramos el watcher y avisamos, sin tumbar el proceso.
  watcher.on('error', (error) => {
    watcher.close();
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
    console.error(
      `La vigilancia del vault «${root}» se detuvo: ${error.message}. ` +
        'Reabre la aplicación para reanudarla.',
    );
  });

  return () => {
    watcher.close();
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
  };
}
