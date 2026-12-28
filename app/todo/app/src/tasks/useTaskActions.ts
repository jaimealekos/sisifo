// Acciones sobre tareas del tablero: añadir, editar,
// hecha, urgente, borrar, mover y los avisos asociados.
import { useCallback, useEffect, useRef } from 'react';
import { listOfTask } from '@todo/core';
import type { Task, TodoList } from '@todo/core';
import { t } from '../i18n/index.ts';
import type { ListsController } from './useLists.ts';
import { truncate } from '../shell/text.ts';
import { focusListbox, revealColumnSoon } from '../shell/focus.ts';
import type { PendingEdit } from '../shell/useReloadSelection.ts';

/** Posición final de la tarea dentro de su sección (pendientes o hechas) y su tamaño (§4.12). */
function placementInSection(
  target: TodoList,
  task: Task,
  toIndex: number,
  sameList: boolean,
): { position: number; length: number } {
  const section = target.tasks.filter((candidate) => candidate.done === task.done);
  const start = task.done ? target.tasks.length - section.length : 0;
  if (sameList) {
    // `toIndex` es el índice final tras quitar la tarea (semántica de `moveTask`).
    return { position: Math.max(1, Math.min(toIndex - start + 1, section.length)), length: section.length };
  }
  return { position: Math.max(0, Math.min(toIndex - start, section.length)) + 1, length: section.length + 1 };
}

export interface TaskActions {
  add(listId: string, text: string): void;
  toggleDone(id: string): void;
  toggleUrgent(id: string): void;
  startEdit(id: string): void;
  /** Cierra la edición sin cambios (Esc). */
  finishEdit(): void;
  commitEdit(id: string, text: string): void;
  remove(id: string): void;
  removeDone(listId: string): void;
  moveBy(id: string, delta: number): void;
  /** Mueve la elegida a la lista vecina (`delta`); en el extremo no hace nada (v2.2). */
  moveToNeighbour(id: string, delta: number): void;
  /** Mueve la tarea a otra lista (menú): final de las pendientes o principio de las hechas. */
  moveToTaskList(id: string, toListId: string): void;
  /** Coloca la tarea tras un arrastre en la posición exacta del destino. */
  dropToTaskList(id: string, toListId: string, toIndex: number): void;
}

