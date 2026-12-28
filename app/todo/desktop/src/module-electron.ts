// Servicios de Electron que necesita el módulo de To-do. Se cargan de forma perezosa (tras el
// bloqueo) para que `module.ts` se pueda importar y probar sin Electron. Solo: `ipcMain`,
// `dialog.showOpenDialog` y `app.getVersion()`.

import type { BrowserWindow, OpenDialogOptions, OpenDialogReturnValue } from 'electron';
import type { IpcMainLike } from './module-ipc.ts';
import type { ShowOpenDialog } from './host/host.ts';

/** Parte de `dialog` que usa el módulo; permite doblarla en las pruebas. */
export interface DialogLike {
  showOpenDialog(win: BrowserWindow, options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
  showOpenDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
}

/** Envuelve el `dialog` de Electron como el `showOpenDialog` que espera el host. */
export function folderDialog(dialog: DialogLike): ShowOpenDialog {
  return (win, options) => {
    const dialogOptions = options as unknown as OpenDialogOptions;
    return win === null || win === undefined
      ? dialog.showOpenDialog(dialogOptions)
      : dialog.showOpenDialog(win as BrowserWindow, dialogOptions);
  };
}

/** Electron resumido a lo que el módulo necesita; permite doblarlo en las pruebas. */
export interface ModuleRuntime {
  ipcMain: IpcMainLike;
  showOpenDialog: ShowOpenDialog;
  appVersion: string;
}

/** Carga Electron bajo demanda y devuelve sus servicios. */
export async function loadElectronRuntime(): Promise<ModuleRuntime> {
  const { app, dialog, ipcMain } = await import('electron');
  return {
    ipcMain: ipcMain as unknown as IpcMainLike,
    showOpenDialog: folderDialog(dialog as unknown as DialogLike),
    appVersion: app.getVersion(),
  };
}
