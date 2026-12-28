// Implementación de SyncTransport sobre fetch y WebSocket (docs/protocolo.md).

import { NetworkError, ServerError } from '../errors.ts';
import { t } from '../i18n/index.ts';
import type {
  ChangesPage,
  DeleteFileRequest,
  FileId,
  FileVersion,
  PutFileRequest,
  RemoteFile,
  SyncTransport,
  WriteResult,
} from '../types.ts';

/** Tiempo máximo por petición HTTP. */
export const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_CHANGES_LIMIT = 500;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;

export interface HttpTransportOptions {
  /** Raíz del API, p. ej. 'https://codice.tail1234.ts.net/api/v1' (sin barra final; si la trae, se quita). */
  baseUrl: string;
  vault: string;
  /** Valor de X-Codice-Device (y ?device= en el WebSocket). */
  device: string;
  /** Por defecto globalThis.fetch. */
  fetch?: typeof fetch;
  /** Constructor de WebSocket. Por defecto globalThis.WebSocket. */
  WebSocket?: new (url: string) => WebSocketLike;
  /** Tiempo máximo por petición. Por defecto 30000 ms (constante DEFAULT_TIMEOUT_MS). */
  timeoutMs?: number;
  /** Reconexión del WebSocket: espera inicial 1000 ms, se dobla hasta 30000 ms (constantes con nombre). */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/** Subconjunto de WebSocket que se usa. */
export interface WebSocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(): void;
}

interface RequestDeps {
  fetchImpl: typeof fetch;
  timeoutMs: number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function defaultSetTimeout(fn: () => void, ms: number): unknown {
  return globalThis.setTimeout(fn, ms);
}

function defaultClearTimeout(handle: unknown): void {
  globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function requiredString(r: Record<string, unknown>, field: string, status: number): string {
  const value = r[field];
  if (typeof value !== 'string') {
    throw new ServerError(status, 'unknown', t('respuesta inválida: falta el campo «{field}» o no es texto', { field }));
  }
  return value;
}

function requiredNumber(r: Record<string, unknown>, field: string, status: number): number {
  const value = r[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ServerError(status, 'unknown', t('respuesta inválida: falta el campo «{field}» o no es un número', { field }));
  }
  return value;
}

function requiredBoolean(r: Record<string, unknown>, field: string, status: number): boolean {
  const value = r[field];
  if (typeof value !== 'boolean') {
    throw new ServerError(status, 'unknown', t('respuesta inválida: falta el campo «{field}» o no es booleano', { field }));
  }
  return value;
}

function remoteFileFromJson(raw: unknown, status: number): RemoteFile {
  const r = asRecord(raw);
  return {
    id: requiredString(r, 'id', status),
    path: requiredString(r, 'path', status),
    version: requiredNumber(r, 'version', status),
    hash: requiredString(r, 'hash', status),
    size: requiredNumber(r, 'size', status),
    deleted: requiredBoolean(r, 'deleted', status),
    mtime: requiredNumber(r, 'mtime', status),
    device: requiredString(r, 'device', status),
    seq: requiredNumber(r, 'seq', status),
  };
}

function fileVersionFromJson(raw: unknown, status: number): FileVersion {
  const r = asRecord(raw);
  return {
    version: requiredNumber(r, 'version', status),
    path: requiredString(r, 'path', status),
    hash: requiredString(r, 'hash', status),
    size: requiredNumber(r, 'size', status),
    deleted: requiredBoolean(r, 'deleted', status),
    mtime: requiredNumber(r, 'mtime', status),
    device: requiredString(r, 'device', status),
    seq: requiredNumber(r, 'seq', status),
    createdAt: requiredNumber(r, 'created_at', status),
  };
}

function vaultInfoFromJson(raw: unknown, status: number): { name: string; seq: number; files: number } {
  const r = asRecord(raw);
  return {
    name: requiredString(r, 'name', status),
    seq: requiredNumber(r, 'seq', status),
    files: requiredNumber(r, 'files', status),
  };
}

function putFileBody(req: PutFileRequest): Record<string, unknown> {
  return {
    op_id: req.opId,
    base_version: req.baseVersion,
    path: req.path,
    hash: req.hash,
    size: req.size,
    mtime: req.mtime,
  };
}

function deleteFileBody(req: DeleteFileRequest): Record<string, unknown> {
  return { op_id: req.opId, base_version: req.baseVersion };
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    if (value !== null && typeof value === 'object') return value as Record<string, unknown>;
  } catch {
    // Cuerpo no JSON: se conserva el texto para el mensaje del error.
  }
  return null;
}

function serverErrorFrom(res: Response, text: string): ServerError {
  const json = parseJson(text);
  const code = json !== null && typeof json.code === 'string' ? json.code : 'unknown';
  const message = json !== null && typeof json.message === 'string' ? json.message : text;
  return new ServerError(res.status, code, message);
}

function networkError(error: unknown, timedOut: boolean): NetworkError {
  if (timedOut) return new NetworkError(t('tiempo de espera agotado'), { cause: error });
  const detail = error instanceof Error ? error.message : String(error);
  return new NetworkError(detail, { cause: error });
}

/**
 * Petición con cabecera de dispositivo y tiempo máximo (AbortController + temporizador).
 * El temporizador sigue vivo mientras `read` consume el cuerpo: un corte o un timeout
 * a mitad de cuerpo también dan NetworkError.
 */
async function request<T>(
  deps: RequestDeps,
  url: string,
  init: RequestInit,
  read: (res: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = deps.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, deps.timeoutMs);
  try {
    const res = await deps.fetchImpl(url, { ...init, signal: controller.signal });
    return await read(res);
  } catch (error) {
    throw networkError(error, timedOut);
  } finally {
    deps.clearTimeout(timer);
  }
}

function requestText(deps: RequestDeps, url: string, init: RequestInit): Promise<{ res: Response; text: string }> {
  return request(deps, url, init, async (res) => ({ res, text: await res.text() }));
}

function requestBytes(deps: RequestDeps, url: string, init: RequestInit): Promise<{ res: Response; bytes: Uint8Array }> {
  return request(deps, url, init, async (res) => ({ res, bytes: new Uint8Array(await res.arrayBuffer()) }));
}

function transportDeps(opts: {
  fetch?: typeof fetch;
  timeoutMs?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}): RequestDeps {
  return {
    // Envuelto: los navegadores lanzan «Illegal invocation» si fetch se llama con otro `this`.
    fetchImpl: opts.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    setTimeout: opts.setTimeout ?? defaultSetTimeout,
    clearTimeout: opts.clearTimeout ?? defaultClearTimeout,
  };
}

export class HttpTransport implements SyncTransport {
  private readonly baseUrl: string;
  private readonly vault: string;
  private readonly device: string;
  private readonly WebSocketImpl: new (url: string) => WebSocketLike;
  private readonly deps: RequestDeps;
  /** Reanuda ya la suscripción activa si espera el retroceso. */
  private reconnect: (() => void) | null = null;

