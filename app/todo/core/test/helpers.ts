// Ayudantes compartidos por las pruebas de `@todo/core`.

import type { Task } from '../src/index.ts';

/** Tarea de prueba con valores por defecto neutros. */
export const task = (overrides: Partial<Task>): Task => ({
  id: 'x',
  text: 'T',
  done: false,
  urgent: false,
  ...overrides,
});

/** Generador de ids previsible para las pruebas. */
export function idGenerator(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `id${next}`;
  };
}
