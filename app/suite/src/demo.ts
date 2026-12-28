// Modo demostración: una carpeta de datos aparte que se borra y se
// siembra en cada arranque. Sin Electron: rutas y argumentos se pasan.

import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AppModule } from './suite-contract.ts';

export const DEMO_FLAG = '--demo';
export const DEMO_DIR_NAME = 'datos-demo';

/** Apps que no salen en la demostración: el correo es una web ajena y pediría una cuenta. */
export const DEMO_HIDDEN_APPS: readonly string[] = ['gmail'];

/**
 * Argumentos para reiniciar dentro o fuera de la demostración, con la ventana a la vista. Se descartan
 * los ficheros, enlaces y acciones con los que se abrió: ya se atendieron.
 */
export function demoArgs(args: readonly string[], on: boolean): string[] {
  const rest = args.filter(
    (arg) => arg.startsWith('--') && !arg.startsWith('--accion=') && arg !== DEMO_FLAG && arg !== '--hidden',
  );
  return on ? [...rest, DEMO_FLAG] : rest;
}

/** Carpeta de la demostración, hermana de la de datos. */
export function demoRoot(dataRoot: string): string {
  return join(dirname(dataRoot), DEMO_DIR_NAME);
}

/** Lo que se borra de la carpeta propia de Sísifo; el resto lo tiene abierto el navegador en marcha. */
const SUITE_LEFTOVERS = ['settings.json', 'Partitions'];

/**
 * Vacía la carpeta de la demostración. Solo con el bloqueo de instancia única tomado: si no, una
 * segunda demostración borraría los datos de la primera. `suiteDir` es la carpeta de Sísifo dentro
 * de ella. Lanza si algo no se puede borrar: nunca se mezcla con una sesión anterior.
 */
export function resetDemo(root: string, suiteDir: string): void {
  mkdirSync(join(root, suiteDir), { recursive: true });
  const stale = readdirSync(root).filter((name) => name !== suiteDir);
  for (const path of [...stale, ...SUITE_LEFTOVERS.map((name) => join(suiteDir, name))]) {
    rmSync(join(root, path), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export interface DemoSeed {
  id: string;
  dataDir: string;
  module: Pick<AppModule, 'seedDemo'>;
}

/** Siembra cada app; el fallo de una se registra y no impide las demás. */
export async function seedDemoApps(seeds: readonly DemoSeed[], now: number, log: (message: string) => void): Promise<void> {
  await Promise.all(
    seeds.map(async ({ id, dataDir, module }) => {
      try {
        mkdirSync(dataDir, { recursive: true });
        await module.seedDemo?.(dataDir, now);
      } catch (error) {
        log(`No se pudieron crear los datos de ejemplo de «${id}»: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
  );
}
