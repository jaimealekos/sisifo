// Observador de tema por vista: solo uno vigente a la vez y se detiene al quitar la app.

export interface ThemeWatchedRuntime {
  entry: { id: string };
  watching: boolean;
  stopped?: boolean;
  stopThemeWait?: () => void;
  watchDone?: Promise<void>;
}

export interface ThemeWatchDeps<View> {
  waitForChange(view: View): Promise<void>;
  isDestroyed(view: View): boolean;
  isCurrent(runtime: ThemeWatchedRuntime): boolean;
  isActive(id: string): boolean;
  onThemeChanged(id: string): void;
  log(message: string): void;
}

const activeViews = new WeakMap<object, ThemeWatchedRuntime>();

async function watchTheme<View>(
  runtime: ThemeWatchedRuntime,
  view: View & object,
  deps: ThemeWatchDeps<View>,
): Promise<void> {
  if (runtime.watching || activeViews.has(view)) return;
  runtime.watching = true;
  activeViews.set(view, runtime);
  try {
    while (
      runtime.stopped !== true &&
      deps.isCurrent(runtime) &&
      !deps.isDestroyed(view)
    ) {
      const changed = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (value: boolean): void => {
          if (settled) return;
          settled = true;
          runtime.stopThemeWait = undefined;
          resolve(value);
        };
        runtime.stopThemeWait = () => finish(false);
        deps.waitForChange(view).then(
          () => finish(true),
          (error: unknown) => {
            deps.log(
              `No se pudo observar el tema de «${runtime.entry.id}»: ${error instanceof Error ? error.message : String(error)}`,
            );
            finish(false);
          },
        );
      });
      if (!changed) return;
      if (deps.isActive(runtime.entry.id)) deps.onThemeChanged(runtime.entry.id);
    }
  } finally {
    runtime.watching = false;
    runtime.stopThemeWait = undefined;
    if (activeViews.get(view) === runtime) activeViews.delete(view);
  }
}

/** Lanza el observador solo si no hay ya uno vigente para el runtime o la vista. */
export function ensureThemeWatch<View extends object>(
  runtime: ThemeWatchedRuntime,
  view: View,
  deps: ThemeWatchDeps<View>,
): void {
  if (runtime.watching || runtime.stopped === true || activeViews.has(view)) return;
  const watching = watchTheme(runtime, view, deps);
  runtime.watchDone = watching;
  void watching.finally(() => {
    if (runtime.watchDone === watching) runtime.watchDone = undefined;
  });
}

/** Detiene el observador y espera a que termine. */
export function cancelThemeWatch(runtime: ThemeWatchedRuntime): Promise<void> {
  runtime.stopThemeWait?.();
  return runtime.watchDone ?? Promise.resolve();
}
