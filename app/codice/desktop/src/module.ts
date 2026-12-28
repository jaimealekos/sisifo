// Módulo de Codice: estado del proceso principal e implementación de `AppModule`.
// No conoce `electron` (solo tipos): recibe los puertos y el `AppContext` del anfitrión,
// que es quien registra el esquema, crea la ventana y decide cuándo salir.

import { join } from 'node:path';
import type { WebContents } from 'electron';
import { acquireAppLock } from './app-lock.ts';
import type { AppLock } from './app-lock.ts';
import { searchNotes } from './host/note-search.ts';
import { relocateCodiceFolders } from './host/relocate-folders.ts';
import { createResumeSync } from './host/resume-sync.ts';
import { storeFor } from './host/settings-store.ts';
import type { SettingsStore } from './host/settings-store.ts';
import type { VaultSession } from './host/vault-session.ts';
import type { VaultEvent, VaultRef } from '../../app/src/platform.ts';
import { parseConflictCopy } from '../../app/src/documents/conflicts.ts';
import { PROTOCOL, registerProtocol } from './module-protocol.ts';
import type { CodiceHooks, CodiceState } from './module-ipc.ts';
import { registerIpc } from './module-ipc.ts';
import { loadElectronPorts } from './module-ports.ts';
import type { CodiceIpcEvent, CodicePorts } from './module-ports.ts';
import { seedDemoData } from './seed-demo.ts';
import type { AppContext, AppModule, FolderMove, SearchResult } from './suite-contract.ts';
import { t } from './i18n/index.ts';

/** Tope para esperar el ack del renderer antes de salir, en ms. */
const QUIT_TIMEOUT_MS = 3000;
/** Tope para cerrar las sesiones antes de salir, aunque alguna se atasque, en ms. */
const CLOSE_SESSIONS_TIMEOUT_MS = 10000;

/** Esquemas privilegiados de Codice; el anfitrión los registra antes de `app.whenReady()`. */
const SCHEMES: AppModule['schemes'] = [
  { scheme: PROTOCOL, privileges: { standard: true, secure: true, supportFetchAPI: true } },
];

/**
 * Crea el módulo de Codice. `ports` es opcional y solo para las pruebas: sin él,
 * `start` carga los puertos reales de Electron en caliente.
 */
