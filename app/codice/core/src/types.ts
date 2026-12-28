// Tipos e interfaces compartidos del núcleo de Codice.
// Ningún módulo los cambia sin cambiar antes docs/ARQUITECTURA.md y docs/protocolo.md.

/** UUID v4 en minúsculas generado por el cliente. */
export type FileId = string;

/** Estado actual de un fichero en el servidor (`File` del protocolo, en camelCase). */
export interface RemoteFile {
  id: FileId;
  path: string;
  version: number;
  hash: string;
  size: number;
  deleted: boolean;
  mtime: number;
  device: string;
  seq: number;
}

/** Una versión del historial de un fichero (`Version` del protocolo). */
export interface FileVersion {
  version: number;
  path: string;
  hash: string;
  size: number;
  deleted: boolean;
  mtime: number;
  device: string;
  seq: number;
  createdAt: number;
}

/** Respuesta de `GET /changes`. */
export interface ChangesPage {
  changes: RemoteFile[];
  seq: number;
  more: boolean;
  head: number;
}

export interface PutFileRequest {
  opId: string;
  baseVersion: number;
  path: string;
  hash: string;
  size: number;
  mtime: number;
}

export interface DeleteFileRequest {
  opId: string;
  baseVersion: number;
}

/**
 * Resultado de una escritura. Los conflictos 409 no son excepciones: el motor los resuelve.
 * `current` es el fichero vigente (version_conflict) o el que ocupa la ruta (path_conflict).
 */
export type WriteResult =
  | { ok: true; file: RemoteFile }
  | { ok: false; reason: 'version_conflict' | 'path_conflict'; current: RemoteFile };

/** Acceso al servidor para un vault concreto. Implementación: core-transport (HttpTransport). */
export interface SyncTransport {
  getChanges(since: number, limit?: number): Promise<ChangesPage>;
  /** Estado actual de un fichero por id (`GET /vaults/{vault}/files/{id}`). ServerError 404 file_not_found si no existe. */
  getFile(id: FileId): Promise<RemoteFile>;
  putFile(id: FileId, req: PutFileRequest): Promise<WriteResult>;
  deleteFile(id: FileId, req: DeleteFileRequest): Promise<WriteResult>;
  hasBlob(hash: string): Promise<boolean>;
  putBlob(hash: string, data: Uint8Array): Promise<void>;
  getBlob(hash: string): Promise<Uint8Array>;
  listVersions(id: FileId): Promise<FileVersion[]>;
  /**
   * Se suscribe a los avisos del WebSocket. `onHead` recibe el seq anunciado;
   * `onConnection` cada cambio de estado de la conexión. Reconecta solo.
   * Devuelve la función que cancela la suscripción y cierra la conexión.
   */
  subscribe(onHead: (seq: number) => void, onConnection: (connected: boolean) => void): () => void;
  /** Si la suscripción espera el retroceso de reconexión, conecta ya. */
  reconnectNow?(): void;
}

export interface FileStat {
  size: number;
  /** Milisegundos Unix (entero). */
  mtime: number;
}

/**
 * Carpeta del vault. Todas las rutas son relativas a la raíz, con `/` y ya normalizadas
 * (core-paths). Implementaciones: core-adapters-node, core-adapters-browser.
 */
export interface VaultFs {
  /** true si la raíz existe y se puede leer. Nunca lanza. */
  isAvailable(): Promise<boolean>;
  /** Todos los ficheros regulares, recursivo, sin enlaces simbólicos ni carpetas. */
  list(): Promise<Map<string, FileStat>>;
  /**
   * Rutas que no se pueden sincronizar por un problema del sistema (p. ej. dos nombres
   * en la misma carpeta con la misma forma NFC). Opcional. Se calcula en `list()`.
   */
  invalidPaths?(): Promise<{ path: string; reason: string }[]>;
  /** null si no existe. */
  stat(path: string): Promise<FileStat | null>;
  /** Lanza FileNotFoundError si no existe. */
  read(path: string): Promise<Uint8Array>;
  /** Escritura atómica (temporal + renombrado); crea las carpetas que falten. */
  write(path: string, data: Uint8Array): Promise<FileStat>;
  /** Crea las carpetas de destino; admite cambios solo de mayúsculas. Lanza FileNotFoundError si `from` no existe. */
  move(from: string, to: string): Promise<FileStat>;
  /** Mueve a `.trash/<path>` (reemplaza si ya existe allí). No hace nada si no existe. Borra las carpetas que queden vacías. */
  trash(path: string): Promise<void>;
}

