// IPC del módulo de Memento: registra los canales `memento:*` sobre un `ipcMain` mínimo y
// rechaza cualquier remitente que no sea la vista de la app. No importa Electron: recibe la
// pieza que necesita y se prueba con Node a secas.

import type { MementoApi, WindowAction } from '@memento/app/platform';
import type { HostApi } from './host/host.ts';
import { INVOKE_CHANNELS, WINDOW_CHANNELS, errorResult, okResult, validateInvokeArgs } from './ipc.ts';

/** Trozo de `ipcMain` que usa el módulo. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => unknown): void;
  on(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => void): void;
  removeHandler(channel: string): void;
  removeListener(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => void): void;
}

export type ModuleIpcApi = HostApi & Pick<MementoApi, 'rendererReady' | 'openTargetDone'>;

export interface MementoIpcDeps {
  ipcMain: IpcMainLike;
  /** Implementación de `MementoApi` salvo las funciones de ventana. */
  api: ModuleIpcApi;
  /** Remitente aceptado; null si la vista no existe todavía o ya se destruyó. */
  allowedSender(): unknown;
  windowAction(action: WindowAction): void;
}

/** Registra los canales `memento:*`; un remitente ajeno recibe un error de respuesta.
 * Devuelve la función que los quita todos (handlers y el canal de ventana). */
export function registerMementoIpc(deps: MementoIpcDeps): () => void {
  const channels: string[] = [];
  for (const channel of INVOKE_CHANNELS) {
    const name = `memento:${channel}`;
    const handler = deps.api[channel] as unknown as (...args: unknown[]) => unknown;
    deps.ipcMain.handle(name, async (event, ...args: unknown[]) => {
      try {
        if (deps.allowedSender() === null || event.sender !== deps.allowedSender()) {
          throw new Error('Petición IPC rechazada: no procede de la ventana principal.');
        }
        return okResult(await handler(...validateInvokeArgs(channel, args)));
      } catch (error) {
        console.error(`El canal IPC «${channel}» falló:`, error);
        return errorResult(error);
      }
    });
    channels.push(name);
  }
  const onWindow = (event: { sender: unknown }, action: unknown): void => {
    if (deps.allowedSender() === null || event.sender !== deps.allowedSender()) return;
    if (!(WINDOW_CHANNELS as readonly string[]).includes(action as string)) return;
    deps.windowAction(action as WindowAction);
  };
  deps.ipcMain.on('memento:window', onWindow);
  return () => {
    for (const name of channels) deps.ipcMain.removeHandler(name);
    deps.ipcMain.removeListener('memento:window', onWindow);
  };
}