  constructor(opts: HttpTransportOptions) {
    this.baseUrl = normalizeBaseUrl(opts.baseUrl);
    this.vault = opts.vault;
    this.device = opts.device;
    this.WebSocketImpl = opts.WebSocket ?? (globalThis.WebSocket as unknown as new (url: string) => WebSocketLike);
    this.deps = transportDeps(opts);
  }

  private vaultUrl(): string {
    return `${this.baseUrl}/vaults/${encodeURIComponent(this.vault)}`;
  }

  private deviceHeaders(): Record<string, string> {
    return { 'X-Codice-Device': this.device };
  }

  private jsonHeaders(): Record<string, string> {
    return { 'X-Codice-Device': this.device, 'Content-Type': 'application/json' };
  }

  /** 200 → {ok:true,file}; 409 de conflicto → {ok:false,reason,current}; otro estado → ServerError. */
  private writeResult(res: Response, text: string): WriteResult {
    if (res.status === 409) {
      const json = parseJson(text);
      const code = json?.code;
      if (code === 'version_conflict' || code === 'path_conflict') {
        return { ok: false, reason: code, current: remoteFileFromJson(json?.current, res.status) };
      }
      const message = json !== null && typeof json.message === 'string' ? json.message : text;
      throw new ServerError(409, typeof code === 'string' ? code : 'unknown', message);
    }
    if (!res.ok) throw serverErrorFrom(res, text);
    const json = parseJson(text);
    if (json === null) throw new ServerError(res.status, 'unknown', t('respuesta inválida: el cuerpo no es JSON'));
    return { ok: true, file: remoteFileFromJson(json.file, res.status) };
  }

