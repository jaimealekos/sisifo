// Limpieza LIFO para las pruebas: un único `after` por contexto, ejecutado en
// orden inverso al registro, para que siempre se cierre (o suelte) un recurso
// antes de borrar la carpeta que usa.

import { rm } from 'node:fs/promises';

type Cleanup = () => void | Promise<void>;

/** Lo mínimo que necesita `defer`: registrar un `after` con la limpieza. */
export interface CleanupTarget {
  after(fn: Cleanup): void;
}

/** Borra una carpeta temporal reintentando los bloqueos de Windows (EBUSY/EPERM). */
export function removeDir(path: string): Promise<void> {
  return rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

const pending = new WeakMap<CleanupTarget, Cleanup[]>();

/**
 * Registra una limpieza que se ejecuta al terminar el contexto en orden inverso
 * al de registro (lo último apuntado se ejecuta primero). Todas se ejecutan
 * aunque alguna lance; al final se relanza el primer error y, si hubo varios,
 * un AggregateError con todos.
 */
export function defer(t: CleanupTarget, fn: Cleanup): void {
  const existing = pending.get(t);
  if (existing !== undefined) {
    existing.push(fn);
    return;
  }
  const queue: Cleanup[] = [fn];
  pending.set(t, queue);
  t.after(() => runAll(queue));
}

async function runAll(queue: Cleanup[]): Promise<void> {
  const errors: unknown[] = [];
  for (let index = queue.length - 1; index >= 0; index -= 1) {
    try {
      await queue[index]?.();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, 'varias limpiezas fallaron');
}
