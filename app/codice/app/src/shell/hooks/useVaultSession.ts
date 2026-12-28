// Sesión del vault: apertura, ajustes del dispositivo, estado de sincronización y oyentes
//. Gestiona las bajas de los oyentes al cambiar de vault.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FileStat, SyncStatus } from '@codice/core';
import { VaultUnavailableError } from '@codice/core';
import type { DeviceSettings, Platform, VaultHost, VaultRef } from '../../platform.ts';
import type { NoticeKind } from '../../components/index.ts';
import { DocumentStore } from '../../documents/index.ts';
import { VaultConfig, type FolderConfig } from '../../vault/index.ts';
import { resolveMode, type ThemeMode } from '../../theme/index.ts';
import type { WorkspaceAction, WorkspaceState } from '../../workspace/index.ts';
import { advanceProgress } from '../sync-progress.ts';
import { runSafely } from './safely.ts';
import { readWorkspace } from './useWorkspace.ts';
import { t } from '../../i18n/index.ts';

const ZOOM_MIN = 80;
const ZOOM_MAX = 200;
const ZOOM_STEP = 10;
const ZOOM_DEFAULT = 100;
/** El recuento de fallos por fichero se refresca como mucho cada 5 s tras eventos 'status'. */
const SYNC_FAILED_REFRESH_MS = 5000;

export interface SyncSummary {
  status: SyncStatus;
  pending: number;
  /** Ficheros con fallo por fichero según `syncFiles()`. */
  failed: number;
  blocked: string[];
  lastCycleAt: number | null;
  /** Avance del ciclo en curso; null fuera de `syncing`. */
  progress: { done: number; total: number } | null;
}

export interface UseVaultSessionDeps {
  platform: Platform;
  notify(message: string, kind?: NoticeKind): void;
  dispatch(action: WorkspaceAction): void;
  refreshFiles(): Promise<Map<string, FileStat>>;
  applyFileList(list: Map<string, FileStat>): void;
  setFolders(config: FolderConfig): void;
  setDocuments(store: DocumentStore | null): void;
  attachStore(store: DocumentStore): () => void;
  setWorkspace(state: WorkspaceState): void;
  markWorkspaceLoaded(): void;
  loadTheme(config: VaultConfig, name: string | null, mode: ThemeMode, notifyMissing: boolean): Promise<void>;
  reloadThemeInternal(): Promise<void>;
  applyMode(mode: DeviceSettings['colorMode']): void;
  setCurrentMode(mode: ThemeMode): void;
  hostRef: { current: VaultHost | null };
  configRef: { current: VaultConfig | null };
  settingsRef: { current: DeviceSettings | null };
}

export interface VaultSessionApi {
  settings: DeviceSettings | null;
  host: VaultHost | null;
  ref: VaultRef | null;
  config: VaultConfig | null;
  sync: SyncSummary;
  phase: 'loading' | 'welcome' | 'manager' | 'ready';
  missing: VaultRef | null;
  managerOpen: boolean;
  hostRef: { current: VaultHost | null };
  configRef: { current: VaultConfig | null };
  settingsRef: { current: DeviceSettings | null };
  openVault(target: VaultRef, baseSettings: DeviceSettings, providedHost?: VaultHost): Promise<void>;
  switchVault(target: VaultRef): Promise<void>;
  /** Cierra el vault actual y lo vuelve a abrir con `target` (p. ej. recién vinculado al servidor). */
  reopenVault(target: VaultRef): Promise<void>;
  /** Cierra el vault abierto y pasa a la ventana «Vaults»; al arrancar ya no se reabre solo. */
  closeVault(): Promise<void>;
  forgetVault(target: VaultRef): Promise<void>;
  applySettings(next: DeviceSettings): void;
  setColorMode(mode: DeviceSettings['colorMode']): void;
  setZoom(zoom: number): void;
  syncNow(): Promise<void>;
  confirmDeletes(): void;
  openManager(): void;
  closeManager(): void;
}

