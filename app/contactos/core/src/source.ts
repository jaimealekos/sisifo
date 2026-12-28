// Contrato de las fuentes de contactos (CardDAV, Google, Graph) y tipos HTTP.

import type { Capabilities, ContactFields, StoredContact } from './model.ts';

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

export type HttpFn = (request: HttpRequest) => Promise<HttpResponse>;

export type SourceErrorKind =
  | 'auth'
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'rateLimit'
  | 'server'
  | 'network'
  | 'protocol';

export class SourceError extends Error {
  readonly kind: SourceErrorKind;
  readonly status: number | null;
  readonly retryAfterMs: number | null;

  constructor(
    kind: SourceErrorKind,
    message: string,
    status: number | null = null,
    retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = 'SourceError';
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface RemoteBook {
  remoteId: string;
  name: string;
  capabilities: Capabilities;
}

export interface ContactSource {
  listBooks(): Promise<RemoteBook[]>;
  /** remoteId → versión de todo lo que hay en la libreta. */
  listVersions(book: RemoteBook): Promise<Map<string, string | null>>;
  fetch(book: RemoteBook, remoteIds: string[]): Promise<Array<Omit<StoredContact, 'bookId'>>>;
  create(book: RemoteBook, fields: ContactFields): Promise<Omit<StoredContact, 'bookId'>>;
  /** Cómo quedarían estos campos al releerlos del servicio (tipos que no distingue, campos que no guarda). Sin red. */
  storedFields(book: RemoteBook, fields: ContactFields): ContactFields;
  /** `current` es coherente: `fields` es lo que se lee de `raw`. 'conflict' si la versión del servidor no es `current.version`, salvo `force`. */
  update(
    book: RemoteBook,
    current: Omit<StoredContact, 'bookId'>,
    fields: ContactFields,
    opts?: { force?: boolean },
  ): Promise<Omit<StoredContact, 'bookId'>>;
  remove(book: RemoteBook, remoteId: string, version: string | null): Promise<void>; // notFound = ya borrado, no lanza
}
