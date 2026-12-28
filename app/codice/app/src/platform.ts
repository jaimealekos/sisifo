// Frontera entre la interfaz (@codice/app) y la plataforma (Electron o PWA).
// La interfaz solo conoce estos tipos; platform-desktop y platform-pwa los implementan.
// Ningún módulo cambia este fichero sin cambiar antes docs/ARQUITECTURA.md.

import type {
  FileStat,
  FileSyncState,
  FileVersion,
  SyncEvent,
  SyncLogEntry,
  SyncReport,
  SyncStatus,
} from '@codice/core';

/** Modo de color elegido por el usuario. */
export type ColorMode = 'dark' | 'light' | 'system';

/** Vista con la que se abre una nota nueva en una pestaña. */
export type DefaultView = 'edit' | 'read';

/** Ajustes de este dispositivo; no viajan con el vault. */
export interface DeviceSettings {
  /** Nombre del dispositivo para copias de conflicto y workspace (p. ej. «PORTATIL», «iPhone»). Ajustes → Sincronización. */
  deviceName: string;
  /**
   * URL del servidor, sin barra final ni `/api/v1` (la plataforma lo añade al crear el transporte).
   * Escritorio: vacía (notas locales) hasta que el usuario pone su servidor. PWA: location.origin.
   */
  serverUrl: string;
  /** Por defecto 'dark'. */
  colorMode: ColorMode;
  /** Por defecto 'edit'. */
  defaultView: DefaultView;
  /** Zoom de la interfaz en porcentaje, de 80 a 200 en pasos de 10. Por defecto 100. Ajustes → Apariencia. */
  zoom: number;
  /** Columna de lectura de 680 px en editor y lector. Por defecto true. Ajustes → Editor. */
  readableLineLength: boolean;
  /** Corrector ortográfico del editor. Por defecto true. Ajustes → Editor. */
  spellcheck: boolean;
  /** Vaults conocidos, el más reciente primero. */
  recentVaults: VaultRef[];
  /**
   * Al arrancar, abrir el primero de `recentVaults`. Por defecto true; «Cerrar vault» lo pone a false
   * (la app arranca en la ventana «Vaults») y abrir cualquier vault lo vuelve a poner a true.
   */
  reopenLastVault: boolean;
}

/** Un vault conocido por este dispositivo. */
export interface VaultRef {
  /** Identificador local estable (UUID v4 generado al añadirlo). */
  localId: string;
  /** Nombre visible (carpeta en escritorio; nombre del vault remoto en la PWA). */
  name: string;
  /** Ruta absoluta de la carpeta en escritorio; null en la PWA. */
  folder: string | null;
  /** Vault del servidor al que está vinculado; null si solo es local. */
  remoteVaultId: string | null;
}

/** Vault que existe en el servidor (`VaultInfo` de `GET /vaults` en docs/protocolo.md). */
export interface RemoteVaultInfo {
  /** Identificador del vault en las rutas del protocolo (`/vaults/{vault}`): es su nombre. */
  id: string;
  /** Nombre visible; en la v1 del protocolo, igual que `id`. */
  name: string;
  /** Ficheros vivos (no borrados) en el servidor. */
  files: number;
}

/** Respuesta de `GET /whoami` del servidor. */
export interface ServerInfo {
  /** Usuario de Tailscale; `'dev'` en modo dev. */
  user: string;
  /** Nombre con que el servidor registra este dispositivo. */
  device: string;
  mode: 'tsnet' | 'dev';
}

/**
 * Resultado de comprobar una URL de servidor (Ajustes → Sincronización y «Conectar vault»).
 * Cada motivo de fallo tiene su texto en el diseño.
 */
export type ServerCheck =
  | { ok: true; info: ServerInfo }
  /** invalid-url: no es una URL https:// (o http:// a 127.0.0.1); unreachable: error de red o tiempo agotado;
   *  forbidden: 403 del servidor; not-codice: responde, pero no con el JSON de whoami. */
  | { ok: false; reason: 'invalid-url' | 'unreachable' | 'forbidden' | 'not-codice' };

