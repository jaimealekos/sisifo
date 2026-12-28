// Sección «Copia de seguridad» de Opciones: guardar una copia y restaurar otra.
// El progreso de la copia vive fuera del componente para que cerrar Opciones no la cancele
// y al volver se vea por dónde va.

import { useCallback, useId, useState, useSyncExternalStore } from 'react';
import { Button, locale } from '@suite/ui';
import type {
  BackupOutcome,
  BackupProgress,
  RestorePreview,
  SisifoBridge,
} from '../../src/suite-preload.ts';
import { useKeepFocus } from './use-keep-focus.ts';
import { t } from './i18n/index.ts';

export type BackupBridge = Pick<
  SisifoBridge,
  'createBackup' | 'cancelBackup' | 'onBackupProgress' | 'chooseRestore' | 'restore'
>;

export interface BackupSectionProps {
  bridge?: BackupBridge;
}

interface BackupSnapshot {
  running: boolean;
  progress: BackupProgress | null;
  outcome: BackupOutcome | null;
}

interface BackupStore {
  bridge: BackupBridge;
  snapshot: BackupSnapshot;
  listeners: Set<() => void>;
  unsubscribe: (() => void) | null;
}

const IDLE_SNAPSHOT: BackupSnapshot = { running: false, progress: null, outcome: null };
let backupStore: BackupStore | null = null;

function storeFor(bridge: BackupBridge): BackupStore {
  if (backupStore === null || backupStore.bridge !== bridge) {
    backupStore?.unsubscribe?.();
    backupStore = { bridge, snapshot: IDLE_SNAPSHOT, listeners: new Set(), unsubscribe: null };
  }
  return backupStore;
}

function emit(store: BackupStore): void {
  for (const listener of [...store.listeners]) listener();
}

function setSnapshot(store: BackupStore, snapshot: BackupSnapshot): void {
  store.snapshot = snapshot;
  emit(store);
}

function startBackup(store: BackupStore, includeSecrets: boolean): void {
  if (store.snapshot.running) return;
  store.unsubscribe?.();
  store.snapshot = { running: true, progress: null, outcome: null };
  emit(store);
  store.unsubscribe = store.bridge.onBackupProgress((progress) => {
    if (!store.snapshot.running) return;
    setSnapshot(store, { ...store.snapshot, progress });
  });
  const settle = (outcome: BackupOutcome): void => {
    store.unsubscribe?.();
    store.unsubscribe = null;
    setSnapshot(store, { running: false, progress: null, outcome });
  };
  void store.bridge.createBackup(includeSecrets).then(
    (outcome) => settle(outcome),
    (error: unknown) => {
      console.error('No se pudo hacer la copia:', error);
      settle({ status: 'error', message: t('No se pudo hacer la copia.') });
    },
  );
}