export function createCodiceModule(ports?: CodicePorts): AppModule {
  const sessions = new Map<string, VaultSession>();
  const vaultRefs = new Map<string, VaultRef>();
  const knownFolders = new Set<string>();
  const openingVaults = new Map<string, Promise<void>>();
  /** Reanudación tras suspensión: resume/unlock-screen siempre; focus con un mínimo. */
  const resumeSync = createResumeSync(() => sessions.values());

  let ctx: AppContext | null = null;
  let activePorts: CodicePorts | null = null;
  let lock: AppLock | null = null;
  let cleanupIpc: (() => void) | null = null;
  let protocolActive = false;
  let shuttingDown = false;
  let stopped = false;
  /** Cada refresco de la insignia incrementa el contador; los resultados viejos se descartan. */
  let statusGeneration = 0;
  let activeVault: VaultSession | null = null;

  /** Pide a la interfaz que abra una nota (búsqueda de la suite). */
  const sendOpenNote = (path: string): void => {
    const context = ctx;
    if (context === null) return;
    context.showApp();
    try {
      context.webContents()?.send('app:open-note', path);
    } catch (error) {
      console.error('No se pudo pedir a la interfaz que abriera una nota:', error);
    }
  };

  const buildState = (settingsStore: SettingsStore): CodiceState => ({
    settingsStore,
    sessions,
    vaultRefs,
    knownFolders,
    openingVaults,
  });

  /** true si el vault tiene copias de conflicto en disco: su estado real, no una marca pegajosa. */
  const sessionHasConflict = async (session: VaultSession): Promise<boolean> => {
    const files = await session.list().catch((error) => {
      console.error('No se pudo listar el vault para calcular la insignia:', error);
      return null;
    });
    if (files === null) return false;
    for (const path of files.keys()) {
      if (parseConflictCopy(path) !== null) return true;
    }
    return false;
  };

  /** Recalcula la insignia del rail: conflictos, error, cambios sin subir o nada. */
  const refreshStatus = async (): Promise<void> => {
    const context = ctx;
    if (context === null) return;
    const generation = ++statusGeneration;
    const open = [...sessions.entries()];
    const conflicting = await Promise.all(open.map(([, session]) => sessionHasConflict(session)));
    if (generation !== statusGeneration) return;
    if (conflicting.some(Boolean)) {
      context.setStatus({ badge: 'conflict', detail: t('Hay conflictos sin resolver') });
      return;
    }
    if (open.some(([, session]) => session.syncStatus === 'error')) {
      context.setStatus({ badge: 'error', detail: t('La sincronización falló') });
      return;
    }
    const counts = await Promise.all(
      // Un cuaderno solo de este equipo no tiene adónde subir.
      open.filter(([, session]) => session.linked).map(([, session]) => session.pendingCount().catch(() => 0)),
    );
    if (generation !== statusGeneration) return;
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total > 0) {
      context.setStatus({ badge: 'pending', detail: t('{count} cambios sin subir', { count: total }) });
    }
    else context.setStatus({ badge: 'none', detail: '' });
  };

  const hooks: CodiceHooks = {
    onVaultEvent: (_localId, event: VaultEvent) => {
      if (event.type === 'conflict' || event.type === 'status') void refreshStatus();
    },
    onVaultsChanged: () => {
      // Se busca en el último vault abierto.
      activeVault = [...sessions.values()].at(-1) ?? null;
      void refreshStatus();
    },
  };

  /** Cierra las sesiones abiertas con un tope; idempotente. */
  /** Sesiones que siguen cerrándose, p. ej. con una sincronización a medias. */
  let closingSessions = 0;
  const closeSessions = async (): Promise<void> => {
    const closing = [...sessions.values()].map(async (session) => {
      closingSessions += 1;
      try {
        await session.close();
      } catch (error) {
        console.error('No se pudo cerrar una sesión de vault:', error);
      } finally {
        closingSessions -= 1;
      }
    });
    sessions.clear();
    vaultRefs.clear();
    activeVault = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        console.warn(`El cierre de las sesiones superó ${CLOSE_SESSIONS_TIMEOUT_MS} ms; se sale igualmente.`);
        resolve();
      }, CLOSE_SESSIONS_TIMEOUT_MS);
    });
    try {
      await Promise.race([Promise.all(closing), cap]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };

  /** Envía `app:before-quit` y espera el ack del remitente correcto, con tope; false si vence. */
  const waitForRendererAck = (ports_: CodicePorts, webContents: WebContents): Promise<boolean> =>
    new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (answered: boolean): void => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        ports_.ipcMain.removeListener('app:before-quit', onAck);
        resolve(answered);
      };
      const onAck = (event: CodiceIpcEvent): void => {
        // Solo el remitente de la vista de la app cierra: un evento ajeno no resuelve el ack.
        if (event.sender === webContents) finish(true);
      };
      timer = setTimeout(() => finish(false), QUIT_TIMEOUT_MS);
      ports_.ipcMain.on('app:before-quit', onAck);
      try {
        webContents.send('app:before-quit');
      } catch (error) {
        console.error('No se pudo avisar al renderer del cierre:', error);
        finish(false);
      }
    });

  return {
    id: 'codice',
    schemes: SCHEMES,
    trayEntries: [],

    async workFolders(dataDir: string): Promise<string[]> {
      // El vault que se reabrirá al arrancar (useVaultSession: el primero de los recientes).
      const settings = await storeFor(join(dataDir, 'settings.json')).load();
      if (!settings.reopenLastVault) return [];
      const folder = settings.recentVaults[0]?.folder ?? null;
      return folder === null || folder === '' ? [] : [folder];
    },

    async backupFolders(dataDir: string): Promise<string[]> {
      const settings = await storeFor(join(dataDir, 'settings.json')).loadStrict();
      return settings.recentVaults.flatMap((ref) => (ref.folder === null || ref.folder === '' ? [] : [ref.folder]));
    },

    async flush(): Promise<void> {
      const webContents = ctx?.webContents() ?? null;
      if (activePorts === null || webContents === null) return;
      // El mismo aviso que al salir: la interfaz guarda notas y pestañas, y contesta.
      if (!(await waitForRendererAck(activePorts, webContents))) {
        throw new Error('La interfaz de Codice no contestó a tiempo.'); // sin traducir
      }
    },

    async start(context: AppContext): Promise<void> {
      // Lo primero es el bloqueo: si está ocupado, no se registra nada.
      const acquired = await acquireAppLock(context.dataDir, context.embedded ? 'Sisifo' : 'Codice');
      let active: CodicePorts | null = null;
      try {
        active = ports ?? (await loadElectronPorts());
        ctx = context;
        lock = acquired;
        activePorts = active;

        const store = storeFor(join(context.dataDir, 'settings.json'));
        // Los vaults recientes al arrancar son carpetas conocidas; `settings:save` no las amplía.
        const settings = await store.load();
        for (const ref of settings.recentVaults) {
          if (ref.folder !== null && ref.folder !== '') knownFolders.add(ref.folder);
        }

        active.powerMonitor.on('resume', resumeSync.onResume);
        active.powerMonitor.on('unlock-screen', resumeSync.onUnlockScreen);
        registerProtocol(sessions, context);
        protocolActive = true;
        cleanupIpc = registerIpc(buildState(store), active, context, hooks);
        await refreshStatus();
      } catch (error) {
        // Si algo falla tras tomar el bloqueo, se suelta y se deshace lo registrado.
        if (active !== null) {
          active.powerMonitor.removeListener('resume', resumeSync.onResume);
          active.powerMonitor.removeListener('unlock-screen', resumeSync.onUnlockScreen);
        }
        if (cleanupIpc !== null) {
          cleanupIpc();
          cleanupIpc = null;
        }
        if (protocolActive) {
          protocolActive = false;
          try {
            context.session.protocol.unhandle(PROTOCOL);
          } catch (cleanupError) {
            console.error('No se pudo deshacer el protocolo de Codice tras un arranque fallido:', cleanupError);
          }
        }
        await acquired.release();
        lock = null;
        ctx = null;
        activePorts = null;
        throw error;
      }
    },

    command(id: string): void {
      console.warn(`Acción de bandeja desconocida en Codice: «${id}».`);
    },

    windowFocused(): void {
      resumeSync.onFocus();
    },

    maximizedChanged(maximized: boolean): void {
      ctx?.webContents()?.send('window:maximized', maximized);
    },

    async beforeQuit(): Promise<void> {
      if (shuttingDown) return;
      shuttingDown = true;
      const webContents = ctx?.webContents() ?? null;
      if (activePorts !== null && webContents !== null) await waitForRendererAck(activePorts, webContents);
      await closeSessions();
    },

    async stop(): Promise<void> {
      if (stopped) return;
      stopped = true;
      // Invalida cualquier refresco de la insignia en curso: sus resultados ya no valen.
      statusGeneration += 1;
      if (activePorts !== null) {
        activePorts.powerMonitor.removeListener('resume', resumeSync.onResume);
        activePorts.powerMonitor.removeListener('unlock-screen', resumeSync.onUnlockScreen);
      }
      await closeSessions();
      if (cleanupIpc !== null) {
        cleanupIpc();
        cleanupIpc = null;
      }
      if (protocolActive) {
        protocolActive = false;
        try {
          ctx?.session.protocol.unhandle(PROTOCOL);
        } catch (error) {
          console.error('No se pudo quitar el protocolo de Codice:', error);
        }
      }
      if (lock !== null) {
        await lock.release();
        lock = null;
      }
      // Quien vaya a mover las carpetas (restaurar una copia) tiene que saberlo.
      if (closingSessions > 0) throw new Error('Codice se ha parado con una sincronización sin terminar.'); // sin traducir
    },

    async search(query: string, limit: number): Promise<SearchResult[]> {
      const session = activeVault ?? [...sessions.values()].at(-1) ?? null;
      return searchNotes(session, query, limit);
    },

    async openResult(id: string): Promise<void> {
      if (id === '') {
        console.warn('Codice: resultado de búsqueda vacío.');
        return;
      }
      sendOpenNote(id);
    },

    async seedDemo(dataDir: string, now: number): Promise<void> {
      await seedDemoData(dataDir, now);
    },

    async relocateFolders(dataDir: string, moves: readonly FolderMove[]): Promise<void> {
      await relocateCodiceFolders(dataDir, moves);
    },
  };
}
