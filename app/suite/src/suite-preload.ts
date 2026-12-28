// Preload de la vista de la suite (rail). Expone `window.sisifo` y nada más.
// Las interfaces de estado y tema viven aquí; el proceso principal las importa
// como tipos (sin ejecutar este fichero).

import { contextBridge, ipcRenderer } from 'electron';
import type { AppStatus, SearchResult, WindowAction } from './suite-contract.ts';
import type { LanguageChoice } from './settings.ts';
import type { ShortcutStatus } from './global-shortcuts.ts';

/** Dibujos de app que sabe pintar la barra (`rail/src/AppIcon.tsx`). */
export type AppIconName = 'mail' | 'calendar' | 'notes' | 'tasks' | 'people';

export interface RailAppState {
  id: string;
  name: string;
  icon: AppIconName;
  titlebarHeight: number;
  status: AppStatus;
  locked: boolean;
  /** La app aún no ha terminado su `start` (diseño §2.4, §3.3). */
  starting: boolean;
  lockedPid?: number;
  /** Mensaje real del último fallo de arranque o take-over; solo si lo hay. */
  error?: string;
  /** Carpetas de trabajo inaccesibles al arrancar: la app espera a que respondan. */
  waiting?: RailWaiting;
}

export interface RailWaiting {
  /** Carpetas que no responden. */
  folders: string[];
  /** Próximo reintento automático (ms de época); null si ya no quedan. */
  retryAt: number | null;
  /** Hay una comprobación en curso. */
  checking: boolean;
}

/** Opciones de Sísifo (menú → Opciones). */
export interface SuiteOptions {
  startWithWindows: boolean;
  colorScheme: 'dark' | 'light';
  language: LanguageChoice;
  /** El idioma elegido no es el que está en uso: hace falta reiniciar Sísifo. */
  restartNeeded: boolean;
  /** Atajo global por app: id → acelerador; '' = sin atajo. */
  globalShortcuts: Record<string, string>;
  /** Estado de cada atajo tras el último registro. */
  shortcutStatus: Record<string, ShortcutStatus>;
  /** Apps del registro, en su orden, con su papel y si están puestas. */
  apps: Array<{
    id: string;
    name: string;
    icon: AppIconName;
    role: string;
    enabled: boolean;
    setupLabel: string | null;
  }>;
  /** Bloqueo con PIN. */
  pin: PinOptions;
  /** Sísifo se ofrece a Windows para abrir .ics, .vcf y mailto. */
  openWith: boolean;
  /** Solo en `set-options`: parche de apps que se quitan (false) o se ponen (true). */
  enabledApps?: Record<string, boolean>;
}

/** Minutos sin usar Sísifo antes de pedir el PIN. */
export type PinIdleMinutes = 1 | 5 | 15 | 60;

export interface PinOptions {
  /** Hay un PIN puesto. */
  enabled: boolean;
  idleMinutes: PinIdleMinutes;
}

/** Resultado de escribir un PIN. `retryAt` (ms de época): no se admite otro intento hasta entonces. */
export interface PinOutcome {
  ok: boolean;
  retryAt: number | null;
}

/** Resultados de una app para la consulta `seq`. */
export interface SearchPart {
  seq: number;
  appId: string;
  results: SearchResult[];
  /** La app falló o tardó demasiado. */
  failed: boolean;
}

export interface BackupProgress {
  files: number;
  totalFiles: number;
}

export type BackupOutcome =
  | { status: 'done'; file: string; skipped: string[] }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

/** Copia elegida para restaurar, ya validada. */
export interface RestorePreview {
  file: string;
  /** Fecha de la copia, ms de época. */
  createdAt: number;
  suiteVersion: string;
  appNames: string[];
  /** Carpetas de trabajo que trae, con su ruta original. */
  folders: string[];
  includesSecrets: boolean;
  /** Carpeta donde se guardará lo que hay ahora. */
  previousDataDir: string;
}

export type RestoreChoice =
  | { status: 'ready'; preview: RestorePreview }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