function useBackupSnapshot(bridge: BackupBridge | undefined): BackupSnapshot {
  const store = bridge === undefined ? null : storeFor(bridge);
  const subscribe = useCallback(
    (listener: () => void) => {
      if (store === null) return () => {};
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    [store],
  );
  const getSnapshot = useCallback(() => store?.snapshot ?? IDLE_SNAPSHOT, [store]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Fecha de la copia en el idioma en uso. */
export function formatBackupDate(ms: number): string {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale());
}

export function BackupSection({ bridge }: BackupSectionProps) {
  const checkboxId = useId();
  const keepFocus = useKeepFocus();
  const snapshot = useBackupSnapshot(bridge);
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const chooseRestore = (): void => {
    if (bridge === undefined || choosing || restoring) return;
    setChoosing(true);
    setRestoreError(null);
    setPreview(null);
    void bridge
      .chooseRestore()
      .then((choice) => {
        if (choice.status === 'ready') setPreview(choice.preview);
        else if (choice.status === 'error') setRestoreError(choice.message);
      })
      .catch((reason: unknown) => {
        console.error('No se pudo leer la copia:', reason);
        setRestoreError(t('No se pudo leer la copia.'));
      })
      .finally(() => setChoosing(false));
  };

  const confirmRestore = (): void => {
    if (bridge === undefined || preview === null || restoring) return;
    setRestoring(true);
    setRestoreError(null);
    void bridge
      .restore()
      .then((failure) => {
        if (failure !== '') setRestoreError(failure);
        else setRestoreError(t('No se pudo restaurar la copia.'));
      })
      .catch((reason: unknown) => {
        console.error('No se pudo restaurar la copia:', reason);
        setRestoreError(t('No se pudo restaurar la copia.'));
      })
      .finally(() => setRestoring(false));
  };

  const outcome = snapshot.outcome;

  return (
    <section {...keepFocus}>
      <h3 className="opt-section-title">{t('Copia de seguridad')}</h3>
      <div className="opt-group">
        <div className="opt-row">
          <span className="opt-text">
            <label className="opt-label" htmlFor={checkboxId}>
              {t('Incluir contraseñas')}
            </label>
            <span className="opt-desc">
              {includeSecrets
                ? t('Quien tenga este fichero podrá usarlas.')
                : t('Si no las incluyes, tendrás que volver a escribirlas al restaurar.')}
            </span>
          </span>
          <input
            id={checkboxId}
            type="checkbox"
            className="opt-check"
            checked={includeSecrets}
            onChange={(event) => setIncludeSecrets(event.target.checked)}
          />
        </div>
        <div className="opt-row">
          <div className="opt-actions backup-actions">
            <Button
              variant="secondary"
              disabled={bridge === undefined || snapshot.running || choosing || restoring}
              onClick={() => {
                if (bridge !== undefined) startBackup(storeFor(bridge), includeSecrets);
              }}
            >
              {t('Guardar copia…')}
            </Button>
            <Button
              variant="secondary"
              loading={choosing}
              loadingText={t('Leyendo la copia…')}
              disabled={bridge === undefined || snapshot.running || restoring}
              onClick={chooseRestore}
            >
              {t('Restaurar…')}
            </Button>
          </div>
        </div>
        {snapshot.running ? (
          <div className="backup-progress">
            <p className="backup-progress-text" role="status">
              {snapshot.progress === null
                ? t('Preparando la copia…')
                : t('Copiando {files} de {totalFiles}…', {
                    files: snapshot.progress.files,
                    totalFiles: snapshot.progress.totalFiles,
                  })}
            </p>
            <progress
              className="backup-progress-bar"
              value={snapshot.progress?.files ?? 0}
              max={Math.max(1, snapshot.progress?.totalFiles ?? 1)}
              aria-label={t('Progreso de la copia')}
            />
            <div className="opt-actions">
              <Button variant="secondary" onClick={() => bridge?.cancelBackup()}>
                {t('Cancelar')}
              </Button>
            </div>
          </div>
        ) : null}
        {!snapshot.running && outcome !== null ? (
          outcome.status === 'done' ? (
            <div className="backup-result" role="status">
              <p className="backup-result-path">{t('Copia guardada en {file}', { file: outcome.file })}</p>
              {outcome.skipped.length > 0 ? (
                <div className="backup-skipped">
                  <p>{t('No se pudo copiar todo:')}</p>
                  <ul>
                    {outcome.skipped.map((file) => (
                      <li key={file} title={file}>
                        {file}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : outcome.status === 'cancelled' ? (
            <p className="backup-result" role="status">
              {t('Copia cancelada.')}
            </p>
          ) : (
            <p className="backup-error" role="alert">
              {outcome.message}
            </p>
          )
        ) : null}
      </div>
      {restoreError !== null ? (
        <p className="backup-error" role="alert">
          {restoreError}
        </p>
      ) : null}
      {preview !== null ? (
        <div className="backup-preview" role="region" aria-label={t('Restaurar copia')}>
          <dl className="backup-facts">
            <dt>{t('Fecha')}</dt>
            <dd>{formatBackupDate(preview.createdAt)}</dd>
            <dt>{t('Apps')}</dt>
            <dd>{preview.appNames.length > 0 ? preview.appNames.join(', ') : t('Ninguna')}</dd>
            <dt>{t('Carpetas')}</dt>
            <dd>
              {preview.folders.length > 0 ? (
                <ul className="backup-folders">
                  {preview.folders.map((folder) => (
                    <li key={folder} title={folder}>
                      {folder}
                    </li>
                  ))}
                </ul>
              ) : (
                t('Ninguna')
              )}
            </dd>
          </dl>
          <p className="backup-warning">
            {t('Se sustituirá lo que hay ahora. Lo actual se guarda en {carpeta}', {
              carpeta: preview.previousDataDir,
            })}
          </p>
          <div className="opt-actions">
            <Button
              variant="secondary"
              disabled={restoring}
              onClick={() => {
                setPreview(null);
                setRestoreError(null);
              }}
            >
              {t('Cancelar')}
            </Button>
            <Button
              variant="danger"
              loading={restoring}
              loadingText={t('Restaurando…')}
              disabled={bridge === undefined}
              onClick={confirmRestore}
            >
              {t('Restaurar y reiniciar')}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
