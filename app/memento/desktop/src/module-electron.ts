// Servicios de Electron que necesita el módulo de Memento. Se cargan de forma perezosa (tras
// el bloqueo) para que `module.ts` se pueda importar y probar sin Electron.

import { webcrypto } from 'node:crypto';
import type {
  BrowserWindow,
  Notification as ElectronNotification,
  NotificationConstructorOptions,
  OpenDialogOptions,
  SaveDialogOptions,
} from 'electron';
import { hostOf, type HttpFn, type HttpRequest, type HttpResponse } from '@memento/core';
import { t } from './i18n/index.ts';
import { createHostCrypto } from './host/file-crypto.ts';
import type { HostCrypto, TextCrypto } from './host/secrets.ts';
import type { IpcMainLike } from './module-ipc.ts';

function icsFilter(): Array<{ name: string; extensions: string[] }> {
  return [{ name: t('Calendario iCalendar'), extensions: ['ics'] }];
}

const openIcs = (): OpenDialogOptions => ({ properties: ['openFile'], filters: icsFilter() });
const saveIcs = (defaultName: string): SaveDialogOptions => ({ defaultPath: defaultName, filters: icsFilter() });

/** Notificación pedida por el host; el módulo decide el icono y el efecto del clic. */
export interface NotificationRequest {
  title: string;
  body: string;
  icon: string | null;
  silent: boolean;
  onClick: () => void;
}

/** Electron resumido a lo que el módulo necesita; permite doblarlo en las pruebas. */
export interface ModuleRuntime {
  ipcMain: IpcMainLike;
  http: HttpFn;
  crypto: HostCrypto;
  notify(request: NotificationRequest): void;
  openExternal(url: string): Promise<void>;
  pickOpenIcs(parent: BrowserWindow | null): Promise<string | null>;
  pickSaveIcs(parent: BrowserWindow | null, defaultName: string): Promise<string | null>;
  onThemeUpdated(callback: () => void): () => void;
  now(): number;
  timeZone(): string;
  random(bytes: number): Uint8Array;
}

/** Parte de `safeStorage` de Electron que usa el cifrado; permite doblarla en las pruebas. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/** Cifrado de Windows (DPAPI) a través de `safeStorage`. */
export function safeStorageCrypto(safeStorage: SafeStorageLike): TextCrypto {
  return {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, 'base64')),
  };
}

/** Tiempo máximo por petición manual con `net.request`. */
export const NET_HTTP_TIMEOUT_MS = 30_000;

export interface NetResponseLike {
  statusCode: number;
  headers: Record<string, string | string[]>;
  on(event: 'data', listener: (chunk: Buffer | string) => void): void;
  on(event: 'end', listener: () => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: 'aborted', listener: () => void): void;
}

export interface NetRequestLike {
  setHeader(name: string, value: string): void;
  write(chunk: string): void;
  end(): void;
  abort(): void;
  on(
    event: 'redirect',
    listener: (
      statusCode: number,
      method: string,
      redirectUrl: string,
      responseHeaders: Record<string, string[]>,
    ) => void,
  ): void;
  on(event: 'response', listener: (response: NetResponseLike) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: 'abort', listener: () => void): void;
}

export interface NetRequestOptions {
  method: string;
  url: string;
  /** Sin 'manual', Electron emite `redirect` pero la sigue igual, con Authorization incluida. */
  redirect: 'manual';
  session?: unknown;
}

export interface NetLike {
  request(options: NetRequestOptions): NetRequestLike;
}

export interface NetHttpOptions {
  session?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function normalizeHeaders(input: Record<string, string | string[] | undefined>): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input)) {
    if (value === undefined) continue;
    headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return headers;
}

export function hasAuthorizationHeader(headers: Record<string, string>): boolean {
  return Object.keys(headers).some((name) => name.toLowerCase() === 'authorization');
}

/**
 * Adaptador `HttpFn` sobre `net.request` para redirecciones manuales en Electron: el evento
 * `redirect` se devuelve como respuesta 30x sin seguirla y el error/abort posterior se ignora.
 */