export interface RailState {
  apps: RailAppState[];
  active: string | null;
  /** false: hay que enseñar la bienvenida. */
  onboarded: boolean;
  /** Sísifo está bloqueado: solo se enseña la pantalla del PIN. */
  pinLocked: { retryAt: number | null } | null;
  /** Sesión con datos de ejemplo. */
  demo: boolean;
}

/** Elección de la bienvenida al pulsar «Empezar». */
export interface FinishSetupSelection {
  apps: string[];
  startWithWindows: boolean;
}

export interface RailTheme {
  mode: 'dark' | 'light';
  vars: Record<string, string>;
}

export interface SisifoBridge {
  activate(id: string): void;
  /** Orden nuevo de las apps visibles, tras arrastrar un botón. */
  reorderApps(ids: string[]): void;
  overlay(on: boolean): void;
  quit(): void;
  /** Cierra Sísifo en orden y lo vuelve a abrir (cambio de idioma). */
  restart(): void;
  about(): Promise<unknown>;
  takeOver(id: string): void;
  /** Vuelve a comprobar ya las carpetas de una app en espera. */
  retryFolders(id: string): void;
  /** Arranca la app aunque sus carpetas no respondan. */
  startAnyway(id: string): void;
  /** Manda a la app la orden de su configuración inicial (cuentas, calendario…). */
  appSetup(id: string): void;
  /** Cierra la bienvenida: guarda las apps elegidas y las arranca. */
  finishSetup(selection: FinishSetupSelection): Promise<void>;
  getOptions(): Promise<SuiteOptions>;
  setOptions(patch: Partial<SuiteOptions>): Promise<SuiteOptions>;
  /** Suelta (true) o vuelve a registrar (false) los atajos globales durante una captura. */
  captureShortcuts(on: boolean): void;
  /** Lanza una consulta; las respuestas llegan por `onSearchPart`, una por app consultada. Devuelve los ids consultados. */
  search(seq: number, query: string): Promise<string[]>;
  onSearchPart(callback: (part: SearchPart) => void): () => void;
  openResult(appId: string, id: string): void;
  /** Alt+0: abrir el cuadro de búsqueda. */
  onOpenSearch(callback: () => void): () => void;
  unlock(pin: string): Promise<PinOutcome>;
  /** Pone, cambia (`current` obligatorio si ya hay uno) o quita (`next: null`) el PIN. */
  setPin(current: string | null, next: string | null): Promise<PinOutcome>;
  /** Pregunta dónde guardar y hace la copia. */
  createBackup(includeSecrets: boolean): Promise<BackupOutcome>;
  cancelBackup(): void;
  onBackupProgress(callback: (progress: BackupProgress) => void): () => void;
  /** Pregunta qué copia restaurar y la valida, sin tocar nada. */
  chooseRestore(): Promise<RestoreChoice>;
  /** Restaura la última copia validada y reinicia; solo vuelve si algo falla, con el mensaje. */
  restore(): Promise<string>;
  /** Reinicia con datos de ejemplo (true) o con los de siempre (false). */
  setDemo(on: boolean): void;
  /** Abre la página de programas predeterminados de Windows. */
  openDefaultApps(): void;
  /** Aviso breve del proceso principal, ya traducido. */
  onNotice(callback: (message: string) => void): () => void;
  /** Controles de ventana de la pantalla 3 (diseño §3.1). */
  windowAction(action: WindowAction): void;
  /** Estado actual; el rail lo pide al montarse tras suscribirse a `onState`. */
  getState(): Promise<RailState>;
  onState(callback: (state: RailState) => void): () => void;
  onTheme(callback: (theme: RailTheme) => void): () => void;
  onMaximized(callback: (maximized: boolean) => void): () => void;
  /** Ctrl+F6 desde una app: el rail pone el foco en la app activa (diseño §7.3). */
  onFocusRail(callback: () => void): () => void;
}