/** Resultado de importar un ZIP de Notion. */
export interface NotionImportSummary {
  /** Carpeta nueva dentro del vault. */
  name: string;
  notes: number;
  files: number;
  /** Rutas del ZIP que no se pudieron leer del todo. */
  unreadable: string[];
}

/** Fichero importado desde el disco o el selector de archivos. */
export interface PickedFile {
  name: string;
  data: Uint8Array;
}

/**
 * Acontecimientos del vault abierto que la interfaz escucha.
 * Los de SyncEvent llegan tal cual del motor; en escritorio cruzan el IPC y el puente reconstruye
 * `{ type: 'error', error: Error }` con el mismo `name` y `message` (ver platform-desktop).
 */
export type VaultEvent =
  | SyncEvent
  /** Cambio visto por el vigilante de carpeta (solo escritorio) o hecho por otro componente; misma semántica que file-changed. */
  | { type: 'external-change'; path: string }
  /**
   * Descarga inicial de un vault recién vinculado (índice vacío al abrir): `done` cuenta los `file-changed`
   * del motor desde la apertura; `total` son los `files` de `listVaults` del núcleo en ese momento (aproximado:
   * `done` puede pasar de `total` si el vault crece mientras tanto). Se emite tras cada fichero y una última
   * vez con `done === total` al terminar el primer ciclo.
   */
  | { type: 'download-progress'; done: number; total: number };

/**
 * Vault abierto. Rutas relativas a la raíz, con `/`, normalizadas con core-paths.
 * Todas las operaciones de fichero pasan por aquí (nunca por el motor directamente).
 */
export interface VaultHost {
  readonly ref: VaultRef;
  /** Todos los ficheros regulares (incluye `.codice/` y `.trash/`; la interfaz filtra). */
  list(): Promise<Map<string, FileStat>>;
  stat(path: string): Promise<FileStat | null>;
  /** Lanza FileNotFoundError (de @codice/core) si no existe. */
  read(path: string): Promise<Uint8Array>;
  /** Escritura atómica; crea carpetas. No avisa al motor: el llamante llama a notifyLocalChange. */
  write(path: string, data: Uint8Array): Promise<FileStat>;
  move(from: string, to: string): Promise<FileStat>;
  /** Mueve a `.trash/`. */
  trash(path: string): Promise<void>;
  /**
   * URL síncrona para <img src> de un fichero del vault.
   * Escritorio: protocolo `codice-vault://<localId>/<ruta codificada>` servido por el proceso principal.
   * PWA: `/vault-file/<localId>/<ruta codificada>` servido por el service worker desde OPFS.
   */
  resourceUrl(path: string): string;
  /** Avisa al motor de que algo cambió en local (tras write, move o trash). */
  notifyLocalChange(path?: string): void;
  /** Estado actual; 'offline' si el vault no está vinculado a un servidor. */
  readonly syncStatus: SyncStatus;
  /** Número de cambios locales pendientes de subir, o 0 si no se sabe. */
  pendingCount(): Promise<number>;
  syncNow(): Promise<SyncReport>;
  confirmDeletes(): void;
  /** Versiones de un fichero sincronizado, la más reciente primero; [] si no está vinculado o el fichero aún no se subió. */
  listVersions(path: string): Promise<FileVersion[]>;
  /** Contenido de una versión por su hash. Lanza si no hay conexión. */
  readVersion(hash: string): Promise<Uint8Array>;
  /** Registro de sincronización de este dispositivo, el más antiguo primero. */
  syncLog(): Promise<SyncLogEntry[]>;
  /** Estado de sincronización por fichero, ordenado por ruta; [] si el vault no está vinculado. */
  syncFiles(): Promise<FileSyncState[]>;
  /** Devuelve la función que quita el oyente. */
  on(listener: (event: VaultEvent) => void): () => void;
  /** Para el motor y el vigilante y suelta recursos. */
  close(): Promise<void>;
}

