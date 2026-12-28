// Tipos HTTP y error de dominio del cliente CalDAV/WebDAV.

export interface HttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>; // claves en minúsculas
  body: string;
}

export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;

export type DavErrorKind = 'auth' | 'forbidden' | 'notFound' | 'conflict' | 'network' | 'server' | 'protocol';

export class DavError extends Error {
  readonly kind: DavErrorKind;
  readonly status: number | null;
  readonly url: string;

  constructor(kind: DavErrorKind, url: string, status: number | null, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'DavError';
    this.kind = kind;
    this.status = status;
    this.url = url;
  }
}

/** Cabecera Authorization Basic con usuario y contraseña en UTF-8. */
export function basicAuth(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}