/** Se suscribe a un canal del proceso principal y devuelve cómo soltarlo. */
function listen<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: unknown, value: T): void => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('sisifo', {
  activate: (id: string): void => ipcRenderer.send('sisifo:activate', id),
  reorderApps: (ids: string[]): void => ipcRenderer.send('sisifo:reorder-apps', ids),
  overlay: (on: boolean): void => ipcRenderer.send('sisifo:overlay', on),
  quit: (): void => ipcRenderer.send('sisifo:quit'),
  restart: (): void => ipcRenderer.send('sisifo:restart'),
  about: (): Promise<unknown> => ipcRenderer.invoke('sisifo:about'),
  takeOver: (id: string): void => ipcRenderer.send('sisifo:take-over', id),
  retryFolders: (id: string): void => ipcRenderer.send('sisifo:retry-folders', id),
  startAnyway: (id: string): void => ipcRenderer.send('sisifo:start-anyway', id),
  appSetup: (id: string): void => ipcRenderer.send('sisifo:app-setup', id),
  finishSetup: async (selection: FinishSetupSelection): Promise<void> => {
    await ipcRenderer.invoke('sisifo:finish-setup', selection);
  },
  getOptions: (): Promise<SuiteOptions> => ipcRenderer.invoke('sisifo:get-options'),
  setOptions: (patch: Partial<SuiteOptions>): Promise<SuiteOptions> => ipcRenderer.invoke('sisifo:set-options', patch),
  captureShortcuts: (on: boolean): void => ipcRenderer.send('sisifo:shortcut-capture', on),
  search: (seq: number, query: string): Promise<string[]> => ipcRenderer.invoke('sisifo:search', { seq, query }),
  onSearchPart: (callback: (part: SearchPart) => void) => listen('sisifo:search-part', callback),
  openResult: (appId: string, id: string): void => ipcRenderer.send('sisifo:open-result', { appId, id }),
  onOpenSearch: (callback: () => void) => listen<void>('sisifo:open-search', () => callback()),
  unlock: (pin: string): Promise<PinOutcome> => ipcRenderer.invoke('sisifo:unlock', pin),
  setPin: (current: string | null, next: string | null): Promise<PinOutcome> =>
    ipcRenderer.invoke('sisifo:set-pin', { current, next }),
  createBackup: (includeSecrets: boolean): Promise<BackupOutcome> => ipcRenderer.invoke('sisifo:create-backup', includeSecrets),
  cancelBackup: (): void => ipcRenderer.send('sisifo:cancel-backup'),
  onBackupProgress: (callback: (progress: BackupProgress) => void) => listen('sisifo:backup-progress', callback),
  chooseRestore: (): Promise<RestoreChoice> => ipcRenderer.invoke('sisifo:choose-restore'),
  restore: (): Promise<string> => ipcRenderer.invoke('sisifo:restore'),
  setDemo: (on: boolean): void => ipcRenderer.send('sisifo:set-demo', on),
  openDefaultApps: (): void => ipcRenderer.send('sisifo:open-default-apps'),
  onNotice: (callback: (message: string) => void) => listen('sisifo:notice', callback),
  windowAction: (action: WindowAction): void => ipcRenderer.send('sisifo:window', action),
  getState: (): Promise<RailState> => ipcRenderer.invoke('sisifo:get-state'),
  onState: (callback: (state: RailState) => void): (() => void) => {
    const listener = (_event: unknown, state: RailState): void => callback(state);
    ipcRenderer.on('sisifo:state', listener);
    return () => ipcRenderer.removeListener('sisifo:state', listener);
  },
  onTheme: (callback: (theme: RailTheme) => void): (() => void) => {
    const listener = (_event: unknown, theme: RailTheme): void => callback(theme);
    ipcRenderer.on('sisifo:theme', listener);
    return () => ipcRenderer.removeListener('sisifo:theme', listener);
  },
  onMaximized: (callback: (maximized: boolean) => void): (() => void) => {
    const listener = (_event: unknown, maximized: boolean): void => callback(maximized);
    ipcRenderer.on('sisifo:maximized', listener);
    return () => ipcRenderer.removeListener('sisifo:maximized', listener);
  },
  onFocusRail: (callback: () => void): (() => void) => {
    const listener = (): void => callback();
    ipcRenderer.on('sisifo:focus-rail', listener);
    return () => ipcRenderer.removeListener('sisifo:focus-rail', listener);
  },
} satisfies SisifoBridge);
