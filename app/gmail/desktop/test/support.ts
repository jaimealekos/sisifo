// Dobles compartidos por las pruebas del módulo: sin Electron ni red.

import { EventEmitter } from 'node:events';
import type { BrowserWindow, Session } from 'electron';
import type { GmailRuntime } from '../src/module-electron.ts';
import type { IpcMainLike } from '../src/module-ipc.ts';
import type { AppContext, AppStatus } from '../src/suite-contract.ts';

const UA_CON_SISIFO =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Sisifo/0.1.0 Chrome/146.0.7680.31 Electron/44.5.1 Safari/537.36';

export type IpcListener = (event: { sender: unknown }, ...args: unknown[]) => unknown;
export type IpcEventListener = (event: { sender: unknown }, ...args: unknown[]) => void;

export interface FakeIpcMain {
  ipcMain: IpcMainLike;
  handlers: Map<string, IpcListener>;
  listeners: Map<string, IpcEventListener[]>;
}

export function makeIpcMain(): FakeIpcMain {
  const handlers = new Map<string, IpcListener>();
  const listeners = new Map<string, IpcEventListener[]>();
  const ipcMain: IpcMainLike = {
    handle: (channel, listener) => {
      if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
      handlers.set(channel, listener);
    },
    on: (channel, listener) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener);
      listeners.set(channel, list);
    },
    removeHandler: (channel) => {
      handlers.delete(channel);
    },
    removeListener: (channel, listener) => {
      const list = listeners.get(channel);
      if (list !== undefined) listeners.set(channel, list.filter((item) => item !== listener));
    },
  };
  return { ipcMain, handlers, listeners };
}

export class FakeSession extends EventEmitter {
  userAgent = UA_CON_SISIFO;
  permissionRequest: ((wc: unknown, permission: string, callback: (granted: boolean) => void, details: { requestingUrl: string }) => void) | null = null;
  permissionCheck: ((wc: unknown, permission: string, origin: string) => boolean) | null = null;
  spellLanguages: string[] | null = null;
  storageCleared = false;
  cacheCleared = false;
  clearStorageCalls = 0;
  clearCacheCalls = 0;
  private holdStorage = false;
  private holdCache = false;
  private storagePending: Array<() => void> = [];
  private cachePending: Array<() => void> = [];
  private nextStorageError: string | null = null;
  private nextCacheError: string | null = null;

  setUserAgent(userAgent: string): void {
    this.userAgent = userAgent;
  }

  getUserAgent(): string {
    return this.userAgent;
  }

  setPermissionRequestHandler(handler: typeof this.permissionRequest): void {
    this.permissionRequest = handler;
  }

  setPermissionCheckHandler(handler: typeof this.permissionCheck): void {
    this.permissionCheck = handler;
  }

  setSpellCheckerLanguages(languages: string[]): void {
    this.spellLanguages = languages;
  }

  holdClearStorage(value: boolean): void {
    this.holdStorage = value;
    if (!value) this.releaseClearStorage();
  }

  releaseClearStorage(): void {
    this.holdStorage = false;
    for (const resolve of this.storagePending.splice(0)) resolve();
  }

  pendingClearStorageCount(): number {
    return this.storagePending.length;
  }

  failNextClearStorage(message: string): void {
    this.nextStorageError = message;
  }

  holdClearCache(value: boolean): void {
    this.holdCache = value;
    if (!value) this.releaseClearCache();
  }

  releaseClearCache(): void {
    this.holdCache = false;
    for (const resolve of this.cachePending.splice(0)) resolve();
  }

  pendingClearCacheCount(): number {
    return this.cachePending.length;
  }

  failNextClearCache(message: string): void {
    this.nextCacheError = message;
  }

  async clearStorageData(): Promise<void> {
    this.clearStorageCalls += 1;
    if (this.holdStorage) {
      await new Promise<void>((resolve) => {
        this.storagePending.push(resolve);
      });
    }
    if (this.nextStorageError !== null) {
      const message = this.nextStorageError;
      this.nextStorageError = null;
      throw new Error(message);
    }
    this.storageCleared = true;
  }

  async clearCache(): Promise<void> {
    this.clearCacheCalls += 1;
    if (this.holdCache) {
      await new Promise<void>((resolve) => {
        this.cachePending.push(resolve);
      });
    }
    if (this.nextCacheError !== null) {
      const message = this.nextCacheError;
      this.nextCacheError = null;
      throw new Error(message);
    }
    this.cacheCleared = true;
  }
}

export class FakeContents extends EventEmitter {
  readonly sent: unknown[][] = [];

  send(...args: unknown[]): void {
    this.sent.push(args);
  }
}

export class FakeGuest extends EventEmitter {
  session: unknown = null;
  openHandler: ((details: { url: string }) => { action: 'deny' }) | null = null;
  zoomLevels: number[] = [];
  scripts: string[] = [];
  inserted: string[] = [];
  removed: string[] = [];
  url = 'https://mail.google.com/mail/u/0/';
  canGoBackValue = false;
  calls: string[] = [];

  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void {
    this.openHandler = handler;
  }

  setZoomLevel(level: number): void {
    this.zoomLevels.push(level);
  }

  getURL(): string {
    return this.url;
  }

