// Puertos de Electron que necesita el módulo de la app. Se inyectan para poder probar
// `module.ts` con Node a secas; el anfitrión independiente y Sísifo usan los reales.
// `electron` solo se importa en caliente dentro de `loadElectronPorts`.

import type {
  BrowserWindow,
  OpenDialogOptions,
  OpenDialogReturnValue,
  PrintToPDFOptions,
  SaveDialogOptions,
  SaveDialogReturnValue,
  WebContents,
} from 'electron';

/** Evento de un canal `invoke`; al módulo solo le importa el remitente. */
export interface CodiceIpcEvent {
  readonly sender: unknown;
}

/** Parte de `ipcMain` que usa el módulo. */
export interface CodiceIpcMain {
  handle(channel: string, listener: (event: CodiceIpcEvent, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
  on(channel: string, listener: (event: CodiceIpcEvent, ...args: unknown[]) => void): void;
  removeListener(channel: string, listener: (event: CodiceIpcEvent, ...args: unknown[]) => void): void;
}

/** Parte de `ipcMain` de Electron que se envuelve para las pruebas. */
export interface ElectronIpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void;
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void;
}

/**
 * Envuelve `ipcMain` y recuerda la envoltura de cada oyente para que `removeListener`
 * quite la misma función que se registró (Electron no admite otra).
 */
export function createIpcMainPort(ipcMain: ElectronIpcMainLike): CodiceIpcMain {
  type IpcListener = (event: CodiceIpcEvent, ...args: unknown[]) => void;
  const listeners = new Map<string, Map<IpcListener, (event: unknown, ...args: unknown[]) => void>>();
  return {
    handle: (channel, listener) =>
      ipcMain.handle(channel, (event, ...args) => listener(event as CodiceIpcEvent, ...args)),
    removeHandler: (channel) => ipcMain.removeHandler(channel),
    on: (channel, listener) => {
      const wrapper = (event: unknown, ...args: unknown[]): void => {
        listener(event as CodiceIpcEvent, ...args);
      };
      let channelListeners = listeners.get(channel);
      if (channelListeners === undefined) {
        channelListeners = new Map();
        listeners.set(channel, channelListeners);
      }
      channelListeners.set(listener as IpcListener, wrapper);
      ipcMain.on(channel, wrapper);
    },
    removeListener: (channel, listener) => {
      const channelListeners = listeners.get(channel);
      const wrapper = channelListeners?.get(listener as IpcListener);
      if (channelListeners === undefined || wrapper === undefined) return;
      channelListeners.delete(listener as IpcListener);
      if (channelListeners.size === 0) listeners.delete(channel);
      ipcMain.removeListener(channel, wrapper);
    },
  };
}

/** Parte de `dialog` que usa el módulo. */
export interface CodiceDialog {
  showOpenDialog(window: unknown, options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
}

/** Parte de `shell` que usa el módulo. */
export interface CodiceShell {
  openExternal(url: string): Promise<void>;
  showItemInFolder(path: string): void;
}

/** Parte de `powerMonitor` que usa el módulo. */
export interface CodicePowerMonitor {
  on(event: 'resume' | 'unlock-screen', listener: () => void): unknown;
  removeListener(event: 'resume' | 'unlock-screen', listener: () => void): unknown;
}

/** Lo que necesita «Exportar a PDF»: el diálogo de guardar y la impresión de la vista. */
export interface CodicePdfPorts {
  showSaveDialog(window: unknown, options: SaveDialogOptions): Promise<SaveDialogReturnValue>;
  printToPDF(webContents: unknown, options: PrintToPDFOptions): Promise<Uint8Array>;
}

/** APIs del proceso principal que el módulo recibe del anfitrión. */
export interface CodicePorts {
  readonly ipcMain: CodiceIpcMain;
  readonly dialog: CodiceDialog;
  readonly shell: CodiceShell;
  readonly powerMonitor: CodicePowerMonitor;
  /** Sin él, los canales de PDF fallan. */
  readonly pdf?: CodicePdfPorts;
}

/** Carga los puertos reales de Electron (importación en caliente para no cargar el binario en las pruebas). */
export async function loadElectronPorts(): Promise<CodicePorts> {
  const electron = await import('electron');
  return {
    ipcMain: createIpcMainPort(electron.ipcMain as unknown as ElectronIpcMainLike),
    dialog: {
      showOpenDialog: (window, options) =>
        window === undefined
          ? electron.dialog.showOpenDialog(options)
          : electron.dialog.showOpenDialog(window as BrowserWindow, options),
    },
    shell: {
      openExternal: (url) => electron.shell.openExternal(url),
      showItemInFolder: (path) => {
        electron.shell.showItemInFolder(path);
      },
    },
    pdf: {
      showSaveDialog: (window, options) =>
        window === undefined
          ? electron.dialog.showSaveDialog(options)
          : electron.dialog.showSaveDialog(window as BrowserWindow, options),
      printToPDF: (webContents, options) => (webContents as WebContents).printToPDF(options),
    },
    powerMonitor: {
      on: (event, listener) =>
        event === 'resume' ? electron.powerMonitor.on('resume', listener) : electron.powerMonitor.on('unlock-screen', listener),
      removeListener: (event, listener) =>
        event === 'resume'
          ? electron.powerMonitor.removeListener('resume', listener)
          : electron.powerMonitor.removeListener('unlock-screen', listener),
    },
  };
}