  async getChanges(since: number, limit = DEFAULT_CHANGES_LIMIT): Promise<ChangesPage> {
    const { res, text } = await requestText(this.deps, `${this.vaultUrl()}/changes?since=${since}&limit=${limit}`, {
      method: 'GET',
      headers: this.deviceHeaders(),
    });
    if (!res.ok) throw serverErrorFrom(res, text);
    const json = parseJson(text);
    if (json === null) throw new ServerError(res.status, 'unknown', t('respuesta inválida: el cuerpo no es JSON'));
    const rawChanges = json.changes;
    if (!Array.isArray(rawChanges)) {
      throw new ServerError(res.status, 'unknown', t('respuesta inválida: falta el campo «changes» o no es una lista'));
    }
    return {
      changes: rawChanges.map((item) => remoteFileFromJson(item, res.status)),
      seq: requiredNumber(json, 'seq', res.status),
      more: requiredBoolean(json, 'more', res.status),
      head: requiredNumber(json, 'head', res.status),
    };
  }

  async getFile(id: FileId): Promise<RemoteFile> {
    const { res, text } = await requestText(this.deps, `${this.vaultUrl()}/files/${id}`, {
      method: 'GET',
      headers: this.deviceHeaders(),
    });
    if (!res.ok) throw serverErrorFrom(res, text);
    const json = parseJson(text);
    if (json === null) throw new ServerError(res.status, 'unknown', t('respuesta inválida: el cuerpo no es JSON'));
    return remoteFileFromJson(json, res.status);
  }

  async putFile(id: FileId, req: PutFileRequest): Promise<WriteResult> {
    const { res, text } = await requestText(this.deps, `${this.vaultUrl()}/files/${id}`, {
      method: 'PUT',
      headers: this.jsonHeaders(),
      body: JSON.stringify(putFileBody(req)),
    });
    return this.writeResult(res, text);
  }

  async deleteFile(id: FileId, req: DeleteFileRequest): Promise<WriteResult> {
    const { res, text } = await requestText(this.deps, `${this.vaultUrl()}/files/${id}`, {
      method: 'DELETE',
      headers: this.jsonHeaders(),
      body: JSON.stringify(deleteFileBody(req)),
    });
    return this.writeResult(res, text);
  }

  async hasBlob(hash: string): Promise<boolean> {
    const { res, text } = await requestText(this.deps, `${this.baseUrl}/blobs/${hash}`, {
      method: 'HEAD',
      headers: this.deviceHeaders(),
    });
    if (res.status === 200) return true;
    if (res.status === 404) return false;
    throw serverErrorFrom(res, text);
  }

  async putBlob(hash: string, data: Uint8Array): Promise<void> {
    const { res, text } = await requestText(this.deps, `${this.baseUrl}/blobs/${hash}`, {
      method: 'PUT',
      headers: { ...this.deviceHeaders(), 'Content-Type': 'application/octet-stream' },
      body: data as BodyInit,
    });
    if (res.status === 200 || res.status === 201) return;
    throw serverErrorFrom(res, text);
  }

  async getBlob(hash: string): Promise<Uint8Array> {
    const { res, bytes } = await requestBytes(this.deps, `${this.baseUrl}/blobs/${hash}`, {
      method: 'GET',
      headers: this.deviceHeaders(),
    });
    if (!res.ok) throw serverErrorFrom(res, new TextDecoder().decode(bytes));
    return bytes;
  }

  async listVersions(id: FileId): Promise<FileVersion[]> {
    const { res, text } = await requestText(this.deps, `${this.vaultUrl()}/files/${id}/versions`, {
      method: 'GET',
      headers: this.deviceHeaders(),
    });
    if (!res.ok) throw serverErrorFrom(res, text);
    const json = parseJson(text);
    if (json === null) throw new ServerError(res.status, 'unknown', t('respuesta inválida: el cuerpo no es JSON'));
    const rawVersions = json.versions;
    if (!Array.isArray(rawVersions)) {
      throw new ServerError(res.status, 'unknown', t('respuesta inválida: falta el campo «versions» o no es una lista'));
    }
    return rawVersions.map((item) => fileVersionFromJson(item, res.status));
  }

  /** Si la suscripción espera el retroceso, cancela la espera y conecta ya; si no, no hace nada. */
  reconnectNow(): void {
    this.reconnect?.();
  }

