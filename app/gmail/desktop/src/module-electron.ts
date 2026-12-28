// Servicios de Electron que necesita el módulo de correo. Se cargan de forma perezosa (tras el
// bloqueo) para que `module.ts` se pueda importar y probar sin Electron.

import { existsSync } from 'node:fs';
import type { BrowserWindow, MenuItemConstructorOptions, Session } from 'electron';
import type { IpcMainLike } from './module-ipc.ts';

/** Electron resumido a lo que el módulo necesita; permite doblarlo en las pruebas. */
export interface GmailRuntime {
  ipcMain: IpcMainLike;
  openExternal(url: string): Promise<void>;
  showItemInFolder(path: string): void;
  /** Abre la ruta con su programa predeterminado; devuelve '' si va bien o el motivo. */
  openPath(path: string): Promise<string>;
  writeClipboardText(text: string): void;
  popupMenu(template: MenuItemConstructorOptions[], window: BrowserWindow | null): void;
  downloadsDir: string;
  fileExists(path: string): boolean;
  /** Modo de color actual de Sísifo (`nativeTheme.shouldUseDarkColors`). */
  isDarkMode(): boolean;
  /** Escucha los cambios de modo de Sísifo; devuelve la función de baja. */
  onThemeUpdated(listener: () => void): () => void;
  /** Sesión de la partición de una cuenta (`session.fromPartition`). */
  sessionFor(partition: string): Session;
}

/** Carga Electron bajo demanda y devuelve sus servicios. */
export async function loadElectronRuntime(): Promise<GmailRuntime> {
  const { app, clipboard, ipcMain, Menu, nativeTheme, shell, session } = await import('electron');
  return {
    ipcMain: ipcMain as unknown as IpcMainLike,
    openExternal: (url) => shell.openExternal(url),
    showItemInFolder: (path) => shell.showItemInFolder(path),
    openPath: (path) => shell.openPath(path),
    writeClipboardText: (text) => clipboard.writeText(text),
    popupMenu: (template, window) => {
      const menu = Menu.buildFromTemplate(template);
      if (window === null) menu.popup();
      else menu.popup({ window });
    },
    downloadsDir: app.getPath('downloads'),
    fileExists: (path) => existsSync(path),
    isDarkMode: () => nativeTheme.shouldUseDarkColors,
    onThemeUpdated: (listener) => {
      nativeTheme.on('updated', listener);
      return () => nativeTheme.removeListener('updated', listener);
    },
    sessionFor: (partition) => session.fromPartition(partition),
  };
}
