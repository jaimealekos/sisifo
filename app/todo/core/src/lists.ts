// Operaciones sobre las listas, sin efectos secundarios.

import type { Task, TodoList } from './model.ts';
import { cleanText, copy, clamp } from './util.ts';
import { moveTask, placeTask } from './list.ts';

/** Añade una lista vacía al final; título limpio vacío: copia. */
export function addList(lists: readonly TodoList[], title: string, newId: () => string): TodoList[] {
  const clean = cleanText(title);
  if (clean === '') return copy(lists);
  return [...lists, { id: newId(), title: clean, tasks: [] }];
}

/** Cambia el título sin mover la lista; vacío o igual al actual: copia. */
export function renameList(lists: readonly TodoList[], id: string, title: string): TodoList[] {
  const clean = cleanText(title);
  const index = lists.findIndex((list) => list.id === id);
  if (index < 0 || clean === '' || clean === lists[index]!.title) return copy(lists);
  return lists.map((list, at) => (at === index ? { ...list, title: clean } : list));
}

/** Quita la lista y sus tareas. Id desconocido o única lista: copia. */
export function removeList(lists: readonly TodoList[], id: string): TodoList[] {
  const index = lists.findIndex((list) => list.id === id);
  if (index < 0 || lists.length === 1) return copy(lists);
  return lists.filter((_, at) => at !== index);
}

/** Mueve la lista a `toIndex` recortado a `[0, length-1]`; NaN como 0. */
export function moveList(lists: readonly TodoList[], id: string, toIndex: number): TodoList[] {
  const index = lists.findIndex((list) => list.id === id);
  if (index < 0) return copy(lists);
  const list = lists[index]!;
  const rest = [...lists.slice(0, index), ...lists.slice(index + 1)];
  const at = clamp(toIndex, 0, lists.length - 1);
  return [...rest.slice(0, at), list, ...rest.slice(at)];
}

/**
 * Aplica `update` a una copia de las tareas de esa lista y deja las demás con
 * su referencia. Id desconocido: copia.
 */
export function updateList(
  lists: readonly TodoList[],
  id: string,
  update: (tasks: Task[]) => Task[],
): TodoList[] {
  const index = lists.findIndex((list) => list.id === id);
  if (index < 0) return copy(lists);
  const tasks = update([...lists[index]!.tasks]);
  return lists.map((list, at) => (at === index ? { ...list, tasks } : list));
}

/** La lista que contiene esa tarea, o `undefined`. */
export function listOfTask(lists: readonly TodoList[], taskId: string): TodoList | undefined {
  return lists.find((list) => list.tasks.some((task) => task.id === taskId));
}

/**
 * Quita la tarea de su lista y la inserta en `toListId` en `toIndex`,
 * recortado a su grupo como `moveTask`; NaN como 0. Conserva `id`, `text`,
 * `done` y `urgent`. Tarea o lista destino desconocidas: copia. Las listas no
 * implicadas conservan su referencia.
 */
export function moveTaskToList(
  lists: readonly TodoList[],
  taskId: string,
  toListId: string,
  toIndex: number,
): TodoList[] {
  const source = listOfTask(lists, taskId);
  if (!source) return copy(lists);
  const target = lists.find((list) => list.id === toListId);
  if (!target) return copy(lists);
  if (source.id === target.id) {
    return updateList(lists, source.id, (tasks) => moveTask(tasks, taskId, toIndex));
  }
  const task = source.tasks.find((item) => item.id === taskId)!;
  return lists.map((list) => {
    if (list.id === source.id) {
      return { ...list, tasks: list.tasks.filter((item) => item.id !== taskId) };
    }
    if (list.id === target.id) {
      return { ...list, tasks: placeTask(list.tasks, task, toIndex) };
    }
    return list;
  });
}
