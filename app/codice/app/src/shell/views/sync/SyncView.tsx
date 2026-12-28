// Vista «Sincronización»: pestaña normal del área principal con la ruta reservada `:sync`
//. Datos de `syncFiles()` y `syncLog()`.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FileSyncKind, FileSyncState, SyncLogEntry } from '@codice/core';
import { useShell } from '../../AppState.ts';
import { ActivityStrip } from './ActivityStrip.tsx';
import { HealthHeader } from './HealthHeader.tsx';
import { ProportionBar } from './ProportionBar.tsx';
import {
  activityBuckets,
  countByKind,
  filterLog,
  groupByFolder,
  healthSummary,
  logToText,
  MAP_DENSE_THRESHOLD,
  newestFirst,
  type SyncLogFilter,
} from './sync-model.ts';
import { ExcludedList } from './ExcludedList.tsx';
import { SyncLogTable } from './SyncLogTable.tsx';
import { VaultMap } from './VaultMap.tsx';
import { t } from '../../../i18n/index.ts';

export { SYNC_VIEW_PATH, SYNC_VIEW_TITLE } from './sync-model.ts';

/** Los ficheros se refrescan como mucho cada 2 s; el registro se añade en local con los eventos 'log'. */
const FILES_REFRESH_MS = 2000;
const EXPORT_FILENAME = 'codice-sincronizacion.txt';

export function SyncView() {
  const shell = useShell();
  const [files, setFiles] = useState<FileSyncState[]>([]);
  const [entries, setEntries] = useState<SyncLogEntry[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<SyncLogFilter>('all');
  const [query, setQuery] = useState('');
  const [pathFilter, setPathFilter] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<FileSyncKind | null>(null);
  const lastFilesAtRef = useRef(0);
  const filesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Carga inicial y suscripción: 'status' refresca ficheros (con tope de 2 s), 'log' se añade en local.
  useEffect(() => {
    let cancelled = false;
    const loadFiles = async (): Promise<void> => {
      const next = await shell.host.syncFiles();
      if (cancelled) return;
      lastFilesAtRef.current = Date.now();
      setFiles(next);
    };
    const loadAll = async (): Promise<void> => {
      const [nextFiles, nextEntries] = await Promise.all([shell.host.syncFiles(), shell.host.syncLog()]);
      if (cancelled) return;
      lastFilesAtRef.current = Date.now();
      setFiles(nextFiles);
      setEntries(nextEntries);
      setNow(Date.now());
    };
    void loadAll();
    const scheduleFiles = (): void => {
      if (filesTimerRef.current !== null) return;
      const wait = Math.max(0, FILES_REFRESH_MS - (Date.now() - lastFilesAtRef.current));
      filesTimerRef.current = globalThis.setTimeout(() => {
        filesTimerRef.current = null;
        void loadFiles();
      }, wait);
    };
    const off = shell.host.on((event) => {
      if (event.type === 'log') {
        setEntries((previous) => [...previous, event.entry]);
        setNow(Date.now());
      } else if (event.type === 'status') {
        scheduleFiles();
      }
    });
    return () => {
      cancelled = true;
      off();
      if (filesTimerRef.current !== null) globalThis.clearTimeout(filesTimerRef.current);
    };
  }, [shell.host]);

  // Reloj para «hace …» y para el brillo de 60 s de las teselas.
  useEffect(() => {
    const id = globalThis.setInterval(() => setNow(Date.now()), 1000);
    return () => globalThis.clearInterval(id);
  }, []);

  const counts = useMemo(() => countByKind(files), [files]);
  const groups = useMemo(() => groupByFolder(files), [files]);
  const excluded = useMemo(
    () => files.filter((file) => file.kind === 'excluded').sort((a, b) => a.path.localeCompare(b.path)),
    [files],
  );
  const buckets = useMemo(() => activityBuckets(entries, now), [entries, now]);
  const health = useMemo(() => healthSummary(counts, shell.sync.status, lastDetail(entries)), [counts, shell.sync.status, entries]);

  // Si el estado filtrado desaparece, la leyenda vuelve a «sin filtro».
  useEffect(() => {
    if (kindFilter !== null && counts[kindFilter] === 0) setKindFilter(null);
  }, [counts, kindFilter]);

  const kindPaths = useMemo(
    () => (kindFilter === null ? null : new Set(files.filter((file) => file.kind === kindFilter).map((file) => file.path))),
    [files, kindFilter],
  );
  const visibleLog = useMemo(
    () =>
      newestFirst(
        filterLog(entries, { filter, query, path: pathFilter }).filter(
          (entry) => kindPaths === null || (entry.path !== undefined && kindPaths.has(entry.path)),
        ),
      ),
    [entries, filter, query, pathFilter, kindPaths],
  );

  const copyLog = (): void => {
    const text = logToText(entries, now);
    if (navigator.clipboard === undefined) {
      shell.notify(
        t('No se ha podido copiar el registro: el portapapeles no está disponible'),
        'error',
      );
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .catch(() => shell.notify(t('No se ha podido copiar el registro'), 'error'));
  };

  const exportLog = (): void => {
    const blob = new Blob([logToText(entries, now)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = EXPORT_FILENAME;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="sync-view">
      <div className="sync-scroll">
        <div className="sync-inner">
          <HealthHeader
            health={health}
            counts={counts}
            vault={shell.ref}
            serverUrl={shell.settings.serverUrl}
            lastCycleAt={shell.sync.lastCycleAt}
            now={now}
            onSyncNow={() => void shell.syncNow()}
            onRetryFailed={() => void shell.syncNow()}
          />
          <ProportionBar
            counts={counts}
            activeKind={kindFilter}
            onToggleKind={(kind) => setKindFilter((current) => (current === kind ? null : kind))}
          />
          <VaultMap
            groups={groups}
            activeKind={kindFilter}
            now={now}
            dense={files.length > MAP_DENSE_THRESHOLD}
            syncing={shell.sync.status === 'syncing'}
            folderIcons={shell.folders.icons}
            onOpenFile={(path) => shell.openPath(path, { newTab: true })}
            onFilterPath={(path) => {
              setPathFilter(path);
              setFilter('all');
            }}
          />
          <ExcludedList files={excluded} />
          <ActivityStrip buckets={buckets} />
          <SyncLogTable
            entries={visibleLog}
            filter={filter}
            onFilter={(next) => setFilter(next)}
            query={query}
            onQuery={setQuery}
            path={pathFilter}
            onClearPath={() => setPathFilter(null)}
            now={now}
            onCopy={copyLog}
            onExport={shell.platform.kind === 'desktop' ? exportLog : undefined}
          />
        </div>
      </div>
    </div>
  );
}

/** Último detalle no vacío del registro, para la cabecera de error. */
function lastDetail(entries: readonly SyncLogEntry[]): string | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const detail = entries[index]?.detail;
    if (detail !== undefined && detail !== '') return detail;
  }
  return undefined;
}
