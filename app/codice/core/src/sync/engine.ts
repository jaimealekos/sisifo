// Motor de sincronización: planifica ciclos, coordina bajada y subida y emite eventos.
//

import type {
  Clock,
  FileId,
  FileSyncState,
  IndexCommit,
  IndexEntry,
  SyncEngine,
  SyncEngineConfig,
  SyncEngineDeps,
  SyncEvent,
  SyncReport,
  SyncStatus,
  SyncTransport,
  VaultFs,
} from '../types.ts';
import { DEFAULT_SYNC_CONFIG } from '../types.ts';
import { NetworkError, VaultUnavailableError } from '../errors.ts';
import { locale, t } from '../i18n/index.ts';
import { checkPath, isSyncExcluded } from '../paths/paths.ts';
import { pull } from './pull.ts';
import { push } from './push.ts';

/** Fallo de un fichero concreto: se reintenta cuando vence `nextAt`. */
export interface FileFailure {
  reason: string;
  code: string;
  attempts: number;
  nextAt: number;
  direction: 'up' | 'down';
  remoteId?: string;
  /** Stat observado al fallar (dirección up): si cambia, se reintenta ya. */
  size?: number;
  mtime?: number;
}

/** Contadores y avisos de un ciclo concreto. */
export interface CycleState {
  pulled: number;
  pushed: number;
  conflicts: number;
  deletesBlocked: number;
  invalid: { path: string; reason: string }[];
  had409: boolean;
  /** El ciclo hizo algún trabajo real (emitió cycle-start/cycle-end). */
  didWork?: boolean;
  /** Fallos registrados en este ciclo. */
  failed?: number;
  /** El servidor perdió el estado: se vació el índice y hay que relanzar. */
  reset?: boolean;
  /** Progreso: trabajo conocido del ciclo. */
  progressTotal: number;
  /** Progreso: trabajo completado del ciclo (aplicado, descartado o fallido, todo cuenta). */
  progressDone: number;
}

/** Todo lo que necesitan las fases de bajada y subida del motor. */
export interface EngineContext {
  fs: VaultFs;
  transport: SyncTransport;
  config: SyncEngineConfig;
  entries: Map<FileId, IndexEntry>;
  failures: Map<string, FileFailure>;
  clock: Clock;
  newId: () => string;
  emit: (event: SyncEvent) => void;
  commit: (batch: IndexCommit) => Promise<void>;
  getCursor: () => number;
  markRerun: () => void;
  /** Marca el ciclo en curso como «con trabajo» y emite `cycle-start` la primera vez. */
  beginWork: () => void;
  consumeDeletesConfirmation: () => boolean;
  getMassDeleteNotice: () => string;
  setMassDeleteNotice: (notice: string) => void;
  /** Suma trabajo conocido al total del ciclo en curso y lo emite si corresponde. */
  addProgressTotal: (state: CycleState, amount: number) => void;
  /** Marca un cambio del ciclo en curso como procesado y lo emite si corresponde. */
  addProgressDone: (state: CycleState) => void;
}

/** Reruns consecutivos sin espera antes de dejar el siguiente al temporizador. */
const MAX_IMMEDIATE_RERUNS = 3;

function defaultClock(): Clock {
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
  };
}

function emptyState(): CycleState {
  return {
    pulled: 0,
    pushed: 0,
    conflicts: 0,
    deletesBlocked: 0,
    invalid: [],
    had409: false,
    didWork: false,
    failed: 0,
    reset: false,
    progressTotal: 0,
    progressDone: 0,
  };
}

/** Motivo legible por el que un fichero no se sincroniza; null si sí se sincroniza. */
function excludedReason(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.startsWith('.trash/')) return t('Papelera local');
  if (lower.startsWith('.codice/local/')) return t('Datos de este dispositivo');
  if (lower.startsWith('.codice/')) {
    const rest = lower.slice('.codice/'.length);
    if (rest.startsWith('workspace-') && rest.endsWith('.json') && !rest.includes('/')) {
      return t('Pestañas de este dispositivo');
    }
  }
  if (isSyncExcluded(path)) return t('No se sincroniza');
  const failure = checkPath(path);
  return failure === null ? null : failure.detail;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Crea el motor de sincronización. */