export function createNetHttp(net: NetLike, options: NetHttpOptions = {}): HttpFn {
  const timeoutMs = options.timeoutMs ?? NET_HTTP_TIMEOUT_MS;
  return (req: HttpRequest): Promise<HttpResponse> => {
    if (options.signal?.aborted === true) {
      return Promise.reject(new Error(t('Petición cancelada: {host}.', { host: hostOf(req.url) })));
    }
    return new Promise<HttpResponse>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let request: NetRequestLike | null = null;

      const cleanup = (): void => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        options.signal?.removeEventListener('abort', onAbort);
      };
      const succeed = (response: HttpResponse): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(response);
      };
      const fail = (message: string, cause?: unknown): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(cause === undefined ? new Error(message) : new Error(message, { cause }));
      };
      const abortRequest = (): void => {
        try {
          request?.abort();
        } catch {
          // ya cerrada
        }
      };
      const onAbort = (): void => {
        if (settled) return;
        fail(t('Petición cancelada: {host}.', { host: hostOf(req.url) }));
        abortRequest();
      };

      try {
        request = net.request({
          method: req.method,
          url: req.url,
          redirect: 'manual',
          ...(options.session === undefined ? {} : { session: options.session }),
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        fail(t('No se pudo conectar con {host}: {detail}.', { host: hostOf(req.url), detail }), error);
        return;
      }

      try {
        for (const [name, value] of Object.entries(req.headers)) request.setHeader(name, value);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        fail(t('No se pudo conectar con {host}: {detail}.', { host: hostOf(req.url), detail }), error);
        abortRequest();
        return;
      }

      const failTransport = (detail: string, cause?: unknown): void => {
        if (settled) return;
        fail(t('No se pudo conectar con {host}: {detail}.', { host: hostOf(req.url), detail }), cause);
        abortRequest();
      };

      request.on('redirect', (statusCode, _method, redirectUrl, responseHeaders) => {
        const headers = normalizeHeaders(responseHeaders);
        headers['location'] = redirectUrl;
        succeed({ status: statusCode, headers, body: '' });
      });
      request.on('response', (response) => {
        const headers = normalizeHeaders(response.headers);
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => {
          if (settled) return;
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
        });
        response.on('end', () => {
          succeed({
            status: response.statusCode,
            headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', (error) => {
          failTransport(error.message, error);
        });
        response.on('aborted', () => {
          failTransport(t('respuesta interrumpida.'));
        });
      });
      request.on('error', (error) => {
        if (settled) return;
        failTransport(error.message, error);
      });
      request.on('abort', () => {
        if (settled) return;
        fail(t('Petición cancelada: {host}.', { host: hostOf(req.url) }));
      });

      options.signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        if (settled) return;
        fail(t('Tiempo de espera agotado al conectar con {host}.', { host: hostOf(req.url) }));
        abortRequest();
      }, timeoutMs);

      try {
        if (req.body !== undefined) request.write(req.body);
        request.end();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failTransport(detail, error);
      }
    });
  };
}

/** Carga Electron bajo demanda y devuelve sus servicios. */
export async function loadElectronRuntime(dataDir: string): Promise<ModuleRuntime> {
  const { dialog, ipcMain, nativeTheme, net, Notification, safeStorage, session, shell } = await import('electron');
  const activeNotifications = new Set<ElectronNotification>();

  const notify = (request: NotificationRequest): void => {
    const options: NotificationConstructorOptions = {
      title: request.title,
      body: request.body,
      silent: request.silent,
    };
    if (request.icon !== null) options.icon = request.icon;
    const notification = new Notification(options);
    activeNotifications.add(notification);
    const release = (): void => {
      activeNotifications.delete(notification);
    };
    notification.on('click', () => {
      release();
      request.onClick();
    });
    notification.on('close', release);
    notification.show();
  };

  const netHttp = createNetHttp(
    {
      request: (options) =>
        net.request(options as unknown as Parameters<typeof net.request>[0]) as unknown as NetRequestLike,
    },
    { session: session.defaultSession },
  );
  const fetchHttp: HttpFn = async (request) => {
    const response = await net.fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      // Sin Authorization (p. ej. suscripciones .ics) se conserva el seguimiento automático.
      redirect: 'follow',
    });
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { status: response.status, headers, body: await response.text() };
  };
  const http: HttpFn = (request) =>
    hasAuthorizationHeader(request.headers) ? netHttp(request) : fetchHttp(request);

  const crypto = await createHostCrypto(dataDir, safeStorageCrypto(safeStorage));

  return {
    ipcMain: ipcMain as unknown as IpcMainLike,
    http,
    crypto,
    notify,
    openExternal: (url) => shell.openExternal(url),
    pickOpenIcs: async (parent) => {
      const result = parent === null
        ? await dialog.showOpenDialog(openIcs())
        : await dialog.showOpenDialog(parent, openIcs());
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    pickSaveIcs: async (parent, defaultName) => {
      const options = saveIcs(defaultName);
      const result = parent === null
        ? await dialog.showSaveDialog(options)
        : await dialog.showSaveDialog(parent, options);
      return result.canceled ? null : result.filePath ?? null;
    },
    onThemeUpdated: (callback) => {
      nativeTheme.on('updated', callback);
      return () => {
        nativeTheme.removeListener('updated', callback);
      };
    },
    now: () => Date.now(),
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    random: (bytes) => webcrypto.getRandomValues(new Uint8Array(bytes)),
  };
}