/** Estado sincronizado de un fichero según este dispositivo. */
export interface IndexEntry {
  id: FileId;
  /** Ruta local actual del fichero sincronizado. */
  path: string;
  /** Versión del servidor sobre la que está el fichero local. 0 = creado aquí y aún no aceptado. */
  version: number;
  /** Hash de la versión `version` (la base). '' si version = 0. */
  hash: string;
  /** Tamaño y mtime locales observados cuando el disco coincidía con `hash`. 0 si version = 0. */
  size: number;
  mtime: number;
  /** op_id del cambio local pendiente; se conserva entre reintentos hasta que el servidor lo acepta. */
  opId?: string;
  /** Último éxito de sincronización de este fichero (ms epoch). Ausente en índices anteriores. */
  syncedAt?: number;
}

export interface IndexSnapshot {
  cursor: number;
  entries: IndexEntry[];
}

/** Cambios atómicos sobre el índice: o se aplican todos o ninguno. */
export interface IndexCommit {
  put?: IndexEntry[];
  remove?: FileId[];
  cursor?: number;
}

/** Índice local persistente. Implementaciones: core-adapters-node, core-adapters-browser. */
export interface IndexStore {
  load(): Promise<IndexSnapshot>;
  commit(batch: IndexCommit): Promise<void>;
}

/** Cambio local deducido por core-scanner comparando disco e índice. */
export type LocalChange =
  | { kind: 'created'; path: string; size: number; mtime: number }
  | { kind: 'modified'; entry: IndexEntry; hash: string; size: number; mtime: number }
  | { kind: 'moved'; entry: IndexEntry; path: string; size: number; mtime: number }
  | { kind: 'deleted'; entry: IndexEntry };

export interface ScanResult {
  changes: LocalChange[];
  /** Entradas cuyo contenido no cambió pero sí size/mtime: el motor las guarda tal cual. */
  touched: IndexEntry[];
  /** Rutas presentes en disco que no cumplen las reglas de ruta, con el motivo. No se sincronizan. */
  invalid: { path: string; reason: string }[];
}

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'blocked' | 'error';

export type SyncEvent =
  | { type: 'status'; status: SyncStatus }
  | { type: 'file-changed'; path: string }
  | { type: 'file-moved'; from: string; to: string }
  | { type: 'file-deleted'; path: string }
  | { type: 'conflict'; path: string; conflictPath: string }
  | { type: 'mass-delete'; paths: string[] }
  | { type: 'invalid-paths'; items: { path: string; reason: string }[] }
  | { type: 'error'; error: Error }
  | { type: 'log'; entry: SyncLogEntry }
  /** Avance del ciclo en curso. */
  | { type: 'progress'; done: number; total: number };

/** Acciones del registro de sincronización. */
export type SyncLogAction =
  | 'uploaded'
  | 'downloaded'
  | 'moved'
  | 'deleted-remote'
  | 'deleted-local'
  | 'merged'
  | 'conflict'
  | 'failed'
  | 'retry-ok'
  | 'excluded'
  | 'cycle-start'
  | 'cycle-end'
  | 'reset'
  | 'offline'
  | 'online';

