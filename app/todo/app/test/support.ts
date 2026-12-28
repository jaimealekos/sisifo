// Factorías y `window.todo` falso en memoria para las pruebas de @todo/app.
import type { ImportResult, TodoList } from '@todo/core';
import type {
  CommandName,
  OpenResultTarget,
  TodoApi,
  TodoSettings,
  TodoState,
  WindowAction,
} from '../src/platform.ts';

export function settings(partial: Partial<TodoSettings> = {}): TodoSettings {
  return { startWithWindows: false, ...partial };
}

export function state(partial: Partial<TodoState> = {}): TodoState {
  return {
    folder: 'D:\\Tareas',
    folderError: null,
    markdown: '# Tareas\n',
    settings: settings(),
    embedded: false,
    appVersion: '1.0.0',
    ...partial,
  };
}

/** Markdown de dos listas con tareas, para las pruebas de columnas. */
export const TWO_LISTS_MD = '# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n';

export interface FakeApi {
  api: TodoApi;
  saveCalls: string[];
  settingsCalls: Partial<TodoSettings>[];
  windowCalls: WindowAction[];
  pickFolderCount: number;
  getStateCount: number;
  getAgesCount: number;
  pickImportCount: number;
  /** Fechas que devuelve `getAges`. */
  setAges(ages: Record<string, string>): void;
  /** Lo que devuelve `pickFolder`; `null` = cancelar. */
  setPickFolder(next: TodoState | null): void;
  /** Sustituye el estado que devolverá `getState` a partir de ahora. */
  setGetState(next: TodoState): void;
  /** El próximo `getState` falla con este mensaje. */
  setGetStateError(message: string): void;
  /** Con `true`, `getState` no termina hasta llamar a `releaseGetState`. */
  holdGetState(value: boolean): void;
  /** Resuelve la lectura de `getState` retenida más antigua. */
  releaseGetState(): void;
  /** Con `true`, `pickFolder` no termina hasta llamar a `releasePickFolder`. */
  holdPickFolder(value: boolean): void;
  /** Resuelve el diálogo de carpeta retenido más antiguo. */
  releasePickFolder(): void;
  /** El próximo `saveTasks` falla con este mensaje. */
  setSaveError(message: string): void;
  /** Con `true`, `saveTasks` no termina hasta llamar a `releaseSave`. */
  holdSaves(value: boolean): void;
  /** Guardados retenidos sin resolver. */
  heldSaveCount(): number;
  /** Resuelve el guardado retenido más antiguo; con mensaje, lo rechaza. */
  releaseSave(error?: string): void;
  /** Lo que devuelve `pickImport`; `null` = cancelar. */
  setPickImport(result: ImportResult | null): void;
  /** El próximo `pickImport` falla con este mensaje. */
  setPickImportError(message: string): void;
  emitFileChanged(markdown: string): void;
  emitCommand(command: CommandName): void;
  emitMaximized(maximized: boolean): void;
  emitOpenResult(target: OpenResultTarget): void;
}

/** Resultado de importación falso con las listas indicadas. */
export function importResult(lists: TodoList[], discarded = { dates: 0, notes: 0 }): ImportResult {
  const tasks = lists.reduce((total, list) => total + list.tasks.length, 0);
  return { lists, summary: { lists: lists.length, tasks, discarded } };
}

/** `window.todo` falso en memoria. */
export function makeApi(initial: TodoState): FakeApi {
  let current = initial;
  let ages: Record<string, string> = {};
  let pickImportResult: ImportResult | null = null;
  let pickImportError: string | null = null;
  let pickFolderResult: TodoState | null = null;
  let saveError: string | null = null;
  let getStateError: string | null = null;
  let hold = false;
  const held: Array<(error?: string) => void> = [];
  let holdGets = false;
  const heldGets: Array<() => void> = [];
  let holdPicks = false;
  const heldPicks: Array<() => void> = [];
  const fileChanged = new Set<(markdown: string) => void>();
  const commands = new Set<(command: CommandName) => void>();
  const maximized = new Set<(maximized: boolean) => void>();
  const openResultListeners = new Set<(target: OpenResultTarget) => void>();

  const fake: FakeApi = {
    api: null as unknown as TodoApi,
    saveCalls: [],
    settingsCalls: [],
    windowCalls: [],
    pickFolderCount: 0,
    getStateCount: 0,
    getAgesCount: 0,
    pickImportCount: 0,
    setAges(next) {
      ages = next;
    },
    setPickFolder(next) {
      pickFolderResult = next;
    },
    setGetState(next) {
      current = next;
    },
    setGetStateError(message) {
      getStateError = message;
    },
    holdGetState(value) {
      holdGets = value;
    },
    releaseGetState() {
      heldGets.shift()?.();
    },
    holdPickFolder(value) {
      holdPicks = value;
    },
    releasePickFolder() {
      heldPicks.shift()?.();
    },
    setSaveError(message) {
      saveError = message;
    },
    holdSaves(value) {
      hold = value;
    },
    heldSaveCount() {
      return held.length;
    },
    releaseSave(error) {
      held.shift()?.(error);
    },
    setPickImport(result) {
      pickImportResult = result;
    },
    setPickImportError(message) {
      pickImportError = message;
    },
    emitFileChanged(markdown) {
      for (const listener of fileChanged) listener(markdown);
    },
    emitCommand(command) {
      for (const listener of commands) listener(command);
    },
    emitMaximized(value) {
      for (const listener of maximized) listener(value);
    },
    emitOpenResult(target) {
      for (const listener of openResultListeners) listener(target);
    },
  };

  fake.api = {
    getState: async () => {
      fake.getStateCount += 1;
      if (holdGets) {
        await new Promise<void>((resolve) => {
          heldGets.push(resolve);
        });
      }
      if (getStateError !== null) {
        const message = getStateError;
        getStateError = null;
        throw new Error(message);
      }
      return current;
    },
    pickFolder: async () => {
      fake.pickFolderCount += 1;
      if (holdPicks) {
        await new Promise<void>((resolve) => {
          heldPicks.push(resolve);
        });
      }
      return pickFolderResult;
    },
    saveTasks: async (markdown) => {
      fake.saveCalls.push(markdown);
      if (hold) {
        await new Promise<void>((resolve, reject) => {
          held.push((error) => (error === undefined ? resolve() : reject(new Error(error))));
        });
      }
      if (saveError !== null) {
        const message = saveError;
        saveError = null;
        throw new Error(message);
      }
    },
    getAges: async () => {
      fake.getAgesCount += 1;
      return { ...ages };
    },
    updateSettings: async (patch) => {
      fake.settingsCalls.push(patch);
      current = { ...current, settings: { ...current.settings, ...patch } };
      return current.settings;
    },
    pickImport: async () => {
      fake.pickImportCount += 1;
      if (pickImportError !== null) {
        const message = pickImportError;
        pickImportError = null;
        throw new Error(message);
      }
      return pickImportResult;
    },
    onFileChanged: (callback) => {
      fileChanged.add(callback);
      return () => {
        fileChanged.delete(callback);
      };
    },
    onCommand: (callback) => {
      commands.add(callback);
      return () => {
        commands.delete(callback);
      };
    },
    onMaximizedChange: (callback) => {
      maximized.add(callback);
      return () => {
        maximized.delete(callback);
      };
    },
    onOpenResult: (callback) => {
      openResultListeners.add(callback);
      return () => {
        openResultListeners.delete(callback);
      };
    },
    windowControl: (action) => {
      fake.windowCalls.push(action);
    },
  };

  return fake;
}