function prefersDark(): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function useVaultSession(deps: UseVaultSessionDeps): VaultSessionApi {
  const [settings, setSettings] = useState<DeviceSettings | null>(null);
  const [host, setHost] = useState<VaultHost | null>(null);
  const [ref, setRef] = useState<VaultRef | null>(null);
  const [config, setConfig] = useState<VaultConfig | null>(null);
  const [sync, setSync] = useState<SyncSummary>({ status: 'idle', pending: 0, failed: 0, blocked: [], lastCycleAt: null, progress: null });
  const [phase, setPhase] = useState<'loading' | 'welcome' | 'manager' | 'ready'>('loading');
  const [missing, setMissing] = useState<VaultRef | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);

  const hostRef = deps.hostRef;
  const configRef = deps.configRef;
  const settingsRef = deps.settingsRef;
  const unsubsRef = useRef<(() => void)[]>([]);
  const failedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFailedAtRef = useRef(0);

  const releaseListeners = useCallback(() => {
    for (const off of unsubsRef.current) off();
    unsubsRef.current = [];
    if (failedTimerRef.current !== null) {
      globalThis.clearTimeout(failedTimerRef.current);
      failedTimerRef.current = null;
    }
  }, []);

  useEffect(() => releaseListeners, [releaseListeners]);

  const refreshFailed = useCallback(() => {
    const host = hostRef.current;
    if (host === null) return;
    runSafely(
      host.syncFiles().then((files) => {
        lastFailedAtRef.current = Date.now();
        const failed = files.filter((file) => file.kind === 'failed').length;
        setSync((current) => (current.failed === failed ? current : { ...current, failed }));
      }),
      t('No se ha podido consultar el estado de sincronización'),
      deps.notify,
    );
  }, [deps, hostRef]);

  /** Refresco con tope de 5 s: si acaba de consultarse, programa uno diferido. */
  const scheduleFailed = useCallback(() => {
    if (failedTimerRef.current !== null) return;
    const wait = Math.max(0, SYNC_FAILED_REFRESH_MS - (Date.now() - lastFailedAtRef.current));
    failedTimerRef.current = globalThis.setTimeout(() => {
      failedTimerRef.current = null;
      refreshFailed();
    }, wait);
  }, [refreshFailed]);

  const applySettings = useCallback(
    (next: DeviceSettings) => {
      const previous = settingsRef.current;
      settingsRef.current = next;
      setSettings(next);
      document.documentElement.style.zoom = `${next.zoom}%`;
      runSafely(deps.platform.saveSettings(next), t('No se han podido guardar los ajustes'), deps.notify);
      if (previous === null || previous.colorMode !== next.colorMode) deps.applyMode(next.colorMode);
    },
    [deps],
  );

  const setColorMode = useCallback(
    (mode: DeviceSettings['colorMode']) => {
      const current = settingsRef.current;
      if (current === null) return;
      applySettings({ ...current, colorMode: mode });
    },
    [applySettings],
  );

  const setZoom = useCallback(
    (zoom: number) => {
      const current = settingsRef.current;
      if (current === null) return;
      const clamped = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(zoom / ZOOM_STEP) * ZOOM_STEP));
      applySettings({ ...current, zoom: clamped });
    },
    [applySettings],
  );

  const openVault = useCallback(
    async (target: VaultRef, baseSettings: DeviceSettings, providedHost?: VaultHost): Promise<void> => {
      const nextHost = providedHost ?? (await deps.platform.openVault(target));
      const nextConfig = new VaultConfig(nextHost);
      const store = new DocumentStore(nextHost);

      releaseListeners();
      if (!baseSettings.reopenLastVault) {
        baseSettings = { ...baseSettings, reopenLastVault: true };
        applySettings(baseSettings);
      }
      hostRef.current = nextHost;
      configRef.current = nextConfig;
      settingsRef.current = baseSettings;
      setHost(nextHost);
      setConfig(nextConfig);
      setRef(target);
      deps.setDocuments(store);

      const mode = resolveMode(baseSettings.colorMode, prefersDark());
      deps.setCurrentMode(mode);
      deps.applyMode(baseSettings.colorMode);

      const [folderConfig, fileList] = await Promise.all([nextConfig.loadFolders(), nextHost.list()]);
      deps.setFolders(folderConfig);
      deps.applyFileList(fileList);

      const ws = await readWorkspace(nextHost, baseSettings.deviceName);
      deps.setWorkspace(ws);

      const appearance = await nextConfig.loadAppearance();
      await deps.loadTheme(nextConfig, appearance.theme, mode, false);

      runSafely(
        nextHost.pendingCount().then((pending) => setSync((current) => ({ ...current, pending }))),
        t('No se ha podido consultar los cambios pendientes'),
        deps.notify,
      );
      setSync((current) => ({ ...current, status: nextHost.syncStatus }));
      refreshFailed();

      unsubsRef.current.push(deps.attachStore(store));
      unsubsRef.current.push(
        nextHost.on((event) => {
          if (event.type === 'status') {
            setSync((current) => ({
              ...current,
              status: event.status,
              lastCycleAt: event.status === 'idle' ? Date.now() : current.lastCycleAt,
              // El avance solo tiene sentido dentro de `syncing`.
              progress: event.status === 'syncing' ? current.progress : null,
            }));
            scheduleFailed();
          } else if (event.type === 'progress') {
            // Fuera de `syncing` el avance ya no tiene sentido; y nunca retrocede dentro del ciclo.
            setSync((current) =>
              current.status !== 'syncing'
                ? current
                : { ...current, progress: advanceProgress(current.progress, { done: event.done, total: event.total }) },
            );
          } else if (event.type === 'mass-delete') {
            setSync((current) => ({ ...current, status: 'blocked', blocked: event.paths }));
          } else if (event.type === 'file-changed' || event.type === 'external-change') {
            runSafely(deps.refreshFiles(), t('No se ha podido actualizar la lista de ficheros'), deps.notify);
            if (event.path.startsWith('.codice/themes/') || event.path === '.codice/appearance.json') {
              runSafely(deps.reloadThemeInternal(), t('No se ha podido recargar el tema'), deps.notify);
            }
          } else if (event.type === 'file-moved') {
            deps.dispatch({ type: 'file-moved', from: event.from, to: event.to });
            runSafely(deps.refreshFiles(), t('No se ha podido actualizar la lista de ficheros'), deps.notify);
          } else if (event.type === 'file-deleted') {
            deps.dispatch({ type: 'file-deleted', path: event.path });
            runSafely(deps.refreshFiles(), t('No se ha podido actualizar la lista de ficheros'), deps.notify);
          } else if (event.type === 'conflict') {
            runSafely(deps.refreshFiles(), t('No se ha podido actualizar la lista de ficheros'), deps.notify);
          } else if (event.type === 'error') {
            deps.notify(event.error.message, 'error');
          }
        }),
      );

      deps.markWorkspaceLoaded();
      setMissing(null);
      setManagerOpen(false);
      setPhase('ready');
    },
    [deps, releaseListeners, applySettings],
  );

  // Arranque: ajustes, modo y apertura del vault más reciente.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await deps.platform.loadSettings();
        if (cancelled) return;
        settingsRef.current = loaded;
        setSettings(loaded);
        document.documentElement.style.zoom = `${loaded.zoom}%`;
        deps.applyMode(loaded.colorMode);
        if (loaded.recentVaults.length === 0) {
          setPhase('welcome');
          return;
        }
        if (!loaded.reopenLastVault) {
          setManagerOpen(true);
          setPhase('manager');
          return;
        }
        const recent = loaded.recentVaults[0]!;
        try {
          await openVault(recent, loaded);
        } catch (error) {
          if (error instanceof VaultUnavailableError) {
            setMissing(recent);
            setManagerOpen(true);
            setPhase('manager');
          } else {
            deps.notify(error instanceof Error ? error.message : String(error), 'error');
            setPhase('welcome');
          }
        }
      } catch (error) {
        if (!cancelled) {
          deps.notify(error instanceof Error ? error.message : String(error), 'error');
          setPhase('welcome');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // Solo al montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchVault = useCallback(
    async (target: VaultRef) => {
      const current = settingsRef.current;
      if (current === null) return;
      try {
        await openVault(target, current);
        setManagerOpen(false);
        setMissing(null);
      } catch (error) {
        if (error instanceof VaultUnavailableError) {
          setMissing(target);
          setManagerOpen(true);
          setPhase('manager');
        } else {
          deps.notify(error instanceof Error ? error.message : String(error), 'error');
        }
      }
    },
    [deps, openVault],
  );

  const reopenVault = useCallback(
    async (target: VaultRef) => {
      const current = settingsRef.current;
      if (current === null) return;
      await hostRef.current?.close();
      await openVault(target, current);
    },
    [openVault],
  );

  const closeVault = useCallback(async () => {
    const current = settingsRef.current;
    const open = hostRef.current;
    if (current === null || open === null) return;
    try {
      await open.close();
    } catch (error) {
      deps.notify(error instanceof Error ? error.message : String(error), 'error');
      return;
    }
    releaseListeners();
    hostRef.current = null;
    configRef.current = null;
    setHost(null);
    setConfig(null);
    setRef(null);
    applySettings({ ...current, reopenLastVault: false });
    setManagerOpen(true);
    setPhase('manager');
  }, [deps, releaseListeners, applySettings]);

  const forgetVault = useCallback(
    async (target: VaultRef) => {
      const current = settingsRef.current;
      if (current === null) return;
      try {
        await deps.platform.forgetVault(target.localId);
        const next = {
          ...current,
          recentVaults: current.recentVaults.filter((known) => known.localId !== target.localId),
        };
        settingsRef.current = next;
        setSettings(next);
        setMissing((existing) => (existing?.localId === target.localId ? null : existing));
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [deps],
  );

  const syncNow = useCallback(async () => {
    const current = hostRef.current;
    if (current === null) return;
    try {
      await current.syncNow();
      setSync((state) => ({ ...state, pending: 0, lastCycleAt: Date.now() }));
    } catch (error) {
      deps.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  }, [deps]);

  const confirmDeletes = useCallback(() => {
    hostRef.current?.confirmDeletes();
    setSync((current) => ({ ...current, status: 'idle', blocked: [], progress: null }));
  }, []);

  const closeManager = useCallback(() => {
    setManagerOpen(false);
    setPhase((current) => (current === 'manager' ? 'welcome' : current));
  }, []);

  return {
    settings,
    host,
    ref,
    config,
    sync,
    phase,
    missing,
    managerOpen,
    hostRef,
    configRef,
    settingsRef,
    openVault,
    switchVault,
    reopenVault,
    closeVault,
    forgetVault,
    applySettings,
    setColorMode,
    setZoom,
    syncNow,
    confirmDeletes,
    openManager: () => setManagerOpen(true),
    closeManager,
  };
}
