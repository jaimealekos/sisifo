// Puente del preload: expone a la página un `invoke`/`on` limitados a la lista
// blanca de canales. Se compila a CJS por el sandbox (ver vite.main.config.ts).

import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { EVENT_CHANNELS, INVOKE_CHANNELS, type EventChannel, type InvokeChannel } from './ipc.ts';

const allowedInvoke = new Set<string>(INVOKE_CHANNELS);
const allowedEvents = new Set<string>(EVENT_CHANNELS);

async function invoke(channel: InvokeChannel, ...args: unknown[]): Promise<unknown> {
  if (!allowedInvoke.has(channel)) {
    throw new Error(`Canal IPC no permitido: «${channel}».`);
  }
  return ipcRenderer.invoke(channel, ...args);
}

/** Oyentes del cierre: si no hay ninguno, el preload acusa el aviso él mismo. */
const quitListeners = new Set<(_event: IpcRendererEvent, payload: unknown) => void>();

function on(channel: EventChannel, listener: (payload: unknown) => unknown): () => void {
  if (!allowedEvents.has(channel)) {
    throw new Error(`Canal de eventos no permitido: «${channel}».`);
  }
  const wrapped = (_event: IpcRendererEvent, payload: unknown): void => {
    if (channel !== 'app:before-quit') {
      listener(payload);
      return;
    }
    // El cierre ordenado espera a que el renderer guarde; se acusa al terminar,
    // también si el oyente es síncrono o lanza.
    try {
      // `Promise.resolve` cubre también thenables que no son instancias de Promise.
      const saved = Promise.resolve(listener(payload));
      void saved
        .finally(() => ipcRenderer.send('app:before-quit'))
        .catch((error: unknown) => console.error('Falló el guardado antes de cerrar:', error));
    } catch (error) {
      console.error('Falló el guardado antes de cerrar:', error);
      ipcRenderer.send('app:before-quit');
    }
  };
  if (channel === 'app:before-quit') quitListeners.add(wrapped);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
    if (channel === 'app:before-quit') quitListeners.delete(wrapped);
  };
}

// Sin nadie suscrito en el renderer, el main no debe esperar al tope de 3 s.
ipcRenderer.on('app:before-quit', () => {
  if (quitListeners.size === 0) ipcRenderer.send('app:before-quit');
});

contextBridge.exposeInMainWorld('codiceBridge', { invoke, on });