export interface SyncLogEntry {
  /** ms epoch (clock.now()). */
  at: number;
  action: SyncLogAction;
  direction: 'up' | 'down' | 'none';
  path?: string;
  /** Destino en 'moved'; ruta de la copia en 'conflict'. */
  to?: string;
  bytes?: number;
  /** Una frase en castellano: motivo del fallo, resumen del ciclo… */
  detail?: string;
}

export type FileSyncKind = 'synced' | 'pending' | 'failed' | 'excluded' | 'conflict';

/** Estado de sincronización de un fichero del vault, para la vista de sincronización. */
export interface FileSyncState {
  path: string;
  kind: FileSyncKind;
  size: number;
  /** 0 si nunca se subió. */
  version: number;
  /** Último éxito (subida o bajada) de este fichero. */
  syncedAt?: number;
  /** Motivo en 'failed' y 'excluded'. */
  detail?: string;
  /** Intentos fallidos en 'failed'. */
  attempts?: number;
}

export interface SyncReport {
  pulled: number;
  pushed: number;
  conflicts: number;
  deletesBlocked: number;
}

export interface SyncEngineConfig {
  /** Espera tras notifyLocalChange antes de subir. Por defecto 1500. */
  pushDebounceMs: number;
  /** Espera tras un aviso del WebSocket antes de bajar. Por defecto 300. */
  pullDebounceMs: number;
  /** Ciclo periódico de seguridad. Por defecto 60000. */
  pollIntervalMs: number;
  /** Intervalo mínimo entre eventos `progress` dentro de un ciclo. Por defecto 150. */
  progressIntervalMs: number;
  /** Borrados locales en un mismo ciclo a partir de los cuales se frenan. Por defecto 20. */
  massDeleteThreshold: number;
  /** Rondas máximas bajar+subir dentro de un ciclo cuando hay conflictos 409. Por defecto 3. */
  maxRounds: number;
  /** Primer reintento tras error de red; se dobla hasta retryMaxMs. Por defecto 2000. */
  retryBaseMs: number;
  /** Por defecto 60000. */
  retryMaxMs: number;
  /** Tamaño de página de /changes. Por defecto 500. */
  changesPageSize: number;
  /** Nombre del dispositivo para las copias de conflicto. Por defecto 'dispositivo'. */
  deviceName: string;
}

export const DEFAULT_SYNC_CONFIG: SyncEngineConfig = {
  pushDebounceMs: 1500,
  pullDebounceMs: 300,
  pollIntervalMs: 60000,
  progressIntervalMs: 150,
  massDeleteThreshold: 20,
  maxRounds: 3,
  retryBaseMs: 2000,
  retryMaxMs: 60000,
  changesPageSize: 500,
  deviceName: 'dispositivo',
};

/** Reloj y temporizadores inyectables para las pruebas. */
export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface SyncEngineDeps {
  fs: VaultFs;
  index: IndexStore;
  transport: SyncTransport;
  config?: Partial<SyncEngineConfig>;
  clock?: Clock;
  /** Genera UUID v4. Por defecto crypto.randomUUID. */
  newId?: () => string;
}

export interface SyncEngine {
  readonly status: SyncStatus;
  /** Carga el índice, se suscribe al WebSocket, programa el sondeo y lanza un ciclo. */
  start(): Promise<void>;
  /** Cancela temporizadores y suscripción y espera a que termine el ciclo en curso. */
  stop(): Promise<void>;
  /** Ejecuta un ciclo completo ahora (o espera al que esté en curso y lanza otro). */
  syncNow(): Promise<SyncReport>;
  /** El editor guardó (o algo cambió en disco): programa un ciclo tras pushDebounceMs. */
  notifyLocalChange(path?: string): void;
  /** Autoriza en el siguiente ciclo los borrados frenados por massDeleteThreshold. */
  confirmDeletes(): void;
  /** Devuelve la función que quita el oyente. */
  on(listener: (event: SyncEvent) => void): () => void;
  /** Estado por fichero: carpeta cruzada con índice, fallos y último escaneo; ordenado por ruta. */
  fileStates(): Promise<FileSyncState[]>;
}