  subscribe(onHead: (seq: number) => void, onConnection: (connected: boolean) => void): () => void {
    let cancelled = false;
    let reconnectDelay = RECONNECT_BASE_MS;
    let timer: unknown = null;
    let socket: WebSocketLike | null = null;

    const eventsUrl = (): string => {
      const wsBase = this.baseUrl.replace(/^http/, 'ws');
      return `${wsBase}/vaults/${encodeURIComponent(this.vault)}/events?device=${encodeURIComponent(this.device)}`;
    };

    const scheduleReconnect = (): void => {
      if (cancelled) return;
      timer = this.deps.setTimeout(() => {
        timer = null;
        reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
        open();
      }, reconnectDelay);
    };

    const open = (): void => {
      if (cancelled) return;
      let ws: WebSocketLike;
      try {
        ws = new this.WebSocketImpl(eventsUrl());
      } catch {
        // El constructor del WebSocket falló: se trata como un cierre y se reprograma.
        onConnection(false);
        scheduleReconnect();
        return;
      }
      socket = ws;
      ws.onopen = () => {
        if (cancelled) return;
        reconnectDelay = RECONNECT_BASE_MS;
        onConnection(true);
      };
      ws.onmessage = (ev) => {
        if (cancelled) return;
        let message: unknown;
        try {
          message = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (message !== null && typeof message === 'object') {
          const record = message as Record<string, unknown>;
          if (record.type === 'head' && typeof record.seq === 'number') onHead(record.seq);
        }
      };
      ws.onclose = () => {
        if (cancelled) return;
        onConnection(false);
        if (cancelled) return;
        scheduleReconnect();
      };
    };

    /** Cancela el retroceso pendiente, lo reinicia a la base y conecta ya. */
    const reconnectNow = (): void => {
      if (cancelled || timer === null) return;
      this.deps.clearTimeout(timer);
      timer = null;
      reconnectDelay = RECONNECT_BASE_MS;
      open();
    };

    this.reconnect = reconnectNow;
    open();

    return () => {
      if (cancelled) return;
      cancelled = true;
      if (this.reconnect === reconnectNow) this.reconnect = null;
      if (timer !== null) {
        this.deps.clearTimeout(timer);
        timer = null;
      }
      if (socket !== null) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
        socket.close();
        socket = null;
      }
    };
  }
}

/** Funciones de API que no son de un vault concreto (para el selector de vault). */
export async function listVaults(
  opts: Pick<HttpTransportOptions, 'baseUrl' | 'device' | 'fetch' | 'timeoutMs'>,
): Promise<{ name: string; seq: number; files: number }[]> {
  const { res, text } = await requestText(transportDeps(opts), `${normalizeBaseUrl(opts.baseUrl)}/vaults`, {
    method: 'GET',
    headers: { 'X-Codice-Device': opts.device },
  });
  if (!res.ok) throw serverErrorFrom(res, text);
  const json = parseJson(text);
  if (json === null) throw new ServerError(res.status, 'unknown', t('respuesta inválida: el cuerpo no es JSON'));
  const rawVaults = json.vaults;
  if (!Array.isArray(rawVaults)) {
    throw new ServerError(res.status, 'unknown', t('respuesta inválida: falta el campo «vaults» o no es una lista'));
  }
  return rawVaults.map((item) => vaultInfoFromJson(item, res.status));
}

export async function createVault(
  opts: Pick<HttpTransportOptions, 'baseUrl' | 'device' | 'fetch' | 'timeoutMs'>,
  name: string,
): Promise<{ name: string; seq: number; files: number }> {
  const { res, text } = await requestText(transportDeps(opts), `${normalizeBaseUrl(opts.baseUrl)}/vaults`, {
    method: 'POST',
    headers: { 'X-Codice-Device': opts.device, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw serverErrorFrom(res, text);
  const json = parseJson(text);
  if (json === null) throw new ServerError(res.status, 'unknown', t('respuesta inválida: el cuerpo no es JSON'));
  return vaultInfoFromJson(json, res.status);
}

/** Borra un vault del servidor (DELETE /vaults/{nombre}); 204 sin cuerpo → void. */
export async function deleteVault(
  opts: Pick<HttpTransportOptions, 'baseUrl' | 'device' | 'fetch' | 'timeoutMs'>,
  name: string,
): Promise<void> {
  const { res, text } = await requestText(
    transportDeps(opts),
    `${normalizeBaseUrl(opts.baseUrl)}/vaults/${encodeURIComponent(name)}`,
    { method: 'DELETE', headers: { 'X-Codice-Device': opts.device } },
  );
  if (res.status === 204) return;
  throw serverErrorFrom(res, text);
}
