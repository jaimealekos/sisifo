// Adaptador `HttpFn` sobre `fetch` con tiempo de espera de 30 s.
// Los errores de red se lanzan como `Error`; los clientes de `dav`/`oauth` los envuelven.

import { hostOf, type HttpFn, type HttpRequest, type HttpResponse } from '@memento/core';
import { t } from '../i18n/index.ts';

/** Tiempo máximo por petición. */
const REQUEST_TIMEOUT_MS = 30_000;

function hasAuthorization(headers: Record<string, string>): boolean {
  return Object.keys(headers).some((name) => name.toLowerCase() === 'authorization');
}

export function createHttpFn(fetchFn: typeof fetch = fetch): HttpFn {
  return async (req: HttpRequest): Promise<HttpResponse> => {
    const init: RequestInit = {
      method: req.method,
      headers: req.headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      // Con Authorization el cliente CalDAV sigue él las redirecciones y controla a qué host va la cabecera.
      redirect: hasAuthorization(req.headers) ? 'manual' : 'follow',
    };
    if (req.body !== undefined) init.body = req.body;
    let response: Response;
    try {
      response = await fetchFn(req.url, init);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(t('No se pudo conectar con {host}: {detail}.', { host: hostOf(req.url), detail }));
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { status: response.status, headers, body: await response.text() };
  };
}
