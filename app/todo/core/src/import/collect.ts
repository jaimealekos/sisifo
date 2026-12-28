// Ayudantes internos de los analizadores de importación.

import type { Task, TodoList } from '../model.ts';
import { cleanText } from '../util.ts';
import type { ImportResult } from './types.ts';

/** Texto de una celda o campo importado: sin BOM y limpio para To-do. */
export function cleanImportText(value: string): string {
  return cleanText(value.replace(/\uFEFF/g, ''));
}

/** Pendientes primero y hechas al final, conservando el orden relativo. */
function orderTasks(tasks: readonly Task[]): Task[] {
  return [...tasks.filter((task) => !task.done), ...tasks.filter((task) => task.done)];
}

/** Ordena las tareas de cada lista y calcula el resumen de la importación. */
export function buildImportResult(
  lists: readonly TodoList[],
  dates: number,
  notes: number,
): ImportResult {
  const ordered = lists.map((list) => ({ ...list, tasks: orderTasks(list.tasks) }));
  const tasks = ordered.reduce((total, list) => total + list.tasks.length, 0);
  return {
    lists: ordered,
    summary: {
      lists: ordered.length,
      tasks,
      discarded: { dates, notes },
    },
  };
}
