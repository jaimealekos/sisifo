// Orquestación de quitar y poner apps en caliente, comprobación de carpetas,
// reintentos y arranque, con todas las dependencias inyectadas (sin Electron).

import type { AppEntry } from './registry.ts';
import type { AppModule, AppStatus } from './suite-contract.ts';
import { nextRetryAt } from './folder-wait.ts';
import { t } from './i18n/index.ts';
import { cancelThemeWatch } from './theme-watch.ts';

export type AppState = 'starting' | 'waiting' | 'ready' | 'locked' | 'error';

export interface AppRuntime {
  entry: AppEntry;
  module: AppModule;
  state: AppState;
  status: AppStatus;
  lockedPid?: number;
  error?: string;
  wired: boolean;
  watching: boolean;
  missingFolders?: string[];
  retryAt?: number | null;
  retryTimer?: ReturnType<typeof setTimeout>;
  checking?: boolean;
  stopped?: boolean;
  stopThemeWait?: () => void;
  watchDone?: Promise<void>;
}

export type StartOutcome =
  | { state: 'ready' }
  | { state: 'locked'; lockedPid: number }
  | { state: 'error'; error: string };

export interface AppRuntimeDeps {
  runtimes: Map<string, AppRuntime>;
  modules: Map<string, AppModule>;
  findEntry(id: string): AppEntry | undefined;
  log(message: string): void;
  now(): number;
  retryReference(): number;
  isQuitting(): boolean;
  startApp(runtime: AppRuntime): Promise<StartOutcome>;
  stopModule(module: AppModule): Promise<void>;
  shutdownModules(modules: readonly AppModule[], capMs: number): Promise<boolean>;
  clearView(id: string): Promise<void>;
  missingWorkFolders(runtime: AppRuntime): Promise<string[]>;
  notify(): void;
  isActive(id: string): boolean;
  activate(id: string): void;
  afterLaunch(id: string): void;
  onReady(runtime: AppRuntime): void;
  onAppAdded?(): void;
  onAppRemoved?(id: string): void;
  setTimer?(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimer?(timer: ReturnType<typeof setTimeout>): void;
}

export interface AppRuntimeManager {
  seed(id: string, enabled: boolean): void;
  requestEnabled(id: string, enabled: boolean): void;
  prepare(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  startAnyway(id: string): Promise<void>;
  runExclusive(id: string, task: () => Promise<void>): Promise<void>;
  isCurrent(runtime: AppRuntime): boolean;
  isRunnable(runtime: AppRuntime): boolean;
  idle(): Promise<void>;
  /** Para todas las apps, sin que ninguna pueda volver a arrancar. false si alguna no paró a tiempo. */
  shutdown(capMs: number): Promise<boolean>;
}

type Operation =
  | { kind: 'toggle'; enabled: boolean }
  | { kind: 'task'; run: () => Promise<void> };

interface AppControl {
  desiredEnabled: boolean;
  queue: Operation[];
  worker: Promise<void> | null;
}

const EMPTY_STATUS: AppStatus = { badge: 'none', detail: '' };

/** Parte del margen de cierre que se espera a los cambios en curso; el resto es para que las apps guarden. */
const IDLE_SHARE = 1 / 3;

/**
 * Cola por app: los cambios de estado (quitar/poner) se aplican en orden y el último
 * pedido manda; los arranques, reintentos y take-over comparten la misma cola para que
 * nunca se solapen `stop` y `start`.
 */
export function createAppRuntimeManager(deps: AppRuntimeDeps): AppRuntimeManager {
  const setTimer = deps.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((timer: ReturnType<typeof setTimeout>) => clearTimeout(timer));
  const controls = new Map<string, AppControl>();
  /** Paradas de apps que se están quitando: el cierre las espera, porque ya no están en `modules`. */
  const stopping = new Set<Promise<void>>();
  let closing = false;

  const controlFor = (id: string): AppControl => {
    let control = controls.get(id);
    if (control === undefined) {
      control = { desiredEnabled: false, queue: [], worker: null };
      controls.set(id, control);
    }
    return control;
  };

  const isCurrent = (runtime: AppRuntime): boolean =>
    deps.runtimes.get(runtime.entry.id) === runtime && runtime.stopped !== true;

  const isRunnable = (runtime: AppRuntime): boolean =>
    isCurrent(runtime) &&
    !closing &&
    !deps.isQuitting() &&
    controlFor(runtime.entry.id).desiredEnabled === true;

  const notifyAfterLaunch = (id: string): void => {
    if (deps.isActive(id)) deps.activate(id);
    else deps.afterLaunch(id);
  };

  const startWorker = (id: string, control: AppControl): void => {
    if (control.worker !== null) return;
    const execute = async (): Promise<void> => {
      for (;;) {
        const operation = control.queue.shift();
        if (operation === undefined) return;
        try {
          if (operation.kind === 'toggle') await applyToggle(id, operation.enabled);
          else await operation.run();
        } catch (error) {
          deps.log(
            `No se pudo actualizar la app «${id}»: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    };
    control.worker = execute().finally(() => {
      control.worker = null;
      if (control.queue.length > 0) startWorker(id, control);
    });
  };

  const enqueueTask = (id: string, task: () => Promise<void>): Promise<void> => {
    const control = controlFor(id);
    return new Promise<void>((resolve, reject) => {
      control.queue.push({
        kind: 'task',
        run: async () => {
          try {
            await task();
            resolve();
          } catch (error) {
            reject(error);
          }
        },
      });
      startWorker(id, control);
    });
  };

  const launchRuntime = async (runtime: AppRuntime): Promise<boolean> => {
    if (!isRunnable(runtime)) return false;
    runtime.state = 'starting';
    runtime.missingFolders = undefined;
    runtime.retryAt = undefined;
    deps.notify();
    const result = await deps.startApp(runtime);
    // Si la app se quitó o el cierre empezó mientras arrancaba, no se toca su estado:
    // la cola de quitar o el cierre se encargan de pararla.
    if (!isRunnable(runtime)) return false;
    runtime.state = result.state;
    runtime.lockedPid = result.state === 'locked' ? result.lockedPid : undefined;
    if (result.state === 'error') {
      runtime.error = result.error;
      runtime.status = { badge: 'error', detail: result.error };
      deps.log(`La app «${runtime.entry.id}» no arrancó: ${result.error}`);
    } else if (result.state === 'ready') {
      runtime.error = undefined;
      deps.onReady(runtime);
    }
    deps.notify();
    return true;
  };

  const performPrepare = async (runtime: AppRuntime): Promise<void> => {
    if (!isRunnable(runtime) || runtime.checking === true) return;
    if (runtime.retryTimer !== undefined) {
      clearTimer(runtime.retryTimer);
      runtime.retryTimer = undefined;
    }
    runtime.checking = true;
    if (runtime.state === 'waiting') deps.notify();
    let missing: string[];
    try {
      missing = await deps.missingWorkFolders(runtime);
    } catch (error) {
      deps.log(
        `No se pudieron leer las carpetas de trabajo de «${runtime.entry.id}»: ${error instanceof Error ? error.message : String(error)}`,
      );
      missing = [];
    } finally {
      runtime.checking = false;
    }
    if (!isRunnable(runtime)) return;
    if (missing.length === 0) {
      const wasWaiting = runtime.state === 'waiting';
      runtime.status = { ...EMPTY_STATUS };
      runtime.missingFolders = undefined;
      runtime.retryAt = undefined;
      if (wasWaiting) deps.log(`Las carpetas de «${runtime.entry.id}» ya responden; la app arranca.`);
      await launchRuntime(runtime);
      return;
    }
    runtime.missingFolders = missing;
    const retryAt = nextRetryAt(deps.retryReference(), deps.now());
    runtime.state = 'waiting';
    runtime.retryAt = retryAt;
    runtime.status = {
      badge: retryAt === null ? 'error' : 'pending',
      detail: missing.length === 1 ? t('Sin acceso a su carpeta') : t('Sin acceso a sus carpetas'),
    };
    deps.log(
      `«${runtime.entry.id}» espera a sus carpetas (${missing.join(', ')}); ` +
        (retryAt === null ? 'sin más reintentos automáticos.' : `reintento a las ${new Date(retryAt).toLocaleTimeString()}.`),
    );
    if (retryAt !== null) {
      const delay = Math.max(0, retryAt - deps.now());
      runtime.retryTimer = setTimer(() => {
        runtime.retryTimer = undefined;
        if (!isRunnable(runtime)) return;
        void enqueueTask(runtime.entry.id, async () => {
          if (!isRunnable(runtime)) return;
          await performPrepare(runtime);
          if (isRunnable(runtime)) notifyAfterLaunch(runtime.entry.id);
        });
      }, delay);
    }
    deps.notify();
  };

  const applyToggle = async (id: string, enabled: boolean): Promise<void> => {
    if (enabled) {
      const existing = deps.runtimes.get(id);
      if (existing !== undefined && existing.stopped !== true) return;
      const entry = deps.findEntry(id);
      if (entry === undefined) return;
      const module = entry.create();
      const runtime: AppRuntime = {
        entry,
        module,
        state: 'starting',
        status: { ...EMPTY_STATUS },
        wired: false,
        watching: false,
      };
      deps.modules.set(id, module);
      deps.runtimes.set(id, runtime);
      deps.onAppAdded?.();
      deps.notify();
      await performPrepare(runtime);
      if (isRunnable(runtime)) notifyAfterLaunch(id);
      return;
    }

    const runtime = deps.runtimes.get(id);
    const module = deps.modules.get(id) ?? runtime?.module ?? null;
    if (runtime !== undefined) {
      runtime.stopped = true;
      const watchDone = cancelThemeWatch(runtime);
      if (runtime.retryTimer !== undefined) {
        clearTimer(runtime.retryTimer);
        runtime.retryTimer = undefined;
      }
      deps.runtimes.delete(id);
      try {
        await watchDone;
      } catch (error) {
        // El observador de tema no debe impedir quitar la app.
        deps.log(`El observador de tema de «${id}» falló: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (module !== null) {
      deps.modules.delete(id);
      const stop = deps.stopModule(module);
      stopping.add(stop);
      try {
        await stop;
      } finally {
        stopping.delete(stop);
      }
    }
    await deps.clearView(id);
    deps.onAppRemoved?.(id);
    deps.notify();
  };

  const waitIdle = async (): Promise<void> => {
    for (;;) {
      const pending: Promise<void>[] = [];
      for (const control of controls.values()) {
        if (control.worker !== null) pending.push(control.worker);
      }
      if (pending.length === 0) return;
      await Promise.allSettled(pending);
    }
  };

  /** Espera a que termine `work` o se agote `ms`, lo que ocurra antes. */
  const waitAtMost = async (work: Promise<unknown>, ms: number): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const capped = new Promise<void>((resolve) => {
      timer = setTimer(resolve, ms);
    });
    await Promise.race([work, capped]);
    if (timer !== undefined) clearTimer(timer);
  };

  return {
    seed(id, enabled) {
      const control = controlFor(id);
      control.desiredEnabled = enabled;
    },
    requestEnabled(id, enabled) {
      if (closing) return;
      const control = controlFor(id);
      control.desiredEnabled = enabled;
      const last = control.queue.length > 0 ? control.queue[control.queue.length - 1] : undefined;
      if (last !== undefined && last.kind === 'toggle') last.enabled = enabled;
      else control.queue.push({ kind: 'toggle', enabled });
      startWorker(id, control);
    },
    prepare(id) {
      return enqueueTask(id, async () => {
        const runtime = deps.runtimes.get(id);
        if (runtime === undefined || !isRunnable(runtime) || runtime.checking === true) return;
        await performPrepare(runtime);
        if (isRunnable(runtime)) notifyAfterLaunch(id);
      });
    },
    retry(id) {
      return enqueueTask(id, async () => {
        const runtime = deps.runtimes.get(id);
        if (
          runtime === undefined ||
          !isRunnable(runtime) ||
          runtime.state !== 'waiting' ||
          runtime.checking === true
        ) {
          return;
        }
        await performPrepare(runtime);
        if (isRunnable(runtime)) notifyAfterLaunch(id);
      });
    },
    startAnyway(id) {
      return enqueueTask(id, async () => {
        const runtime = deps.runtimes.get(id);
        if (
          runtime === undefined ||
          !isRunnable(runtime) ||
          runtime.state !== 'waiting' ||
          runtime.checking === true
        ) {
          return;
        }
        if (runtime.retryTimer !== undefined) {
          clearTimer(runtime.retryTimer);
          runtime.retryTimer = undefined;
        }
        runtime.status = { ...EMPTY_STATUS };
        deps.log(`«${id}» se abre sin esperar a sus carpetas, a petición del usuario.`);
        await launchRuntime(runtime);
        if (isRunnable(runtime)) notifyAfterLaunch(id);
      });
    },
    runExclusive(id, task) {
      return enqueueTask(id, task);
    },
    isCurrent,
    isRunnable,
    idle: waitIdle,
    async shutdown(capMs) {
      closing = true;
      for (const runtime of deps.runtimes.values()) {
        if (runtime.retryTimer !== undefined) {
          clearTimer(runtime.retryTimer);
          runtime.retryTimer = undefined;
        }
      }
      const deadline = deps.now() + capMs;
      await waitAtMost(waitIdle(), Math.floor(capMs * IDLE_SHARE));
      const remaining = Math.max(0, deadline - deps.now());
      const removals = [...stopping];
      const [stopped] = await Promise.all([
        deps.shutdownModules([...deps.modules.values()], remaining),
        ...(removals.length > 0 ? [waitAtMost(Promise.allSettled(removals), remaining)] : []),
      ]);
      return stopped && stopping.size === 0 && [...controls.values()].every((control) => control.worker === null);
    },
  };
}
