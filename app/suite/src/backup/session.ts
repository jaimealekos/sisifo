// Copia y restauración pedidas desde Opciones: diálogos, una operación a la vez y reinicio. Sin
// Electron: los diálogos y el reinicio se pasan.

import { t } from '../i18n/index.ts';
import type { BackupOutcome, BackupProgress, RestoreChoice, RestorePreview } from '../suite-preload.ts';
import { BackupError } from './collect.ts';
import { createBackup } from './create.ts';
import type { CreateBackupOptions } from './create.ts';
import { dateStamp } from './layout.ts';
import { inspectBackup, prepareRestore } from './restore.ts';
import type { RestoreEnvironment } from './restore.ts';

/** Separación mínima entre avisos de progreso: con miles de ficheros saturarían la barra. */
const PROGRESS_INTERVAL_MS = 100;

export interface BackupSessionDeps extends RestoreEnvironment {
  suiteVersion: string;
  /** false: esta sesión no tiene datos propios que copiar (demostración o desarrollo). */
  available: boolean;
  workFolders(): Promise<CreateBackupOptions['workFolders']>;
  /** Vuelca a disco lo que las apps y la suite tengan sin guardar; devuelve las apps que no contestan. */
  flush(): Promise<string[]>;
  /** Fichero de destino, o null si se cancela. */
  askTarget(suggestedName: string): Promise<string | null>;
  askSource(): Promise<string | null>;
  onProgress(progress: BackupProgress): void;
  /** Avisa en un diálogo de que no se restauró: con las apps paradas, después se reinicia. */
  showFailure(message: string): Promise<void>;
  restart(): Promise<void>;
  log(message: string): void;
}

export interface BackupSession {
  create(includeSecrets: boolean): Promise<BackupOutcome>;
  cancel(): void;
  choose(): Promise<RestoreChoice>;
  /** Restaura la última copia elegida y reinicia; devuelve el mensaje si falla. */
  restore(): Promise<string>;
}

export function createBackupSession(deps: BackupSessionDeps): BackupSession {
  let busy = false;
  let abort: AbortController | null = null;
  let chosen: RestorePreview | null = null;

  const message = (error: unknown): string => {
    deps.log(`Copia de seguridad: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    return error instanceof Error ? error.message : String(error);
  };

  /** Una sola operación a la vez: copiar mientras se restaura mezclaría datos. */
  const exclusive = async <T>(task: () => Promise<T>, failed: (reason: string) => T): Promise<T> => {
    if (!deps.available) return failed(t('Las copias no están disponibles en esta sesión.'));
    if (busy) return failed(t('Ya hay una copia o una restauración en marcha.'));
    busy = true;
    try {
      return await task();
    } catch (error) {
      return failed(message(error));
    } finally {
      busy = false;
    }
  };

  const throttledProgress = (): ((progress: BackupProgress) => void) => {
    let last = Number.NEGATIVE_INFINITY;
    return (progress) => {
      const now = deps.now();
      if (progress.files < progress.totalFiles && now - last < PROGRESS_INTERVAL_MS) return;
      last = now;
      deps.onProgress(progress);
    };
  };

  return {
    create: (includeSecrets) =>
      exclusive<BackupOutcome>(
        async () => {
          const target = await deps.askTarget(`Sisifo ${dateStamp(deps.now())}.zip`);
          if (target === null) return { status: 'cancelled' };
          abort = new AbortController();
          try {
            const silent = await deps.flush();
            const outcome = await createBackup({
              target,
              dataRoot: deps.dataRoot,
              workFolders: await deps.workFolders(),
              includeSecrets,
              suiteVersion: deps.suiteVersion,
              now: deps.now,
              onProgress: throttledProgress(),
              signal: abort.signal,
            });
            if (outcome.status !== 'done') return outcome;
            const unsaved = silent.map((app) => t('{app}: puede faltar lo último que escribiste', { app }));
            return { ...outcome, skipped: [...unsaved, ...outcome.skipped] };
          } finally {
            abort = null;
          }
        },
        (reason) => ({ status: 'error', message: reason }),
      ),

    cancel: () => abort?.abort(),

    choose: () =>
      exclusive<RestoreChoice>(
        async () => {
          chosen = null;
          const file = await deps.askSource();
          if (file === null) return { status: 'cancelled' };
          chosen = await inspectBackup(file, deps);
          return { status: 'ready', preview: chosen };
        },
        (reason) => ({ status: 'error', message: reason }),
      ),

    restore: () =>
      exclusive<string>(
        async () => {
          if (chosen === null) throw new BackupError(t('Elige antes la copia que quieres restaurar.'));
          let stopping = false;
          const stopApps = async (): Promise<void> => {
            stopping = true;
            await deps.stopApps();
          };
          try {
            await prepareRestore(chosen, { ...deps, stopApps });
          } catch (error) {
            if (!stopping) throw error;
            await deps.showFailure(message(error));
          }
          await deps.restart();
          return '';
        },
        (reason) => reason,
      ),
  };
}
