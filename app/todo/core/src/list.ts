// Operaciones sobre la lista de tareas, sin efectos secundarios.

import type { Task } from './model.ts';
import { cleanText, splitUrgent, copy, clamp } from './util.ts';

// `cleanText` es parte de la interfaz pública: se reexporta desde aquí.
export { cleanText } from './util.ts';

/** Índice donde empiezan las hechas: final de las pendientes. */
function doneStart(tasks: readonly Task[]): number {
  const index = tasks.findIndex((task) => task.done);
  return index < 0 ? tasks.length : index;
}

/** Inserta `task` en la posición `at` de una lista ya sin ella. */
function insertAt(tasks: readonly Task[], task: Task, at: number): Task[] {
  return [...tasks.slice(0, at), task, ...tasks.slice(at)];
}

/**
 * Coloca `task` en `tasks` (que ya no la contiene) en `toIndex`, recortado a
 * su grupo: una pendiente queda entre las pendientes y una hecha entre las
 * hechas; NaN cuenta como 0 dentro del grupo.
 */
export function placeTask(tasks: readonly Task[], task: Task, toIndex: number): Task[] {
  const boundary = doneStart(tasks);
  const at = task.done
    ? clamp(toIndex, boundary, tasks.length)
    : clamp(toIndex, 0, boundary);
  return insertAt(tasks, task, at);
}

/** Añade una pendiente al final de las pendientes; «! » la deja urgente; vacío: copia. */
export function addTask(tasks: readonly Task[], text: string, newId: () => string): Task[] {
  const clean = cleanText(text);
  if (clean === '') return copy(tasks);
  const parsed = splitUrgent(clean);
  const task: Task = { id: newId(), text: parsed.text, done: false, urgent: parsed.urgent };
  return insertAt(tasks, task, doneStart(tasks));
}

/** Cambia el texto sin mover la tarea; «! » la deja urgente; vacío o id desconocido: copia. */
export function editTask(tasks: readonly Task[], id: string, text: string): Task[] {
  const clean = cleanText(text);
  if (clean === '') return copy(tasks);
  const parsed = splitUrgent(clean);
  if (!tasks.some((task) => task.id === id)) return copy(tasks);
  return tasks.map((task) =>
    task.id === id
      ? { ...task, text: parsed.text, urgent: parsed.urgent || task.urgent }
      : task,
  );
}

/** Marca hecha (primera de las hechas) o pendiente (última); no mueve si ya lo estaba. */
export function setDone(tasks: readonly Task[], id: string, done: boolean): Task[] {
  const index = tasks.findIndex((task) => task.id === id);
  if (index < 0) return copy(tasks);
  const task = tasks[index]!;
  if (task.done === done) return copy(tasks);
  const rest = [...tasks.slice(0, index), ...tasks.slice(index + 1)];
  return insertAt(rest, { ...task, done }, doneStart(rest));
}

/** Cambia solo la marca de urgente; no mueve. Id desconocido: copia. */
export function setUrgent(tasks: readonly Task[], id: string, urgent: boolean): Task[] {
  const index = tasks.findIndex((task) => task.id === id);
  if (index < 0) return copy(tasks);
  if (tasks[index]!.urgent === urgent) return copy(tasks);
  return tasks.map((task) => (task.id === id ? { ...task, urgent } : task));
}

/** Quita la tarea. Id desconocido: copia sin cambios. */
export function removeTask(tasks: readonly Task[], id: string): Task[] {
  if (!tasks.some((task) => task.id === id)) return copy(tasks);
  return tasks.filter((task) => task.id !== id);
}

/** Quita todas las hechas. */
export function removeDone(tasks: readonly Task[]): Task[] {
  return tasks.filter((task) => !task.done);
}

/** Mueve la tarea a `toIndex`, recortado a su grupo. Id desconocido: copia. */
export function moveTask(tasks: readonly Task[], id: string, toIndex: number): Task[] {
  const index = tasks.findIndex((task) => task.id === id);
  if (index < 0) return copy(tasks);
  const task = tasks[index]!;
  const rest = [...tasks.slice(0, index), ...tasks.slice(index + 1)];
  return placeTask(rest, task, toIndex);
}
