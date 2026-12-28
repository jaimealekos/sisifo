// Servicios del proceso principal de To-do: ajustes, carpeta elegida, lectura, escritura y
// vigilancia de `<carpeta>/tareas.md`, y fechas de edad en `<dataDir>/ages.json`.
// Interpreta el Markdown con `@todo/core`; no importa `electron`: se prueba con Node a secas.

import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { TodoSettings, TodoState } from '@todo/app/platform';
import { localDate, parseLists, updateAges } from '@todo/core';
import type { ImportResult } from '@todo/core';
import { t } from '../i18n/index.ts';
import { AGES_FILE, AgesStore, sameAges } from './ages-store.ts';
import type { AgesFile } from './ages-store.ts';
import { parseImportFiles, readImportFiles } from './import.ts';
import { SettingsStore, normalizeSettings } from './settings-store.ts';
import type { TodoData, TodoWindow } from './settings-store.ts';
import { TASKS_FILE, checkFolder, readTasks, watchTasks, writeTasks } from './tasks-file.ts';

/** Filtro del diálogo nativo de apertura de ficheros. */
export interface DialogFileFilter {
  name: string;
  extensions: readonly string[];
}

/** Opciones del diálogo nativo de apertura. */
export interface FolderDialogOptions {
  title: string;
  properties: readonly ('openDirectory' | 'createDirectory' | 'openFile' | 'multiSelections')[];
  filters?: readonly DialogFileFilter[];
}

/** Resultado del diálogo nativo de elección de carpeta. */
export interface FolderDialogResult {
  canceled: boolean;
  filePaths: string[];
}

/** Diálogo nativo inyectado por `module.ts`; evita depender de Electron aquí. */
export type ShowOpenDialog = (win: unknown, options: FolderDialogOptions) => Promise<FolderDialogResult>;

/** Servicios del sistema que inyecta `module.ts` para no depender de Electron aquí. */
export interface HostEnv {
  dataDir: string;
  /** true dentro de Sísifo. */
  embedded: boolean;
  appVersion: string;
  setLoginItem(openAtLogin: boolean): void;
  showOpenDialog: ShowOpenDialog;
}

function pickFolderOptions(): FolderDialogOptions {
  return {
    title: t('Elegir carpeta de tareas'),
    properties: ['openDirectory', 'createDirectory'],
  };
}

