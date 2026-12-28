// IPC del módulo de Contactos: registra los canales `contactos:*` sobre un `ipcMain` mínimo
// y rechaza cualquier remitente que no sea la vista de la app. No importa Electron: recibe la
// pieza que necesita y se prueba con Node a secas.

import type { WindowAction } from '@contactos/app/platform';
import type { HostApi } from './host/host.ts';
import { INVOKE_CHANNELS, WINDOW_CHANNELS, errorResult, okResult, validateInvokeArgs } from './ipc.ts';

/** Prefijo de todos los canales de Contactos. */
export const IPC_PREFIX = 'contactos:';

/** Trozo de `ipcMain` que usa el módulo. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => unknown): void;
  on(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => void): void;
  removeHandler(channel: string): void;
  removeListener(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => void): void;
}

export interface ContactosIpcDeps {
  ipcMain: IpcMainLike;
  /** Implementación de `ContactosApi` salvo las funciones de ventana y los eventos. */
  api: HostApi;
  /** Remitente aceptado; null si la vista no existe todavía o ya se destruyó. */
  allowedSender(): unknown;
  windowAction(action: WindowAction): void;
}

/** Registra los canales `contactos:*`; un remitente ajeno recibe un error de respuesta.
 * Devuelve la función que los quita todos (handlers y el canal de ventana). */
export function registerContactosIpc(deps: ContactosIpcDeps): () => void {
  const channels: string[] = [];
  for (const channel of INVOKE_CHANNELS) {
    const name = `${IPC_PREFIX}${channel}`;
    const handler = deps.api[channel] as unknown as (...args: unknown[]) => unknown;
    deps.ipcMain.handle(name, async (event, ...args: unknown[]) => {
      try {
        if (deps.allowedSender() === null || event.sender !== deps.allowedSender()) {
          throw new Error('Petición IPC rechazada: no procede de la ventana principal.');
        }
        return okResult(
          await handler.call(deps.api, ...validateInvokeArgs(channel, args)),
        );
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
  deps.ipcMain.on(`${IPC_PREFIX}window`, onWindow);
  return () => {
    for (const name of channels) deps.ipcMain.removeHandler(name);
    deps.ipcMain.removeListener(`${IPC_PREFIX}window`, onWindow);
  };
}
