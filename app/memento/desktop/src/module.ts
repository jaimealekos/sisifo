// Módulo de Memento: lógica del proceso principal según `AppModule` (docs/contrato-suite.md).
// No crea ventanas ni bandejas ni toca el ciclo de vida de Electron: eso es del anfitrión.

import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { AppSnapshot, OccurrenceRef } from '@memento/core';
import type { Command } from '@memento/app/platform';
import { acquireAppLock } from './app-lock.ts';
import type { AppLock } from './app-lock.ts';
import { Host } from './host/host.ts';
import type { HostEnv } from './host/host.ts';
import { SettingsStore } from './host/settings-store.ts';
import type { MementoWindow } from './host/settings-store.ts';
import { registerMementoIpc } from './module-ipc.ts';
import type { ModuleIpcApi } from './module-ipc.ts';
import { loadElectronRuntime } from './module-electron.ts';
import type { ModuleRuntime } from './module-electron.ts';
import type { AppContext, AppModule, AppStatus, FolderMove, SearchResult } from './suite-contract.ts';
import { seedDemoData } from './seed-demo.ts';
import { t } from './i18n/index.ts';

const APP_NAME = 'Memento';

/** Lo que el anfitrión independiente necesita además del contrato de suite. */
export interface MementoModule extends AppModule {
  /** Texto del tooltip de la bandeja. */
  trayTooltip(): string;
  /** Guarda la geometría de la ventana en `settings.json`. */
  saveWindowState(win: BrowserWindow): Promise<void>;
}

/** Texto de un recordatorio; con Sísifo bloqueado con PIN, sin nada del evento. */
export function noticeText(notice: { title: string; body: string }, locked: boolean): { title: string; body: string } {
  return locked ? { title: t('Recordatorio'), body: '' } : { title: notice.title, body: notice.body };
}

