// Puente del preload: expone `window.memento` limitado a la lista blanca de canales.
// Se compila a CJS (vite.main.config.ts) para el sandbox del renderer; no decide nada:
// todas las llamadas viajan al proceso principal y los errores vuelven como `Error`.

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { Command, MementoApi, WindowAction } from '@memento/app/platform';
import { EVENT_CHANNELS, INVOKE_CHANNELS, WINDOW_CHANNELS } from './ipc.ts';
import type { IpcResult } from './ipc.ts';

const PREFIX = 'memento:';
const allowedInvoke = new Set<string>(INVOKE_CHANNELS);
const allowedEvents = new Set<string>(EVENT_CHANNELS);
const allowedWindow = new Set<string>(WINDOW_CHANNELS);

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  if (!allowedInvoke.has(channel)) throw new Error(`Canal IPC no permitido: «${channel}».`);
  const result = await ipcRenderer.invoke(`${PREFIX}${channel}`, ...args) as IpcResult;
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function subscribe(channel: string, listener: (payload: unknown) => void): () => void {
  if (!allowedEvents.has(channel)) throw new Error(`Canal de eventos no permitido: «${channel}».`);
  const wrapped = (_event: IpcRendererEvent, payload: unknown): void => listener(payload);
  ipcRenderer.on(`${PREFIX}${channel}`, wrapped);
  return () => {
    ipcRenderer.removeListener(`${PREFIX}${channel}`, wrapped);
  };
}

function windowControl(action: WindowAction): void {
  if (!allowedWindow.has(action)) throw new Error(`Acción de ventana no permitida: «${action}».`);
  ipcRenderer.send(`${PREFIX}window`, action);
}

const api = {} as MementoApi;
for (const channel of INVOKE_CHANNELS) {
  (api as unknown as Record<string, unknown>)[channel] = (...args: unknown[]): Promise<unknown> =>
    invoke(channel, ...args);
}
api.onSnapshot = (cb) => subscribe('snapshot', (payload) => cb(payload as never));
api.onCommand = (cb: (command: Command) => void) =>
  subscribe('command', (payload) => cb(payload as Command));
api.onMaximizedChange = (cb: (maximized: boolean) => void) =>
  subscribe('maximized', (payload) => cb(payload === true));
api.windowControl = windowControl;
// Electron con sandbox no expone `File.path`: la ruta de un fichero soltado sale de webUtils.
api.pathForFile = (file: File) => webUtils.getPathForFile(file);

contextBridge.exposeInMainWorld('memento', api);
