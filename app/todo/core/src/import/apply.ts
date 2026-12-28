// Aplicar una importación a las listas actuales y deshacerla.

import { DEFAULT_LIST_TITLE, type TodoList } from '../model.ts';
import { cleanText } from '../util.ts';
import type { ApplyResult } from './types.ts';

function uniqueTitle(title: string, used: ReadonlySet<string>): string {
  if (!used.has(title)) return title;
  let suffix = 2;
  while (used.has(`${title} (${suffix})`)) suffix += 1;
  return `${title} (${suffix})`;
}

function uniqueId(id: string, used: Set<string>): string {
  if (!used.has(id)) {
    used.add(id);
    return id;
  }
  let suffix = 2;
  while (used.has(`${id}-${suffix}`)) suffix += 1;
  const unique = `${id}-${suffix}`;
  used.add(unique);
  return unique;
}

/**
 * Añade las listas importadas al final, con títulos que no choquen con los
 * existentes ni entre sí: «Título», «Título (2)», «Título (3)»… También evita
 * que los ids en memoria choquen con los actuales.
 */
export function applyImport(
  lists: readonly TodoList[],
  imported: readonly TodoList[],
): ApplyResult {
  const usedTitles = new Set(lists.map((list) => list.title));
  const usedIds = new Set<string>();
  for (const list of lists) {
    usedIds.add(list.id);
    for (const task of list.tasks) usedIds.add(task.id);
  }

  const added: TodoList[] = [];
  for (const list of imported) {
    const base = cleanText(list.title) || DEFAULT_LIST_TITLE;
    const title = uniqueTitle(base, usedTitles);
    usedTitles.add(title);

    const id = uniqueId(list.id, usedIds);
    let tasksChanged = false;
    const tasks = list.tasks.map((task) => {
      const taskId = uniqueId(task.id, usedIds);
      if (taskId === task.id) return task;
      tasksChanged = true;
      return { ...task, id: taskId };
    });

    const unchanged = title === list.title && id === list.id && !tasksChanged;
    added.push(unchanged ? list : { ...list, id, title, tasks });
  }

  return {
    lists: [...lists, ...added],
    addedIds: added.map((list) => list.id),
  };
}

/** Quita todas las listas añadidas por una importación. */
export function undoImport(lists: readonly TodoList[], addedIds: readonly string[]): TodoList[] {
  if (addedIds.length === 0) return [...lists];
  const ids = new Set(addedIds);
  return lists.filter((list) => !ids.has(list.id));
}
