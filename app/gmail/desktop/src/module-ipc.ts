// IPC del módulo de correo: registra los canales `gmail:*` sobre un `ipcMain` mínimo y rechaza
// cualquier remitente que no sea la vista de la app. No importa Electron: recibe las piezas que
// necesita y se prueba con Node a secas.

import type {
  AccountsUpdate,
  ContentTheme,
  GmailInit,
  ProviderId,
  WindowAction,
} from '@gmail/app/platform';
import { INVOKE_CHANNELS, WINDOW_CHANNELS, errorResult, okResult, validateInvokeArgs } from './ipc.ts';
import type { InvokeChannel } from './ipc.ts';

/** Prefijo de todos los canales de la app. */
export const IPC_PREFIX = 'gmail:';

/** Trozo de `ipcMain` que usa el módulo. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => unknown): void;
  on(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => void): void;
  removeHandler(channel: string): void;
  removeListener(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => void): void;
}

/** Lo que el módulo implementa para los canales `invoke`. */
export interface GmailIpcApi {
  init(): GmailInit | Promise<GmailInit>;
  openExternal(url: string): Promise<void>;
  clearSession(id: string): Promise<void>;
  showDownload(id: string): Promise<void>;
  openDownload(id: string): Promise<void>;
  setContentTheme(theme: ContentTheme): Promise<void>;
  addAccount(provider: ProviderId): Promise<AccountsUpdate>;
  removeAccount(id: string): Promise<AccountsUpdate>;
  renameAccount(id: string, label: string): Promise<AccountsUpdate>;
  setActiveAccount(id: string): Promise<void>;
}

export interface GmailIpcDeps {
  ipcMain: IpcMainLike;
  api: GmailIpcApi;
  /** Remitente aceptado; null si la vista no existe todavía o ya se destruyó. */
  allowedSender(): unknown;
  windowAction(action: WindowAction): void;
}

const SENDER_REJECTED = 'Petición IPC rechazada: no procede de la vista de Gmail.'; // sin traducir

/** Registra los canales `gmail:*`; un remitente ajeno recibe un error de respuesta.
 * Devuelve la función que los quita todos (handlers y el canal de ventana). */
export function registerGmailIpc(deps: GmailIpcDeps): () => void {
  const channels: string[] = [];
  for (const channel of INVOKE_CHANNELS) {
    const name = `${IPC_PREFIX}${channel}`;
    const handler = deps.api[channel] as unknown as (...args: unknown[]) => unknown;
    deps.ipcMain.handle(name, async (event, ...args: unknown[]) => {
      try {
        if (deps.allowedSender() === null || event.sender !== deps.allowedSender()) {
          throw new Error(SENDER_REJECTED);
        }
        return okResult(await handler.call(deps.api, ...validateInvokeArgs(channel as InvokeChannel, args)));
      } catch (error) {
        console.error(`El canal IPC «${channel}» falló:`, error);
        return errorResult(error);
      }
    });
    channels.push(name);
  }
  const onWindow = (event: { sender: unknown }, action: unknown): void => {
    if (deps.allowedSender() === null || event.sender !== deps.allowedSender()) {
      console.warn(SENDER_REJECTED);
      return;
    }
    if (!(WINDOW_CHANNELS as readonly string[]).includes(action as string)) {
      console.warn(`Gmail: acción de ventana no válida «${String(action)}».`);
      return;
    }
    deps.windowAction(action as WindowAction);
  };
  deps.ipcMain.on(`${IPC_PREFIX}window`, onWindow);
  return () => {
    for (const name of channels) deps.ipcMain.removeHandler(name);
    deps.ipcMain.removeListener(`${IPC_PREFIX}window`, onWindow);
  };
}
