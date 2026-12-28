// Módulo de To-do: lógica del proceso principal según `AppModule` (docs/contrato-suite.md).
// No crea ventanas ni bandejas ni toca el ciclo de vida de Electron: eso es del anfitrión.

import { isAbsolute, join, relative } from 'node:path';
import type { BrowserWindow } from 'electron';
import { parseLists } from '@todo/core';
import { acquireAppLock } from './app-lock.ts';
import type { AppLock } from './app-lock.ts';
import { AGES_FILE, AgesStore } from './host/ages-store.ts';
import { TodoHost } from './host/host.ts';
import { SettingsStore } from './host/settings-store.ts';
import type { TodoWindow } from './host/settings-store.ts';
import { registerTodoIpc } from './module-ipc.ts';
import { t } from './i18n/index.ts';
import { loadElectronRuntime } from './module-electron.ts';
import type { ModuleRuntime } from './module-electron.ts';
import { seedDemoData } from './seed-demo.ts';
import type {
  AppContext,
  AppModule,
  AppStatus,
  FolderMove,
  SearchResult,
} from './suite-contract.ts';

const APP_NAME = 'To-do';
const NO_ERROR_STATUS: AppStatus = { badge: 'none', detail: '' };

function saveErrorStatus(): AppStatus {
  return { badge: 'error', detail: t('No se pudo guardar tareas.md') };
}

/** Lo que el anfitrión independiente necesita además del contrato de suite. */
export interface TodoModule extends AppModule {
  /** Texto del tooltip de la bandeja. */
  trayTooltip(): string;
  /** Guarda la geometría de la ventana en `settings.json`. */
  saveWindowState(win: BrowserWindow): Promise<void>;
}

function windowState(win: BrowserWindow): TodoWindow {
  const bounds = win.getNormalBounds();
  return { width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, maximized: win.isMaximized() };
}

interface SearchTarget {
  list: string;
  text: string;
  done: boolean;
}

function normalizeSearchText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function decodeSearchId(id: string): SearchTarget | null {
  let raw: unknown;
  try {
    raw = JSON.parse(id) as unknown;
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record['list'] !== 'string' || typeof record['text'] !== 'string') return null;
  return { list: record['list'], text: record['text'], done: record['done'] === true };
}

function relocatePath(path: string | null, moves: readonly FolderMove[]): string | null {
  if (path === null) return null;
  let current = path;
  for (const move of moves) {
    if (current === move.from) {
      current = move.to;
      continue;
    }
    const rest = relative(move.from, current);
    // Vacío: la misma carpeta escrita de otra forma (`F:/Notas/`).
    if (!rest.startsWith('..') && !isAbsolute(rest)) current = join(move.to, rest);
  }
  return current;
}