export function useTaskActions(p: {
  controller: ListsController;
  selectedId: string | null;
  setSelectedId(id: string | null): void;
  setTaskEditingId(id: string | null): void;
  setTitleEditingId(id: string | null): void;
  setToast(message: string | null): void;
  setPolite(message: string): void;
  setAssertive(message: string): void;
  reload(markdown: string): void;
  takePendingReload(): string | null;
  setPendingEdit(edit: PendingEdit | null): void;
}): TaskActions {
  const controllerRef = useRef(p.controller);
  controllerRef.current = p.controller;

  const add = useCallback(
    (listId: string, text: string) => {
      p.controller.add(listId, text);
      p.setToast(null);
      p.setPolite(t('Tarea añadida.'));
    },
    [p],
  );

  const toggleDone = useCallback(
    (id: string) => {
      const list = listOfTask(p.controller.lists, id);
      const task = list?.tasks.find((candidate) => candidate.id === id);
      if (list === undefined || task === undefined) return;
      const markingDone = !task.done;
      const index = list.tasks.findIndex((candidate) => candidate.id === id);
      p.controller.setDone(id, !task.done);
      p.setToast(null);
      p.setPolite(task.done ? t('{task}, pendiente.', { task: task.text }) : t('{task}, hecha.', { task: task.text }));
      if (markingDone && p.selectedId === id) {
        const next = list.tasks[index + 1] ?? list.tasks[index - 1];
        p.setSelectedId(next?.id ?? null);
      }
    },
    [p],
  );

  const toggleUrgent = useCallback(
    (id: string) => {
      const list = listOfTask(p.controller.lists, id);
      const task = list?.tasks.find((candidate) => candidate.id === id);
      if (task === undefined) return;
      p.controller.setUrgent(id, !task.urgent);
      p.setToast(null);
      p.setPolite(
        task.urgent
          ? t('{task}, ya no es urgente.', { task: task.text })
          : t('{task}, urgente.', { task: task.text }),
      );
    },
    [p],
  );

  const startEdit = useCallback(
    (id: string) => {
      p.setSelectedId(id);
      p.setTitleEditingId(null);
      p.setTaskEditingId(id);
    },
    [p],
  );

  const finishEdit = useCallback(() => {
    p.setTaskEditingId(null);
    const pending = p.takePendingReload();
    if (pending !== null) p.reload(pending);
  }, [p]);

  const commitEdit = useCallback(
    (id: string, text: string) => {
      p.setTaskEditingId(null);
      const pending = p.takePendingReload();
      if (pending !== null) {
        const list = listOfTask(controllerRef.current.lists, id);
        const original = list?.tasks.find((candidate) => candidate.id === id);
        p.setPendingEdit(
          list !== undefined && original !== undefined
            ? { listTitle: list.title, original: original.text, text }
            : null,
        );
        p.reload(pending);
        return;
      }
      p.controller.edit(id, text);
      p.setToast(null);
    },
    [p],
  );

  const remove = useCallback(
    (id: string) => {
      const list = listOfTask(p.controller.lists, id);
      const index = list?.tasks.findIndex((candidate) => candidate.id === id) ?? -1;
      const task = list?.tasks[index];
      if (list === undefined || task === undefined) return;
      const next = list.tasks[index + 1] ?? list.tasks[index - 1] ?? null;
      p.controller.remove(id);
      p.setSelectedId(next?.id ?? null);
      p.setToast(t('Borrada «{task}»', { task: truncate(task.text) }));
    },
    [p],
  );

  const removeDone = useCallback(
    (listId: string) => {
      const list = p.controller.lists.find((candidate) => candidate.id === listId);
      if (list === undefined) return;
      const count = list.tasks.filter((task) => task.done).length;
      if (count === 0) return;
      p.controller.removeDone(listId);
      p.setToast(count === 1 ? t('1 tarea borrada') : t('{count} tareas borradas', { count }));
    },
    [p],
  );

  const moveBy = useCallback(
    (id: string, delta: number) => {
      const list = listOfTask(p.controller.lists, id);
      const task = list?.tasks.find((candidate) => candidate.id === id);
      if (list === undefined || task === undefined) return;
      const index = list.tasks.findIndex((candidate) => candidate.id === id);
      p.controller.move(id, index + delta);
      p.setToast(null);
      const section = list.tasks.filter((candidate) => candidate.done === task.done);
      const position = section.findIndex((candidate) => candidate.id === id);
      const target = Math.max(0, Math.min(position + delta, section.length - 1)) + 1;
      p.setAssertive(
        t('{task}, posición {position} de {count}.', {
          task: task.text,
          position: target,
          count: section.length,
        }),
      );
    },
    [p],
  );

  /** Coloca la tarea (una sola operación de core) y devuelve lo necesario para anunciar. */
  const place = useCallback(
    (
      id: string,
      toListId: string,
      toIndex: number,
    ): { task: Task; list: TodoList; crossList: boolean; position: number; length: number } | null => {
      const source = listOfTask(p.controller.lists, id);
      const task = source?.tasks.find((candidate) => candidate.id === id);
      if (source === undefined || task === undefined) return null;
      const target = p.controller.lists.find((candidate) => candidate.id === toListId);
      if (target === undefined) return null;
      const placement = placementInSection(target, task, toIndex, source.id === toListId);
      p.controller.moveToList(id, toListId, toIndex);
      p.setToast(null);
      return { task, list: target, crossList: source.id !== toListId, ...placement };
    },
    [p],
  );

  /** Anuncia la posición de la tarea dentro de su sección (§4.12). */
  const announceMove = useCallback(
    (task: Task, list: TodoList, crossList: boolean, placement: { position: number; length: number }) => {
      if (!crossList) {
        p.setAssertive(
          t('{task}, posición {position} de {count}.', {
            task: task.text,
            position: placement.position,
            count: placement.length,
          }),
        );
        return;
      }
      const title = truncate(list.title);
      p.setAssertive(
        task.done
          ? t('{task}, hecha, movida a «{list}», posición {position} de {count}.', {
              task: task.text,
              list: title,
              position: placement.position,
              count: placement.length,
            })
          : t('{task} movida a «{list}», posición {position} de {count}.', {
              task: task.text,
              list: title,
              position: placement.position,
              count: placement.length,
            }),
      );
    },
    [p],
  );

  // Cancela el temporizador de foco/desplazamiento de la fila movida al desmontar.
  const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (followTimer.current !== null) clearTimeout(followTimer.current);
    },
    [],
  );

  /** Lleva la columna destino a la vista, el foco a su lista y la fila movida a la vista. */
  const followMoved = useCallback((listId: string, taskId: string) => {
    revealColumnSoon(listId);
    if (followTimer.current !== null) clearTimeout(followTimer.current);
    followTimer.current = setTimeout(() => {
      followTimer.current = null;
      focusListbox(listId);
      const row = document.getElementById(`todo-row-${taskId}`);
      if (row !== null && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
    }, 0);
  }, []);

  const moveToNeighbour = useCallback(
    (id: string, delta: number) => {
      const source = listOfTask(p.controller.lists, id);
      if (source === undefined) return;
      const at = p.controller.lists.indexOf(source) + delta;
      if (at < 0 || at >= p.controller.lists.length) return;
      const target = p.controller.lists[at]!;
      const placed = place(id, target.id, target.tasks.filter((task) => !task.done).length);
      if (placed === null) return;
      p.setSelectedId(id);
      announceMove(placed.task, placed.list, placed.crossList, placed);
      followMoved(target.id, id);
    },
    [announceMove, followMoved, p, place],
  );

  const moveToTaskList = useCallback(
    (id: string, toListId: string) => {
      const target = p.controller.lists.find((candidate) => candidate.id === toListId);
      if (target === undefined) return;
      const placed = place(id, toListId, target.tasks.filter((task) => !task.done).length);
      if (placed === null) return;
      p.setSelectedId(id);
      announceMove(placed.task, placed.list, placed.crossList, placed);
      followMoved(toListId, id);
    },
    [announceMove, followMoved, p, place],
  );

  const dropToTaskList = useCallback(
    (id: string, toListId: string, toIndex: number) => {
      // Al soltar, el foco sigue a la tarea solo si ya estaba en una lista (§4.12).
      const focusInList =
        document.activeElement instanceof Element && document.activeElement.closest('.todo-listbox') !== null;
      const placed = place(id, toListId, toIndex);
      if (placed === null) return;
      p.setSelectedId(id);
      announceMove(placed.task, placed.list, placed.crossList, placed);
      if (focusInList) followMoved(toListId, id);
      else revealColumnSoon(toListId);
    },
    [announceMove, followMoved, p, place],
  );

  return {
    add,
    toggleDone,
    toggleUrgent,
    startEdit,
    finishEdit,
    commitEdit,
    remove,
    removeDone,
    moveBy,
    moveToNeighbour,
    moveToTaskList,
    dropToTaskList,
  };
}
