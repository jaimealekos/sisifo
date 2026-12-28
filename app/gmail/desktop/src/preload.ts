// Puente del preload: expone `window.gmail` limitado a la lista blanca de canales.
// Se compila a CJS (vite.main.config.ts) para el sandbox del renderer; no decide nada:
// todas las llamadas viajan al proceso principal y los errores vuelven como `Error`.

import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type {
  DownloadEvent,
  GmailApi,
  GmailCommand,
  ThemeHint,
  UnreadEvent,
  WindowAction,
} from '@gmail/app/platform';
import { IPC_PREFIX } from './module-ipc.ts';
import { EVENT_CHANNELS, INVOKE_CHANNELS, WINDOW_CHANNELS } from './ipc.ts';
import type { IpcResult } from './ipc.ts';

const allowedInvoke = new Set<string>(INVOKE_CHANNELS);
const allowedEvents = new Set<string>(EVENT_CHANNELS);
const allowedWindow = new Set<string>(WINDOW_CHANNELS);

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  if (!allowedInvoke.has(channel)) throw new Error(`Canal IPC no permitido: «${channel}».`);
  const result = (await ipcRenderer.invoke(`${IPC_PREFIX}${channel}`, ...args)) as IpcResult;
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function subscribe(channel: string, listener: (payload: unknown) => void): () => void {
  if (!allowedEvents.has(channel)) throw new Error(`Canal de eventos no permitido: «${channel}».`);
  const wrapped = (_event: IpcRendererEvent, payload: unknown): void => listener(payload);
  ipcRenderer.on(`${IPC_PREFIX}${channel}`, wrapped);
  return () => {
    ipcRenderer.removeListener(`${IPC_PREFIX}${channel}`, wrapped);
  };
}

function windowControl(action: WindowAction): void {
  if (!allowedWindow.has(action)) throw new Error(`Acción de ventana no permitida: «${action}».`);
  ipcRenderer.send(`${IPC_PREFIX}window`, action);
}

const api = {} as GmailApi;
for (const channel of INVOKE_CHANNELS) {
  (api as unknown as Record<string, unknown>)[channel] = (...args: unknown[]): Promise<unknown> =>
    invoke(channel, ...args);
}
api.onCommand = (cb: (command: GmailCommand) => void) =>
  subscribe('command', (payload) => cb(payload as GmailCommand));
api.onMaximizedChange = (cb: (maximized: boolean) => void) =>
  subscribe('maximized', (payload) => cb(payload === true));
api.onDownload = (cb: (event: DownloadEvent) => void) =>
  subscribe('download', (payload) => cb(payload as DownloadEvent));
api.onThemeHint = (cb: (hint: ThemeHint) => void) =>
  subscribe('themeHint', (payload) => cb(payload as ThemeHint));
api.onUnread = (cb: (event: UnreadEvent) => void) =>
  subscribe('unread', (payload) => cb(payload as UnreadEvent));
api.onShowAccount = (cb: (id: string) => void) =>
  subscribe('showAccount', (payload) => cb(payload as string));
api.windowControl = windowControl;

contextBridge.exposeInMainWorld('gmail', api);