export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const config: SyncEngineConfig = { ...DEFAULT_SYNC_CONFIG, ...deps.config };
  const clock = deps.clock ?? defaultClock();
  const newId = deps.newId ?? (() => globalThis.crypto.randomUUID());

  const entries = new Map<FileId, IndexEntry>();
  const failures = new Map<string, FileFailure>();
  const listeners = new Set<(event: SyncEvent) => void>();
  let cursor = 0;
  let loaded = false;
  let status: SyncStatus = 'idle';
  let stopped = false;
  let rerun = false;
  let currentState: CycleState | null = null;
  let cyclePromise: Promise<SyncReport> | null = null;
  let unsubscribe: (() => void) | null = null;
  let deletesConfirmed = false;
  let massDeleteNotice = '';
  let lastInvalidNotice = '[]';
  let retryDelay = config.retryBaseMs;
  let wasOffline = false;
  let pushTimer: unknown = null;
  let pullTimer: unknown = null;
  let retryTimer: unknown = null;
  let pollTimer: unknown = null;
  let progressEmittedAt = Number.NEGATIVE_INFINITY;
  let lastProgressDone = -1;
  let lastProgressTotal = -1;

  function emit(event: SyncEvent): void {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // Una excepción en un oyente no rompe el motor.
      }
    }
  }

  function setStatus(next: SyncStatus): void {
    if (status === next) return;
    status = next;
    emit({ type: 'status', status: next });
  }

  let loadPromise: Promise<void> | null = null;

  /** Carga el índice una sola vez, aunque varias llamadas concurrentes la pidan a la vez. */
  async function ensureLoaded(): Promise<void> {
    if (loaded) return;
    if (loadPromise === null) {
      loadPromise = deps.index.load().then((snapshot) => {
        entries.clear();
        for (const entry of snapshot.entries) entries.set(entry.id, entry);
        cursor = snapshot.cursor;
        loaded = true;
      });
    }
    try {
      await loadPromise;
    } catch (error) {
      loadPromise = null; // permite reintentar una carga que falló
      throw error;
    }
  }

  async function commit(batch: IndexCommit): Promise<void> {
    await deps.index.commit(batch);
    if (batch.cursor !== undefined) cursor = batch.cursor;
  }

  /** Emite `progress` con `done` acotado al total; `force` salta el límite de intervalo. */
  function emitProgress(state: CycleState, force: boolean): void {
    if (state.progressTotal <= 0) return;
    const done = Math.min(state.progressDone, state.progressTotal);
    const total = state.progressTotal;
    const now = clock.now();
    if (!force && now - progressEmittedAt < config.progressIntervalMs) return;
    if (done === lastProgressDone && total === lastProgressTotal) return;
    progressEmittedAt = now;
    lastProgressDone = done;
    lastProgressTotal = total;
    emit({ type: 'progress', done, total });
  }

  function addProgressTotal(state: CycleState, amount: number): void {
    if (amount <= 0) return;
    state.progressTotal += amount;
    emitProgress(state, true);
  }

  function addProgressDone(state: CycleState): void {
    state.progressDone += 1;
    emitProgress(state, false);
  }

  /** Cierra el progreso: si hubo trabajo, emite una última vez con `done === total`. */
  function finishProgress(state: CycleState): void {
    if (state.progressTotal <= 0) return;
    state.progressDone = state.progressTotal;
    emitProgress(state, true);
  }

  const context: EngineContext = {
    fs: deps.fs,
    transport: deps.transport,
    config,
    entries,
    failures,
    clock,
    newId,
    emit,
    commit,
    getCursor: () => cursor,
    markRerun: () => {
      rerun = true;
    },
    beginWork: () => {
      if (currentState === null || currentState.didWork === true) return;
      currentState.didWork = true;
      emit({ type: 'log', entry: { at: clock.now(), action: 'cycle-start', direction: 'none' } });
    },
    consumeDeletesConfirmation: () => {
      const value = deletesConfirmed;
      deletesConfirmed = false;
      return value;
    },
    getMassDeleteNotice: () => massDeleteNotice,
    setMassDeleteNotice: (notice) => {
      massDeleteNotice = notice;
    },
    addProgressTotal,
    addProgressDone,
  };

  /** Comprueba que el vault es accesible y no aparece vacío con índice lleno. */
  async function checkVault(): Promise<void> {
    if (!(await deps.fs.isAvailable())) {
      throw new VaultUnavailableError(t('la carpeta no está accesible'));
    }
    const listed = await deps.fs.list();
    const hasRemoteEntries = [...entries.values()].some((entry) => entry.version > 0);
    if (listed.size === 0 && hasRemoteEntries) {
      throw new VaultUnavailableError(t('la carpeta aparece vacía'));
    }
  }

  function emitInvalid(state: CycleState): void {
    const notice = JSON.stringify(state.invalid.map((item) => [item.path, item.reason]));
    if (notice === lastInvalidNotice) return;
    lastInvalidNotice = notice;
    emit({ type: 'invalid-paths', items: state.invalid });
  }

  function scheduleRetry(): void {
    if (stopped) return;
    if (retryTimer !== null) clock.clearTimeout(retryTimer);
    retryTimer = clock.setTimeout(() => {
      retryTimer = null;
      launch();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, config.retryMaxMs);
  }

  /** Resumen del ciclo para el registro: «↑3 ↓1 · 2 con error · 0,8 s». */
  function cycleEndDetail(state: CycleState, startedAt: number): string {
    const elapsed = (clock.now() - startedAt) / 1000;
    const seconds = new Intl.NumberFormat(locale(), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(elapsed);
    const parts = [`↑${state.pushed} ↓${state.pulled}`];
    if (failures.size > 0) parts.push(t('{count} con error', { count: failures.size }));
    parts.push(t('{seconds} s', { seconds }));
    return parts.join(' · ');
  }

  async function runCycle(): Promise<SyncReport> {
    const state = emptyState();
    currentState = state;
    progressEmittedAt = Number.NEGATIVE_INFINITY;
    lastProgressDone = -1;
    lastProgressTotal = -1;
    const startedAt = clock.now();
    // Estado previo al ciclo: decide la transición offline/online (el ciclo pone `syncing`).
    const wasOfflineStatus = status === 'offline';
    setStatus('syncing');
    try {
      await ensureLoaded();
      await checkVault();
      for (let round = 0; round < config.maxRounds; round += 1) {
        await pull(context, state);
        if (state.reset === true) break;
        await push(context, state, { isLastRound: round === config.maxRounds - 1 });
        if (!state.had409) break;
      }
      finishProgress(state);
      emitInvalid(state);
      if (state.didWork === true) {
        emit({
          type: 'log',
          entry: { at: clock.now(), action: 'cycle-end', direction: 'none', detail: cycleEndDetail(state, startedAt) },
        });
      }
      if (wasOfflineStatus) {
        emit({ type: 'log', entry: { at: clock.now(), action: 'online', direction: 'none' } });
      }
      retryDelay = config.retryBaseMs;
      setStatus(state.deletesBlocked > 0 ? 'blocked' : 'idle');
      return {
        pulled: state.pulled,
        pushed: state.pushed,
        conflicts: state.conflicts,
        deletesBlocked: state.deletesBlocked,
      };
    } catch (error) {
      emit({ type: 'error', error: toError(error) });
      if (error instanceof NetworkError) {
        if (!wasOfflineStatus) {
          emit({ type: 'log', entry: { at: clock.now(), action: 'offline', direction: 'none' } });
        }
        setStatus('offline');
      } else {
        setStatus('error');
      }
      scheduleRetry();
      throw error;
    } finally {
      currentState = null;
    }
  }

  async function runCycles(): Promise<SyncReport> {
    let report: SyncReport = { pulled: 0, pushed: 0, conflicts: 0, deletesBlocked: 0 };
    let immediate = 0;
    do {
      rerun = false;
      report = await runCycle();
      if (rerun) immediate += 1;
    } while (rerun && !stopped && immediate < MAX_IMMEDIATE_RERUNS);
    if (rerun && !stopped) schedulePush();
    return report;
  }

  /**
   * Lanza un ciclo. `reconnect` solo es true en las rutas de reanudación (syncNow);
   * el sondeo, el reintento y el debounce no deben tocar la conexión.
   */
  function requestCycle(reconnect: boolean): Promise<SyncReport> {
    if (cyclePromise !== null) {
      rerun = true;
      return cyclePromise;
    }
    if (reconnect) deps.transport.reconnectNow?.();
    const promise = runCycles().finally(() => {
      cyclePromise = null;
    });
    cyclePromise = promise;
    return promise;
  }

  function syncNow(): Promise<SyncReport> {
    return requestCycle(true);
  }

  function launch(): void {
    if (stopped) return;
    requestCycle(false).catch(() => {
      // Los errores ya se emitieron como evento dentro del ciclo.
    });
  }

  function schedulePush(): void {
    if (stopped) return;
    if (pushTimer !== null) clock.clearTimeout(pushTimer);
    pushTimer = clock.setTimeout(() => {
      pushTimer = null;
      launch();
    }, config.pushDebounceMs);
  }

  function schedulePull(): void {
    if (stopped) return;
    if (pullTimer !== null) clock.clearTimeout(pullTimer);
    pullTimer = clock.setTimeout(() => {
      pullTimer = null;
      launch();
    }, config.pullDebounceMs);
  }

  function schedulePoll(): void {
    if (stopped) return;
    pollTimer = clock.setTimeout(() => {
      pollTimer = null;
      schedulePoll();
      launch();
    }, config.pollIntervalMs);
  }

  function onHead(seq: number): void {
    if (seq > cursor) schedulePull();
  }

  function onConnection(connected: boolean): void {
    if (!connected) {
      wasOffline = true;
      return;
    }
    if (wasOffline) {
      wasOffline = false;
      launch();
    }
  }

  /** Cruza el disco con el índice y los fallos y devuelve el estado por fichero, ordenado por ruta. */
  async function fileStates(): Promise<FileSyncState[]> {
    await ensureLoaded();
    const listed = await deps.fs.list();
    const entryByPath = new Map<string, IndexEntry>();
    for (const entry of entries.values()) entryByPath.set(entry.path, entry);
    const result = new Map<string, FileSyncState>();

    for (const [path, stat] of listed) {
      const excluded = excludedReason(path);
      if (excluded !== null) {
        result.set(path, { path, kind: 'excluded', size: stat.size, version: 0, detail: excluded });
        continue;
      }
      const failure = failures.get(path);
      const entry = entryByPath.get(path);
      if (failure !== undefined) {
        result.set(path, {
          path,
          kind: 'failed',
          size: stat.size,
          version: entry?.version ?? 0,
          detail: failure.reason,
          attempts: failure.attempts,
        });
      } else if (entry === undefined || entry.version === 0 || entry.opId !== undefined) {
        result.set(path, { path, kind: 'pending', size: stat.size, version: entry?.version ?? 0, syncedAt: entry?.syncedAt });
      } else {
        result.set(path, { path, kind: 'synced', size: stat.size, version: entry.version, syncedAt: entry.syncedAt });
      }
    }

    // Rutas que el sistema de ficheros declara inválidas (p. ej. colisión NFC): excluidas con su motivo.
    const invalid = deps.fs.invalidPaths === undefined ? [] : await deps.fs.invalidPaths();
    for (const item of invalid) {
      result.set(item.path, { path: item.path, kind: 'excluded', size: 0, version: 0, detail: item.reason });
    }

    for (const [path, failure] of failures) {
      if (result.has(path)) continue;
      const entry = entryByPath.get(path);
      result.set(path, {
        path,
        kind: 'failed',
        size: 0,
        version: entry?.version ?? 0,
        detail: failure.reason,
        attempts: failure.attempts,
      });
    }

    for (const entry of entries.values()) {
      if (result.has(entry.path)) continue;
      result.set(entry.path, { path: entry.path, kind: 'pending', size: 0, version: entry.version, syncedAt: entry.syncedAt });
    }

    return [...result.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }

  return {
    get status(): SyncStatus {
      return status;
    },
    async start(): Promise<void> {
      stopped = false;
      await ensureLoaded();
      if (unsubscribe === null) unsubscribe = deps.transport.subscribe(onHead, onConnection);
      schedulePoll();
      launch();
    },
    async stop(): Promise<void> {
      stopped = true;
      for (const timer of [pushTimer, pullTimer, retryTimer, pollTimer]) {
        if (timer !== null) clock.clearTimeout(timer);
      }
      pushTimer = null;
      pullTimer = null;
      retryTimer = null;
      pollTimer = null;
      if (unsubscribe !== null) {
        unsubscribe();
        unsubscribe = null;
      }
      if (cyclePromise !== null) {
        try {
          await cyclePromise;
        } catch {
          // El error ya se emitió; stop solo espera a que termine.
        }
      }
    },
    syncNow,
    notifyLocalChange(): void {
      schedulePush();
    },
    confirmDeletes(): void {
      deletesConfirmed = true;
    },
    fileStates,
    on(listener: (event: SyncEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