/** Servicios de la plataforma. Uno por proceso de interfaz. */
export interface Platform {
  readonly kind: 'desktop' | 'pwa';
  loadSettings(): Promise<DeviceSettings>;
  saveSettings(settings: DeviceSettings): Promise<void>;
  /** Abre un vault conocido. Lanza VaultUnavailableError (de @codice/core) si la carpeta no existe. */
  openVault(ref: VaultRef): Promise<VaultHost>;
  /**
   * Escritorio: elige una carpeta con el diálogo del sistema y devuelve su VaultRef (sin vincular y sin añadirlo
   * a recientes: eso lo hace ui-shell con saveSettings); null si se cancela. «Crear vault» y «Conectar vault» usan
   * solo `folder` como ubicación. PWA: null.
   */
  pickFolder(): Promise<VaultRef | null>;
  /**
   * Escritorio: crea la carpeta vacía `<parentFolder>/<name>` (sin diálogo) y devuelve su VaultRef sin vincular;
   * lanza Error si ya existe.
   * PWA: ignora `parentFolder`, crea el vault en el servidor (`createRemoteVault`) y lo vincula (`linkVault(null, …)`).
   */
  createVault(parentFolder: string, name: string): Promise<VaultRef>;
  /** Comprueba `url` con `GET <url>/api/v1/whoami`. Nunca lanza: el fallo va en el resultado. */
  checkServer(url: string): Promise<ServerCheck>;
  /** Vaults del servidor configurado, por nombre. Lanza NetworkError (de @codice/core) si no hay conexión. */
  listRemoteVaults(): Promise<RemoteVaultInfo[]>;
  /** Crea un vault en el servidor (POST /vaults). */
  createRemoteVault(name: string): Promise<RemoteVaultInfo>;
  /**
   * Borra un vault del servidor (DELETE /vaults/{vault}) con sus ficheros e historial; no toca carpetas locales.
   * Lanza ServerError 404 vault_not_found si no existe.
   */
  deleteRemoteVault(name: string): Promise<void>;
  /**
   * Vincula un vault local con uno remoto (escribe `.codice/local/link.json`).
   * PWA, con ref null: crea el vault local y lo vincula (descarga en la primera sincronización).
   */
  linkVault(ref: VaultRef | null, remote: RemoteVaultInfo): Promise<VaultRef>;
  /** Quita el vault de la lista de recientes (no borra ficheros). */
  forgetVault(localId: string): Promise<void>;
  /** Selector de fichero del sistema filtrado por extensiones (p. ej. ['.css']); null si se cancela. */
  pickFile(extensions: string[]): Promise<PickedFile | null>;
  /** Escritorio: muestra la ruta en el Explorador de Windows. PWA: no existe (undefined). */
  revealInSystem?(vault: VaultHost, path: string): Promise<void>;
  /**
   * Escritorio: pide dónde guardar; si no se cancela, espera a `prepare` (monta lo que se imprime) e imprime
   * la página a PDF. Devuelve la ruta guardada o null. PWA: no existe.
   */
  exportPdf?(suggestedName: string, prepare: () => Promise<void>): Promise<string | null>;
  /** Escritorio: muestra en el Explorador el último PDF exportado. */
  revealExportedPdf?(): Promise<void>;
  /**
   * Escritorio: pide un ZIP de Notion y lo importa en una carpeta nueva del vault; null si se cancela.
   * PWA: no existe.
   */
  importNotion?(vault: VaultHost, onProgress: (done: number, total: number) => void): Promise<NotionImportSummary | null>;
  /** Corta la importación en curso y borra lo que llevara escrito. */
  cancelNotionImport?(): Promise<void>;
  /** Abre una URL externa en el navegador del sistema. */
  openExternal(url: string): Promise<void>;
  /** Controles de ventana sin marco (solo escritorio). */
  window?: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    onMaximizedChange(listener: (maximized: boolean) => void): () => void;
  };
  /** Se llama antes de cerrar la app para que la interfaz guarde lo pendiente. Devuelve la función que quita el oyente. */
  onBeforeQuit(listener: () => Promise<void>): () => void;
  /** Escritorio: petición del anfitrión para abrir una nota (búsqueda de la suite o tarea de nota). */
  onOpenNote?(listener: (path: string) => void): () => void;
  /** Versión de la app (package.json). */
  readonly appVersion: string;
}