/** Construye el módulo con una carga de Electron inyectable (pruebas sin Electron). */
export function createTodoModuleWith(loadRuntime: () => Promise<ModuleRuntime>): TodoModule {
  let ctx: AppContext | null = null;
  let host: TodoHost | null = null;
  let lock: AppLock | null = null;
  let detachIpc: (() => void) | null = null;
  let detachFile: (() => void) | null = null;
  let detachSave: (() => void) | null = null;

  /** Quita los canales IPC y las suscripciones al host, si los hay. */
  function detachListeners(): void {
    detachIpc?.();
    detachIpc = null;
    detachFile?.();
    detachFile = null;
    detachSave?.();
    detachSave = null;
  }

  function persistWindowState(win: BrowserWindow): Promise<void> {
    if (host === null || win.isDestroyed()) return Promise.resolve();
    return host.saveWindowState(windowState(win)).catch((error: unknown) => {
      console.error('No se pudo guardar el estado de la ventana:', error);
    });
  }

  return {
    id: 'todo',
    schemes: [],
    trayEntries: [{ id: 'new-task', label: t('Nueva tarea') }],

    async workFolders(dataDir: string): Promise<string[]> {
      const data = await new SettingsStore(join(dataDir, 'settings.json')).load();
      return data.folder === null ? [] : [data.folder];
    },

    async backupFolders(dataDir: string): Promise<string[]> {
      const data = await new SettingsStore(join(dataDir, 'settings.json')).loadStrict();
      return data.folder === null ? [] : [data.folder];
    },

    async start(context: AppContext): Promise<void> {
      if (host !== null) return;
      const acquired = await acquireAppLock(context.dataDir, context.embedded ? 'Sisifo' : APP_NAME);
      lock = acquired;
      try {
        ctx = context;
        const runtime = await loadRuntime();
        const instance = await TodoHost.create({
          dataDir: context.dataDir,
          embedded: context.embedded,
          appVersion: runtime.appVersion,
          setLoginItem: context.setLoginItem,
          showOpenDialog: runtime.showOpenDialog,
        });
        host = instance;
        detachFile = instance.onFileChanged((markdown) => {
          context.webContents()?.send('todo:fileChanged', markdown);
        });
        detachSave = instance.onSaveState((failed) => {
          context.setStatus(failed ? saveErrorStatus() : NO_ERROR_STATUS);
        });
        detachIpc = registerTodoIpc({
          ipcMain: runtime.ipcMain,
          api: {
            getState: () => instance.getState(),
            pickFolder: () => instance.pickFolder(context.window()),
            saveTasks: (markdown) => instance.saveTasks(markdown),
            getAges: () => instance.getAges(),
            updateSettings: (patch) => instance.updateSettings(patch),
            pickImport: () => instance.pickImport(context.window()),
          },
          allowedSender: () => context.webContents(),
          windowAction: (action) => context.windowAction(action),
        });
        const state = await instance.getState();
        context.setLoginItem(state.settings.startWithWindows);
        context.setStatus(NO_ERROR_STATUS);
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
      if (id === 'new-task') {
        ctx?.showApp();
        ctx?.webContents()?.send('todo:command', 'new-task');
      } else {
        console.warn(`To-do: acción de bandeja desconocida «${id}».`);
      }
    },

    windowFocused(): void {},

    maximizedChanged(maximized: boolean): void {
      ctx?.webContents()?.send('todo:maximized', maximized);
    },

    async beforeQuit(): Promise<void> {
      const win = ctx?.window() ?? null;
      if (win !== null) await persistWindowState(win);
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

    async search(query: string, limit: number): Promise<SearchResult[]> {
      if (host === null || !Number.isFinite(limit) || limit <= 0) return [];
      const markdown = host.getMarkdown();
      if (markdown === null) return [];
      const needle = normalizeSearchText(query.trim());
      if (needle === '') return [];
      const max = Math.floor(limit);
      const results: SearchResult[] = [];
      for (const list of parseLists(markdown, () => '')) {
        for (const task of list.tasks) {
          if (!normalizeSearchText(task.text).includes(needle)) continue;
          const target: SearchTarget = { list: list.title, text: task.text, done: task.done };
          results.push({ id: JSON.stringify(target), title: task.text, detail: list.title });
          if (results.length >= max) return results;
        }
      }
      return results;
    },

    async openResult(id: string): Promise<void> {
      const target = decodeSearchId(id);
      if (target === null) {
        console.warn(`To-do: resultado de búsqueda desconocido «${id}».`);
        return;
      }
      ctx?.webContents()?.send('todo:openResult', {
        listTitle: target.list,
        text: target.text,
        done: target.done,
      });
    },

    async seedDemo(dataDir: string, now: number): Promise<void> {
      await seedDemoData(dataDir, now);
    },

    async relocateFolders(dataDir: string, moves: readonly FolderMove[]): Promise<void> {
      if (moves.length === 0) return;
      const settingsStore = new SettingsStore(join(dataDir, 'settings.json'));
      const data = await settingsStore.load();
      const folder = relocatePath(data.folder, moves);
      if (data.folder !== null && folder !== null && folder !== data.folder) {
        await settingsStore.save({ ...data, folder });
      }
      const agesStore = new AgesStore(join(dataDir, AGES_FILE));
      const ages = await agesStore.load();
      if (ages !== null && ages.folder !== null) {
        const moved = relocatePath(ages.folder, moves);
        if (moved !== null && moved !== ages.folder) await agesStore.save(moved, ages.since);
      }
    },

    trayTooltip(): string {
      return APP_NAME;
    },

    saveWindowState(win: BrowserWindow): Promise<void> {
      return persistWindowState(win);
    },
  };
}

/** Módulo según el contrato de suite (lo importa Sísifo). */
export function createTodoModule(): AppModule {
  return createTodoHost();
}

/** Módulo para el anfitrión independiente: mismo contrato más tooltip y guardado de ventana. */
export function createTodoHost(): TodoModule {
  return createTodoModuleWith(() => loadElectronRuntime());
}