function pickImportOptions(): FolderDialogOptions {
  return {
    title: t('Elegir ficheros para importar tareas'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: t('Tareas de Todoist o Google Tasks'), extensions: ['csv', 'json', 'zip'] },
      { name: t('Todos los ficheros'), extensions: ['*'] },
    ],
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Servicios del proceso principal: ajustes, carpeta, fichero de tareas y vigilancia. */
export class TodoHost {
  readonly #env: HostEnv;
  #data: TodoData;
  readonly #store: SettingsStore;
  readonly #agesStore: AgesStore;
  #persistedAges: AgesFile | null;
  #ages: Record<string, string>;
  #remembered: Record<string, string> = {};
  #agesFolder: string | null;
  #markdown: string | null = null;
  #watched: string | null = null;
  #stopWatch: (() => void) | null = null;
  #saveFailed = false;
  readonly #fileChanged = new Set<(markdown: string) => void>();
  readonly #saveState = new Set<(failed: boolean) => void>();

  private constructor(
    env: HostEnv,
    data: TodoData,
    store: SettingsStore,
    agesStore: AgesStore,
    persistedAges: AgesFile | null,
  ) {
    this.#env = env;
    this.#data = data;
    this.#store = store;
    this.#agesStore = agesStore;
    this.#persistedAges = persistedAges;
    this.#agesFolder = data.folder;
    this.#ages =
      data.folder !== null && persistedAges !== null && persistedAges.folder === data.folder
        ? { ...persistedAges.since }
        : {};
  }

  static async create(env: HostEnv): Promise<TodoHost> {
    await mkdir(env.dataDir, { recursive: true });
    const store = new SettingsStore(join(env.dataDir, 'settings.json'));
    const data = await store.load();
    const agesStore = new AgesStore(join(env.dataDir, AGES_FILE));
    const persistedAges = await agesStore.load();
    return new TodoHost(env, data, store, agesStore, persistedAges);
  }

  /** Avisos de cambio externo del fichero, con el contenido nuevo. */
  onFileChanged(cb: (markdown: string) => void): () => void {
    this.#fileChanged.add(cb);
    return () => {
      this.#fileChanged.delete(cb);
    };
  }

  /** Avisos de la insignia: true tras un guardado fallido, false al recuperarse. */
  onSaveState(cb: (failed: boolean) => void): () => void {
    this.#saveState.add(cb);
    return () => {
      this.#saveState.delete(cb);
    };
  }

  /** Fechas de inicio de las tareas pendientes de la carpeta actual. */
  async getAges(): Promise<Record<string, string>> {
    return { ...this.#ages };
  }

  async getState(): Promise<TodoState> {
    const folder = this.#data.folder;
    if (folder === null) {
      this.#stopWatching();
      this.#markdown = null;
      return this.#state(null, null);
    }
    const folderError = await checkFolder(folder);
    if (folderError !== null) {
      this.#stopWatching();
      this.#markdown = null;
      return this.#state(folderError, null);
    }
    try {
      const markdown = await this.#readAndWatch(folder);
      return this.#state(null, markdown);
    } catch (error) {
      console.error(`To-do: no se puede usar «${folder}»: ${messageOf(error)}`);
      this.#stopWatching();
      this.#markdown = null;
      return this.#state(this.#unusableFolder(folder, error), null);
    }
  }

  /** Markdown actual de `tareas.md`, o null si no hay carpeta utilizable. */
  getMarkdown(): string | null {
    return this.#markdown;
  }

  /** Cancela → null. Elegidos → ficheros leídos y analizados; aplazar la importación es del renderer. */
  async pickImport(win: unknown): Promise<ImportResult | null> {
    const result = await this.#env.showOpenDialog(win, pickImportOptions());
    if (result.canceled || result.filePaths.length === 0) return null;
    const files = await readImportFiles(result.filePaths);
    return parseImportFiles(files, () => randomUUID());
  }

  /** Cancela → null. Elegida → guarda, vigila la nueva y devuelve el estado. */
  async pickFolder(win: unknown): Promise<TodoState | null> {
    const result = await this.#env.showOpenDialog(win, pickFolderOptions());
    const folder = result.filePaths[0];
    if (result.canceled || folder === undefined) return null;
    const previous = this.#data.folder;
    this.#data.folder = folder;
    if (folder !== previous) this.#switchAgesFolder(folder);
    await this.#persist();
    try {
      const markdown = await this.#readAndWatch(folder);
      return this.#state(null, markdown);
    } catch (error) {
      console.error(`To-do: no se puede usar «${folder}»: ${messageOf(error)}`);
      this.#stopWatching();
      this.#markdown = null;
      return this.#state(this.#unusableFolder(folder, error), null);
    }
  }

  async saveTasks(markdown: string): Promise<void> {
    const folder = this.#data.folder;
    if (folder === null) throw new Error(t('No hay carpeta de tareas elegida.'));
    try {
      await writeTasks(folder, markdown);
    } catch (error) {
      this.#setSaveFailed(true);
      throw new Error(
        t('No se pudo guardar {file}: {reason}. Comprueba que la carpeta existe y se puede escribir.', {
          file: join(folder, TASKS_FILE),
          reason: messageOf(error),
        }),
      );
    }
    this.#markdown = markdown;
    this.#setSaveFailed(false);
    await this.#syncAges(markdown, folder);
  }

  async updateSettings(patch: Partial<TodoSettings>): Promise<TodoSettings> {
    const before = this.#data.settings;
    const next = normalizeSettings({ ...before, ...patch });
    this.#data.settings = next;
    if (next.startWithWindows !== before.startWithWindows) this.#env.setLoginItem(next.startWithWindows);
    await this.#persist();
    return next;
  }

  /** Guarda la geometría de la ventana dentro de `settings.json` (lo llama `module.ts`). */
  async saveWindowState(window: TodoWindow): Promise<void> {
    this.#data.window = window;
    await this.#persist();
  }

  /** Deja de vigilar. Idempotente. */
  async stop(): Promise<void> {
    this.#stopWatching();
  }

  // --- Vigilancia ------------------------------------------------------

  async #readAndWatch(folder: string): Promise<string> {
    const markdown = await readTasks(folder);
    this.#markdown = markdown;
    this.#startWatching(folder);
    await this.#syncAges(markdown, folder);
    return markdown;
  }

  #startWatching(folder: string): void {
    if (this.#watched === folder && this.#stopWatch !== null) return;
    this.#stopWatching();
    this.#watched = folder;
    this.#stopWatch = watchTasks(folder, () => {
      void this.#onWatch();
    });
  }

  #stopWatching(): void {
    this.#stopWatch?.();
    this.#stopWatch = null;
    this.#watched = null;
  }

  async #onWatch(): Promise<void> {
    const folder = this.#data.folder;
    if (folder === null) return;
    let markdown: string;
    try {
      markdown = await readTasks(folder);
    } catch (error) {
      console.error(`To-do: no se pudo leer «${join(folder, TASKS_FILE)}»: ${messageOf(error)}`);
      return;
    }
    if (markdown === this.#markdown) return;
    this.#markdown = markdown;
    await this.#syncAges(markdown, folder);
    for (const listener of [...this.#fileChanged]) listener(markdown);
  }

  #setSaveFailed(failed: boolean): void {
    if (this.#saveFailed === failed) return;
    this.#saveFailed = failed;
    for (const listener of [...this.#saveState]) listener(failed);
  }

  // --- Edad de las tareas ----------------------------------------------

  #switchAgesFolder(folder: string | null): void {
    this.#remembered = {};
    this.#agesFolder = folder;
    this.#ages =
      folder !== null && this.#persistedAges !== null && this.#persistedAges.folder === folder
        ? { ...this.#persistedAges.since }
        : {};
  }

  /** Interpreta el Markdown y guarda `ages.json` de forma atómica solo si cambió. */
  async #syncAges(markdown: string, folder: string): Promise<void> {
    if (this.#agesFolder !== folder) this.#switchAgesFolder(folder);
    const lists = parseLists(markdown, () => '');
    const input = { ...this.#remembered, ...this.#ages };
    const next = updateAges(input, lists, localDate(new Date()));
    for (const [text, date] of Object.entries(input)) {
      if (!Object.hasOwn(next, text)) this.#remembered[text] = date;
    }
    for (const text of Object.keys(next)) delete this.#remembered[text];
    this.#ages = next;
    if (this.#persistedAges !== null && sameAges(this.#persistedAges, folder, next)) return;
    // Se apunta antes de escribir: un cambio que llegue durante la escritura compara con esto.
    const previous = this.#persistedAges;
    const saving: AgesFile = { folder, since: { ...next } };
    this.#persistedAges = saving;
    try {
      await this.#agesStore.save(folder, next);
    } catch (error) {
      if (this.#persistedAges === saving) this.#persistedAges = previous;
      console.error(`No se pudo guardar ${AGES_FILE}: ${messageOf(error)}.`);
    }
  }

  // --- Utilidades ------------------------------------------------------

  #unusableFolder(folder: string, error: unknown): string {
    return t('No se puede usar «{folder}»: {reason}. Elige una carpeta en la que puedas escribir.', {
      folder,
      reason: messageOf(error),
    });
  }

  #state(folderError: string | null, markdown: string | null): TodoState {
    return {
      folder: this.#data.folder,
      folderError,
      markdown,
      settings: this.#data.settings,
      embedded: this.#env.embedded,
      appVersion: this.#env.appVersion,
    };
  }

  #persist(): Promise<void> {
    return this.#store.save(this.#data);
  }
}
