// Módulo de Contactos: lógica del proceso principal según `AppModule` (docs/contrato-suite.md).
// No crea ventanas ni bandejas ni toca el ciclo de vida de Electron: eso es del anfitrión.

import type { Snapshot } from '@contactos/app/platform';
import { acquireAppLock } from './app-lock.ts';
import type { AppLock } from './app-lock.ts';
import { Host } from './host/host.ts';
import type { HostEnv } from './host/host.ts';
import { registerContactosIpc } from './module-ipc.ts';
import { loadElectronRuntime } from './module-electron.ts';
import type { ModuleRuntime } from './module-electron.ts';
import { seedDemoData } from './seed-demo.ts';
import type { AppContext, AppModule, AppStatus, SearchResult } from './suite-contract.ts';
import { t } from './i18n/index.ts';

const APP_NAME = 'Contactos';

/** Estado de la insignia: error de una cuenta, conflictos o cambios sin subir. */
export function statusFor(snapshot: Snapshot & { pendingCount?: number }): AppStatus {
  if (snapshot.accounts.some((account) => account.state === 'error' || account.state === 'needsAuth')) {
    return { badge: 'error', detail: t('Revisa tus cuentas') };
  }
  const conflicts = snapshot.conflicts.length;
  if (conflicts > 0) {
    return {
      badge: 'conflict',
      detail: conflicts === 1
        ? t('1 conflicto sin resolver')
        : t('{count} conflictos sin resolver', { count: conflicts }),
    };
  }
  const pending = snapshot.pendingCount ?? snapshot.contacts.filter((contact) => contact.pending !== null).length;
  if (pending > 0) {
    return {
      badge: 'pending',
      detail: pending === 1
        ? t('1 cambio sin subir')
        : t('{count} cambios sin subir', { count: pending }),
    };
  }
  return { badge: 'none', detail: '' };
}

/** Construye el módulo con una carga de Electron inyectable (pruebas sin Electron). */
export function createContactosModuleWith(
  loadRuntime: (context: AppContext) => Promise<ModuleRuntime>,
): AppModule {
  let ctx: AppContext | null = null;
  let host: Host | null = null;
  let lock: AppLock | null = null;
  let detachIpc: (() => void) | null = null;
  let detachSnapshot: (() => void) | null = null;

  function detachListeners(): void {
    detachIpc?.();
    detachIpc = null;
    detachSnapshot?.();
    detachSnapshot = null;
  }

  function buildHostEnv(current: AppContext, runtime: ModuleRuntime): HostEnv {
    return {
      dataDir: current.dataDir,
      http: runtime.http,
      crypto: runtime.crypto,
      openExternal: (url) => runtime.openExternal(url),
      pickOpenVcf: () => runtime.pickOpenVcf(current.window()),
      pickSaveVcf: (name) => runtime.pickSaveVcf(current.window(), name),
      now: () => runtime.now(),
      random: (bytes) => runtime.random(bytes),
      fetchPhoto: (url, signal) => runtime.fetchPhoto(url, signal),
    };
  }

  return {
    id: 'contactos',
    schemes: [],
    trayEntries: [{ id: 'new-contact', label: t('Nuevo contacto') }],

    async workFolders(): Promise<string[]> {
      return [];
    },

    async start(context: AppContext): Promise<void> {
      if (host !== null) return;
      const acquired = await acquireAppLock(context.dataDir, context.embedded ? 'Sisifo' : APP_NAME);
      lock = acquired;
      try {
        ctx = context;
        const runtime = await loadRuntime(context);
        const instance = await Host.create(buildHostEnv(context, runtime));
        host = instance;
        detachSnapshot = instance.onSnapshot((snapshot) => {
          context.webContents()?.send('contactos:snapshot', snapshot);
          context.setStatus(statusFor(snapshot));
        });
        detachIpc = registerContactosIpc({
          ipcMain: runtime.ipcMain,
          api: instance.api,
          allowedSender: () => context.webContents(),
          windowAction: (action) => context.windowAction(action),
        });
        const snapshot = await instance.api.getSnapshot();
        instance.start();
        context.setStatus(statusFor(snapshot));
      } catch (error) {
        detachListeners();
        ctx = null;
        lock = null;
        if (host !== null) {
          await host.stop().catch((stopError: unknown) => {
            console.error('No se pudo detener el host tras fallar el arranque:', stopError);
          });
          host = null;
        }
        await acquired.release().catch((releaseError: unknown) => {
          console.error('No se pudo soltar el bloqueo tras fallar el arranque:', releaseError);
        });
        throw error;
      }
    },

    command(id: string): void {
      if (
        id === 'new-contact'
        || id === 'add-account'
        || id === 'sync'
        || id === 'search'
      ) {
        if (id !== 'sync') ctx?.showApp();
        ctx?.webContents()?.send('contactos:command', id);
      } else {
        console.warn(`Contactos: acción de bandeja desconocida «${id}».`);
      }
    },

    windowFocused(): void {
      host?.windowFocused();
    },

    maximizedChanged(maximized: boolean): void {
      ctx?.webContents()?.send('contactos:maximized', maximized);
    },

    async beforeQuit(): Promise<void> {},

    async search(query: string, limit: number): Promise<SearchResult[]> {
      return host?.search(query, limit) ?? [];
    },

    async openResult(id: string): Promise<void> {
      host?.requestContact(id);
      ctx?.webContents()?.send('contactos:command', 'open');
    },

    async openTarget(target: string): Promise<void> {
      if (host === null) throw new Error(t('Contactos no está iniciado.'));
      await host.requestVcf(target);
      ctx?.webContents()?.send('contactos:command', 'open');
    },

    async seedDemo(dataDir: string, _now: number): Promise<void> {
      await seedDemoData(dataDir);
    },

    async stop(): Promise<void> {
      detachListeners();
      try {
        if (host !== null) await host.stop();
      } finally {
        host = null;
        if (lock !== null) {
          await lock.release();
          lock = null;
        }
        ctx = null;
      }
    },
  };
}

/** Módulo según el contrato de suite (lo importa Sísifo). */
export function createContactosModule(): AppModule {
  return createContactosModuleWith((context) => loadElectronRuntime(context.dataDir));
}