/** Estado de la insignia a partir del snapshot: fallo, cambios en cola o nada. */
export function statusFor(snapshot: AppSnapshot): AppStatus {
  if (snapshot.sync.state === 'error') return { badge: 'error', detail: t('La última sincronización falló') };
  const pending = snapshot.sync.pending;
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

function windowState(win: BrowserWindow): MementoWindow {
  const bounds = win.getNormalBounds();
  return { width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, maximized: win.isMaximized() };
}

/** Decodifica el id de un resultado de búsqueda; null si no es un OccurrenceRef válido. */
function decodeOccurrenceId(id: string): OccurrenceRef | null {
  let raw: unknown;
  try {
    raw = JSON.parse(id) as unknown;
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record['calendarId'] !== 'string' || typeof record['href'] !== 'string') return null;
  const recurrenceId = record['recurrenceId'];
  if (recurrenceId !== null && typeof recurrenceId !== 'string') return null;
  return { calendarId: record['calendarId'], href: record['href'], recurrenceId };
}

/** Construye el módulo con una carga de Electron inyectable (pruebas sin Electron). */
export function createMementoModuleWith(loadRuntime: (context: AppContext) => Promise<ModuleRuntime>): MementoModule {
  let ctx: AppContext | null = null;
  let host: Host | null = null;
  let lock: AppLock | null = null;
  let latestSnapshot: AppSnapshot | null = null;
  let detachIpc: (() => void) | null = null;
  let detachTheme: (() => void) | null = null;
  let active = false;
  let rendererReady = false;
  let readyWaiters: Array<() => void> = [];
  let targetDoneWaiters: Array<() => void> = [];
  let targetQueue: Promise<void> = Promise.resolve();

  function waitRendererReady(): Promise<void> {
    if (!active || rendererReady) return Promise.resolve();
    return new Promise((resolve) => {
      readyWaiters.push(resolve);
    });
  }

  function markRendererReady(): void {
    rendererReady = true;
    // Si la página se recarga con un diálogo abierto, ese cierre ya no llegará.
    markTargetDone();
    for (const resolve of readyWaiters.splice(0)) resolve();
  }

  function waitTargetDone(): Promise<void> {
    return new Promise((resolve) => {
      targetDoneWaiters.push(resolve);
    });
  }

  function markTargetDone(): void {
    for (const resolve of targetDoneWaiters.splice(0)) resolve();
  }

  async function deliverOpenTarget(target: string): Promise<void> {
    if (host === null) throw new Error(t('Memento no está iniciado.'));
    const preview = await host.previewIcs(target);
    await waitRendererReady();
    const current = ctx;
    const wc = current?.webContents() ?? null;
    if (current === null || wc === null) return;
    const done = waitTargetDone();
    wc.send('memento:command', { type: 'open-target', preview } satisfies Command);
    await done;
  }

  /** Quita los canales IPC y el listener de tema registrados, si los hay. */
  function detachListeners(): void {
    detachIpc?.();
    detachIpc = null;
    detachTheme?.();
    detachTheme = null;
  }

  function sendSnapshot(snapshot: AppSnapshot): void {
    ctx?.webContents()?.send('memento:snapshot', snapshot);
  }

  function persistWindowState(win: BrowserWindow): Promise<void> {
    if (host === null || win.isDestroyed()) return Promise.resolve();
    return host.saveWindowState(windowState(win)).catch((error: unknown) => {
      console.error('No se pudo guardar el estado de la ventana:', error);
    });
  }

  function buildHostEnv(current: AppContext, runtime: ModuleRuntime): HostEnv {
    const icon = join(current.assetsDir, 'icon.ico');
    return {
      dataDir: current.dataDir,
      http: runtime.http,
      crypto: runtime.crypto,
      notify: (input) => runtime.notify({
        ...noticeText(input, current.locked?.() === true),
        icon: existsSync(icon) ? icon : null,
        silent: false,
        onClick: input.onClick,
      }),
      openExternal: (url) => runtime.openExternal(url),
      pickOpenIcs: () => runtime.pickOpenIcs(current.window()),
      pickSaveIcs: (name) => runtime.pickSaveIcs(current.window(), name),
      setLoginItem: current.setLoginItem,
      showWindow: current.showApp,
      sendCommand: (command) => current.webContents()?.send('memento:command', command),
      now: () => runtime.now(),
      timeZone: () => runtime.timeZone(),
      random: (bytes) => runtime.random(bytes),
    };
  }

  return {
    id: 'memento',
    schemes: [],
    trayEntries: [
      { id: 'new-event', label: t('Nuevo evento') },
      { id: 'sync', label: t('Sincronizar ahora') },
    ],

    // Memento solo usa su carpeta de datos (%APPDATA%) y el servidor CalDAV.
    async workFolders(): Promise<string[]> {
      return [];
    },

    // La carpeta de temas puede estar en cualquier sitio.
    async backupFolders(dataDir: string): Promise<string[]> {
      const { settings } = await new SettingsStore(join(dataDir, 'settings.json')).loadStrict();
      return settings.themesDir === null ? [] : [settings.themesDir];
    },

    async relocateFolders(dataDir: string, moves: readonly FolderMove[]): Promise<void> {
      const store = new SettingsStore(join(dataDir, 'settings.json'));
      const data = await store.load();
      const { themesDir } = data.settings;
      const move = moves.find((candidate) => themesDir !== null && relative(candidate.from, themesDir) === '');
      if (move !== undefined) await store.save({ ...data, settings: { ...data.settings, themesDir: move.to } });
    },

    async start(context: AppContext): Promise<void> {
      if (host !== null) return;
      rendererReady = false;
      readyWaiters = [];
      targetDoneWaiters = [];
      const acquired = await acquireAppLock(context.dataDir, context.embedded ? 'Sisifo' : 'Memento');
      lock = acquired;
      try {
        ctx = context;
        const runtime = await loadRuntime(context);
        const instance = await Host.create(buildHostEnv(context, runtime));
        host = instance;
        instance.onSnapshot((snapshot) => {
          latestSnapshot = snapshot;
          sendSnapshot(snapshot);
          context.setStatus(statusFor(snapshot));
        });
        detachTheme = runtime.onThemeUpdated(() => {
          if (latestSnapshot !== null) sendSnapshot(latestSnapshot);
        });
        const ipcApi: ModuleIpcApi = {
          ...instance.api,
          rendererReady: async () => {
            markRendererReady();
          },
          openTargetDone: async () => {
            markTargetDone();
          },
        };
        detachIpc = registerMementoIpc({
          ipcMain: runtime.ipcMain,
          api: ipcApi,
          allowedSender: () => context.webContents(),
          windowAction: (action) => context.windowAction(action),
        });
        const snapshot = await instance.api.getSnapshot();
        instance.start();
        context.setLoginItem(snapshot.settings.startWithWindows);
        context.setStatus(statusFor(snapshot));
        active = true;
      } catch (error) {
        active = false;
        detachListeners();
        ctx = null;
        lock = null;
        if (host !== null) {
          await host.stop().catch(() => {});
          host = null;
        }
        await acquired.release().catch(() => {});
        throw error;
      }
    },

    command(id: string): void {
      if (id === 'new-event') {
        ctx?.showApp();
        ctx?.webContents()?.send('memento:command', 'new-event');
      } else if (id === 'add-calendar') {
        ctx?.showApp();
        ctx?.webContents()?.send('memento:command', 'add-calendar');
      } else if (id === 'sync') {
        ctx?.webContents()?.send('memento:command', 'sync');
      } else {
        console.warn(`Memento: acción de bandeja desconocida «${id}».`);
      }
    },

    windowFocused(): void {
      host?.windowFocused();
    },

    maximizedChanged(maximized: boolean): void {
      ctx?.webContents()?.send('memento:maximized', maximized);
    },

    async beforeQuit(): Promise<void> {
      const win = ctx?.window() ?? null;
      if (win !== null) await persistWindowState(win);
    },

    async stop(): Promise<void> {
      active = false;
      rendererReady = false;
      detachListeners();
      if (host !== null) {
        await host.stop();
        host = null;
      }
      if (lock !== null) {
        await lock.release();
        lock = null;
      }
      ctx = null;
      for (const resolve of readyWaiters.splice(0)) resolve();
      for (const resolve of targetDoneWaiters.splice(0)) resolve();
    },

    async search(query: string, limit: number): Promise<SearchResult[]> {
      if (host === null || !Number.isFinite(limit) || limit <= 0) return [];
      return host.searchResults(query, Math.floor(limit));
    },

    async openResult(id: string): Promise<void> {
      const ref = decodeOccurrenceId(id);
      if (ref === null) {
        console.warn(`Memento: resultado de búsqueda desconocido «${id}».`);
        return;
      }
      ctx?.webContents()?.send('memento:command', { type: 'open-event', ref } satisfies Command);
    },

    async openTarget(target: string): Promise<void> {
      const run = targetQueue.then(
        () => deliverOpenTarget(target),
        () => deliverOpenTarget(target),
      );
      targetQueue = run.then(() => {}, () => {});
      return run;
    },

    async seedDemo(dataDir: string, now: number): Promise<void> {
      await seedDemoData(dataDir, now);
    },

    trayTooltip(): string {
      return host?.trayTooltip() ?? APP_NAME;
    },

    saveWindowState(win: BrowserWindow): Promise<void> {
      return persistWindowState(win);
    },
  };
}

/** Módulo según el contrato de suite (lo importa Sísifo). */
export function createMementoModule(): AppModule {
  return createMementoHost();
}

/** Módulo para el anfitrión independiente: mismo contrato más tooltip y guardado de ventana. */
export function createMementoHost(): MementoModule {
  return createMementoModuleWith((context) => loadElectronRuntime(context.dataDir));
}