  async insertCSS(css: string): Promise<string> {
    this.inserted.push(css);
    return `css-${this.inserted.length - 1}`;
  }

  async removeInsertedCSS(key: string): Promise<void> {
    this.removed.push(key);
  }

  async executeJavaScript(code: string): Promise<unknown> {
    this.scripts.push(code);
    return undefined;
  }

  canGoBack(): boolean {
    return this.canGoBackValue;
  }

  reload(): void {
    this.calls.push('reload');
  }

  reloadIgnoringCache(): void {
    this.calls.push('hard-reload');
  }

  goBack(): void {
    this.calls.push('back');
  }

  goForward(): void {
    this.calls.push('forward');
  }

  replaceMisspelling(word: string): void {
    this.calls.push(`replace:${word}`);
  }

  addToDictionary(word: string): void {
    this.calls.push(`dictionary:${word}`);
  }

  copyImageAt(x: number, y: number): void {
    this.calls.push(`image:${x},${y}`);
  }

  downloadURL(url: string): void {
    this.calls.push(`download:${url}`);
  }

  undo(): void {
    this.calls.push('undo');
  }

  redo(): void {
    this.calls.push('redo');
  }

  cut(): void {
    this.calls.push('cut');
  }

  copy(): void {
    this.calls.push('copy');
  }

  paste(): void {
    this.calls.push('paste');
  }

  selectAll(): void {
    this.calls.push('selectAll');
  }
}

export class FakeDownloadItem extends EventEmitter {
  savePath = '';
  private readonly name: string;

  constructor(name: string) {
    super();
    this.name = name;
  }

  getFilename(): string {
    return this.name;
  }

  setSavePath(path: string): void {
    this.savePath = path;
  }
}

export interface FakeRuntime extends GmailRuntime {
  opened: string[];
  shown: string[];
  openPathCalls: string[];
  openPathReason: string;
  clipboard: string[];
  menus: Array<{ labels: string[] }>;
  files: Set<string>;
  /** Cambia el modo de Sísifo y avisa a los suscriptores. */
  setDark(dark: boolean): void;
  /** Fija el motivo que devuelve `openPath` ('' si abre bien). */
  setOpenPathReason(reason: string): void;
  themeListenerCount(): number;
  sessions: Map<string, FakeSession>;
  fakeSession(partition: string): FakeSession;
}

export function makeRuntime(
  ipcMain: IpcMainLike,
  downloadsDir = 'C:/descargas',
  initialDark = true,
): FakeRuntime {
  const opened: string[] = [];
  const shown: string[] = [];
  const openPathCalls: string[] = [];
  const clipboard: string[] = [];
  const menus: Array<{ labels: string[] }> = [];
  const files = new Set<string>();
  const themeListeners = new Set<() => void>();
  const sessions = new Map<string, FakeSession>();
  let dark = initialDark;
  let openPathReason = '';
  return {
    ipcMain,
    opened,
    shown,
    openPathCalls,
    get openPathReason() {
      return openPathReason;
    },
    clipboard,
    menus,
    files,
    downloadsDir,
    openExternal: async (url) => {
      opened.push(url);
    },
    showItemInFolder: (path) => {
      shown.push(path);
    },
    openPath: async (path) => {
      openPathCalls.push(path);
      return openPathReason;
    },
    writeClipboardText: (text) => {
      clipboard.push(text);
    },
    popupMenu: (template) => {
      menus.push({ labels: template.map((item) => String(item.label ?? item.type ?? '')) });
    },
    fileExists: (path) => files.has(path),
    isDarkMode: () => dark,
    onThemeUpdated: (listener) => {
      themeListeners.add(listener);
      return () => {
        themeListeners.delete(listener);
      };
    },
    setDark: (next) => {
      dark = next;
      for (const listener of [...themeListeners]) listener();
    },
    setOpenPathReason: (reason) => {
      openPathReason = reason;
    },
    themeListenerCount: () => themeListeners.size,
    sessions,
    sessionFor: (partition) => {
      let session = sessions.get(partition);
      if (session === undefined) {
        session = new FakeSession();
        sessions.set(partition, session);
      }
      return session as unknown as Session;
    },
    fakeSession: (partition) => {
      let session = sessions.get(partition);
      if (session === undefined) {
        session = new FakeSession();
        sessions.set(partition, session);
      }
      return session;
    },
  };
}

export interface ContextHooks {
  showApp?: () => void;
  setStatus?: (status: AppStatus) => void;
  windowAction?: (action: string) => void;
  maximized?: boolean;
}

export function makeContext(
  dataDir: string,
  session: FakeSession,
  contents: FakeContents,
  hooks: ContextHooks = {},
): AppContext {
  const win = { isMaximized: () => hooks.maximized === true } as unknown as BrowserWindow;
  return {
    dataDir,
    assetsDir: dataDir,
    embedded: false,
    session: session as unknown as AppContext['session'],
    webContents: () => contents as unknown as NonNullable<ReturnType<AppContext['webContents']>>,
    window: () => win,
    windowAction: (action) => hooks.windowAction?.(action),
    showApp: hooks.showApp ?? (() => {}),
    setStatus: hooks.setStatus ?? (() => {}),
    setLoginItem: () => {},
  };
}
