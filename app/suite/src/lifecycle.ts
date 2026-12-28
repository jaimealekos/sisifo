// Ciclo de vida de las apps dentro de Sísifo: arranque (con bloqueo), cierre ordenado
// con tope y toma de control de una app abierta como independiente. Sin Electron:
// todo se inyecta para poder probarlo.

import type { AppContext, AppModule } from './suite-contract.ts';
import { t } from './i18n/index.ts';

/** Tope total del cierre ordenado de la suite, en ms. */
export const QUIT_CAP_MS = 15000;

export interface AppLockedErrorLike {
  name: 'AppLockedError';
  pid: number;
}

/** Reconoce el `AppLockedError` del módulo de una app sin depender de su clase. */
export function isAppLockedError(error: unknown): error is AppLockedErrorLike {
  if (error === null || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; pid?: unknown };
  return candidate.name === 'AppLockedError' && typeof candidate.pid === 'number';
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type StartAppResult =
  | { state: 'ready' }
  | { state: 'locked'; lockedPid: number }
  | { state: 'error'; error: string };

export interface StartAppDeps {
  module: AppModule;
  context: AppContext;
  /** Carga el renderer de la app en su vista; solo se llama si `start` fue bien. */
  loadRenderer(): Promise<void>;
}

/**
 * Arranca una app: primero `start`. Si el bloqueo está ocupado, la app queda
 * «bloqueada» y no se carga su vista. Cualquier otro fallo (o el de la carga)
 * deja estado «error» con el mensaje.
 */
export async function startApp(deps: StartAppDeps): Promise<StartAppResult> {
  try {
    await deps.module.start(deps.context);
  } catch (error) {
    if (isAppLockedError(error)) return { state: 'locked', lockedPid: error.pid };
    return { state: 'error', error: describe(error) };
  }
  try {
    await deps.loadRenderer();
  } catch (error) {
    return { state: 'error', error: describe(error) };
  }
  return { state: 'ready' };
}

export interface ShutdownOptions {
  /** Tope total del cierre, en ms. */
  capMs?: number;
  log(message: string): void;
}

export interface Shutdown {
  /** Cierra una sola vez; las llamadas siguientes devuelven la misma promesa. true si todas pararon. */
  shutdown(): Promise<boolean>;
}

/**
 * Cierra las apps: `beforeQuit()` de todas en paralelo y después `stop()` de todas.
 * Si el conjunto supera `capMs`, se registra qué app no respondió y se resuelve igual.
 */
export function createShutdown(modules: readonly AppModule[], options: ShutdownOptions): Shutdown {
  const capMs = options.capMs ?? QUIT_CAP_MS;
  let running: Promise<boolean> | null = null;

  const run = async (): Promise<boolean> => {
    let stopped = 0;
    /** appId → fase en la que sigue pendiente. */
    const pending = new Map<string, 'beforeQuit' | 'stop'>();
    const track = (module: AppModule, phase: 'beforeQuit' | 'stop'): Promise<void> => {
      pending.set(module.id, phase);
      const call = phase === 'beforeQuit' ? module.beforeQuit() : module.stop();
      return call
        .then(() => {
          if (phase === 'stop') stopped += 1;
        })
        .catch((error: unknown) => {
          options.log(`La app «${module.id}» falló en ${phase}: ${describe(error)}`);
        })
        .finally(() => {
          if (pending.get(module.id) === phase) pending.delete(module.id);
        });
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        const stuck = [...pending].map(([id, phase]) => `${id} (${phase})`).join(', ');
        options.log(`El cierre superó ${capMs} ms; sin responder: ${stuck || 'ninguna'}.`);
        resolve();
      }, capMs);
    });

    const work = (async () => {
      await Promise.allSettled(modules.map((module) => track(module, 'beforeQuit')));
      await Promise.allSettled(modules.map((module) => track(module, 'stop')));
    })();

    try {
      await Promise.race([work, cap]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    return stopped === modules.length;
  };

  return {
    shutdown(): Promise<boolean> {
      if (running === null) running = run();
      return running;
    },
  };
}

/** Qué debe hacer una instancia de Sísifo al arrancar. */
export type InstanceAction = 'start' | 'quit' | 'show';

/**
 * Decide qué hace esta instancia según sus argumentos: con `--quit` se cierra
 * (la primera sin abrir nada, la segunda pidiendo el cierre ordenado); sin él,
 * la segunda instancia muestra la ventana y la primera arranca con normalidad.
 */
export function instanceAction(argv: readonly string[], secondInstance: boolean): InstanceAction {
  if (argv.includes('--quit')) return 'quit';
  return secondInstance ? 'show' : 'start';
}

export interface TakeOverOptions {
  /** Ejecuta el independiente con `--quit` para que salga con su cierre ordenado. */
  quitStandalone(): void | Promise<void>;
  /** Intenta arrancar la app dentro de Sísifo; rechaza si aún no puede. */
  tryStart(): Promise<void>;
  timeoutMs: number;
  intervalMs: number;
  now(): number;
  sleep(ms: number): Promise<void>;
}

/**
 * El take-over procede si la app está bloqueada, o si un take-over anterior falló
 * (estado «error», para que «Reintentar» funcione), y no hay uno en curso.
 */
export function shouldTakeOver(state: string, inProgress: boolean): boolean {
  return (state === 'locked' || state === 'error') && !inProgress;
}

/**
 * Toma el control de una app abierta como independiente: pide su cierre y reintenta
 * `tryStart` cada `intervalMs` hasta `timeoutMs`. Si se agota el plazo, rechaza.
 */
export async function takeOverApp(options: TakeOverOptions): Promise<void> {
  await options.quitStandalone();
  const deadline = options.now() + options.timeoutMs;
  for (;;) {
    try {
      await options.tryStart();
      return;
    } catch (error) {
      if (options.now() >= deadline) {
        throw new Error(
          t('La app no arrancó dentro de Sísifo en {ms} ms: {error}', {
            ms: options.timeoutMs,
            error: describe(error),
          }),
        );
      }
      await options.sleep(options.intervalMs);
    }
  }
}
