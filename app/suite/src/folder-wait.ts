// Espera a las carpetas de trabajo de cada app al arrancar Sísifo. Con el arranque de
// Windows, Sísifo puede abrirse antes de que estén montadas las unidades de red: la app
// no arranca hasta que sus carpetas responden, con reintentos al minuto y a los 3 minutos
// del arranque. Sin Electron: el acceso al disco y el reloj se inyectan.

import { stat } from 'node:fs/promises';

/** Reintentos automáticos, en ms desde el arranque de Sísifo: al minuto y a los 3 minutos. */
export const FOLDER_RETRY_SCHEDULE_MS: readonly number[] = [60_000, 180_000];

/** Tope de cada comprobación: una unidad de red colgada no debe bloquear el arranque. */
export const FOLDER_PROBE_TIMEOUT_MS = 10_000;

/** true si la carpeta existe y es un directorio; rechaza o devuelve false si no. */
export type FolderProbe = (folder: string) => Promise<boolean>;

export const statProbe: FolderProbe = async (folder) => (await stat(folder)).isDirectory();

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/** Carpetas de `folders` que no responden como directorio (en paralelo, con tope cada una). */
export async function findMissingFolders(
  folders: readonly string[],
  probe: FolderProbe = statProbe,
  timeoutMs: number = FOLDER_PROBE_TIMEOUT_MS,
): Promise<string[]> {
  const results = await Promise.all(
    folders.map((folder) =>
      withTimeout(
        probe(folder).catch(() => false),
        timeoutMs,
        false,
      ),
    ),
  );
  return folders.filter((_folder, index) => !results[index]);
}

/**
 * Próximo reintento automático (instante absoluto en ms) tras un fallo en `now`:
 * el primer punto del calendario posterior a `now`; null si ya no quedan.
 */
export function nextRetryAt(
  launchedAt: number,
  now: number,
  schedule: readonly number[] = FOLDER_RETRY_SCHEDULE_MS,
): number | null {
  for (const offset of schedule) {
    const at = launchedAt + offset;
    if (at > now) return at;
  }
  return null;
}
