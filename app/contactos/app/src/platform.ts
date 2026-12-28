// Contrato IPC entre el proceso principal de Contactos y su interfaz (`window.contactos`).
// Solo tipos. Los errores llegan como `Error` con `message` listo para mostrar.

import type { Capabilities, ContactFields } from '@contactos/core';

export type WindowAction = 'minimize' | 'maximize' | 'close';
/** `open`: hay algo esperando en `takeOpenRequest`. */
export type CommandName = 'new-contact' | 'add-account' | 'sync' | 'search' | 'open';

/** Lo que la suite ha pedido abrir: un resultado de la búsqueda o un `.vcf` de Windows. */
export type OpenRequest =
  | { type: 'contact'; bookId: string; remoteId: string }
  | { type: 'vcf'; id: string; file: string; names: string[]; skipped: number };

export type ProviderId = 'google' | 'microsoft' | 'icloud' | 'fastmail' | 'nextcloud' | 'zoho' | 'synology' | 'carddav';

/** Contacto tal como se ve: sin el original del servicio ni la foto. */
export interface ContactView {
  bookId: string;
  remoteId: string;
  fields: ContactFields;
  photo: string | null;
  /** null si está al día; el texto de `failed` explica por qué no sube. */
  pending: { state: 'waiting' } | { state: 'failed'; message: string } | null;
}

export interface BookView {
  id: string;
  accountId: string;
  name: string;
  visible: boolean;
  capabilities: Capabilities;
}

export type AccountState = 'idle' | 'syncing' | 'offline' | 'needsAuth' | 'error';

export interface AccountView {
  id: string;
  provider: ProviderId;
  /** Correo o usuario. */
  label: string;
  state: AccountState;
  /** Texto para `offline`, `needsAuth` y `error`; '' en los demás. */
  message: string;
  lastSync: number | null;
}

export interface ConflictView {
  id: string;
  name: string;
  at: number;
}

export interface ContactosSettings {
  sortBy: 'given' | 'family';
  /** ID de cliente OAuth propios del usuario; '' si no hay. */
  googleClientId: string;
  googleClientSecret: string;
  microsoftClientId: string;
  /** Contraseñas legibles tras reinstalar Windows (clave en la carpeta de datos). */
  portableSecrets: boolean;
}

export interface Snapshot {
  accounts: AccountView[];
  books: BookView[];
  contacts: ContactView[];
  conflicts: ConflictView[];
  settings: ContactosSettings;
  /** false: Windows no puede cifrar y las contraseñas se piden en cada arranque. */
  secretsPersist: boolean;
}

export interface CardDavCredentials {
  provider: ProviderId;
  server: string;
  username: string;
  password: string;
}

export interface ContactosApi {
  getSnapshot(): Promise<Snapshot>;
  /** id → URL data:; las desconocidas se omiten. */
  getPhotos(ids: string[]): Promise<Record<string, string>>;
  /** Comprueba el acceso, crea la cuenta con todas sus libretas y sincroniza. Devuelve su id. */
  addCardDav(credentials: CardDavCredentials): Promise<string>;
  /** Abre el navegador y espera el permiso. */
  addOAuth(provider: 'google' | 'microsoft'): Promise<string>;
  cancelOAuth(): Promise<void>;
  /** Renueva el acceso de una cuenta: contraseña en CardDAV; en OAuth se pasa null y se abre el navegador. */
  reconnect(accountId: string, password: string | null): Promise<void>;
  /** Olvida la cuenta y su copia local; no borra nada del servicio. */
  removeAccount(accountId: string): Promise<void>;
  setBookVisible(bookId: string, visible: boolean): Promise<void>;
  /** Devuelve el remoteId (provisional hasta que suba). */
  createContact(bookId: string, fields: ContactFields): Promise<string>;
  updateContact(bookId: string, remoteId: string, fields: ContactFields): Promise<void>;
  removeContact(bookId: string, remoteId: string): Promise<void>;
  reapplyConflict(id: string): Promise<void>;
  dismissConflict(id: string): Promise<void>;
  syncNow(): Promise<void>;
  updateSettings(patch: Partial<ContactosSettings>): Promise<void>;
  /** Elige un `.vcf` y añade sus contactos a la libreta. null si se cancela. */
  importVcf(bookId: string): Promise<{ added: number; skipped: number } | null>;
  /** Siguiente petición de abrir, por orden; null si no queda ninguna. */
  takeOpenRequest(): Promise<OpenRequest | null>;
  /** Añade a la libreta los contactos de un `.vcf` recibido por `takeOpenRequest`. */
  importOpened(id: string, bookId: string): Promise<{ added: number; skipped: number }>;
  /** Guarda en un `.vcf` los contactos de las libretas indicadas. null si se cancela. */
  exportVcf(bookIds: string[]): Promise<number | null>;
  /** Abre `mailto:`, `tel:` o `https:`; cualquier otro esquema se rechaza. */
  openLink(url: string): Promise<void>;
  onSnapshot(cb: (snapshot: Snapshot) => void): () => void;
  onCommand(cb: (command: CommandName) => void): () => void;
  onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  windowControl(action: WindowAction): void;
}
