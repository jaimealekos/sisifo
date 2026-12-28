// Estado de las listas (varias columnas): aplica las operaciones de @todo/core, guarda y
// deshace.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Task, TodoList } from '@todo/core';
import {
  addList,
  addTask,
  applyImport,
  editTask,
  listOfTask,
  moveList,
  moveTask,
  moveTaskToList,
  parseLists,
  removeDone,
  removeList,
  removeTask,
  renameList,
  serializeLists,
  setDone,
  setUrgent,
  updateList,
} from '@todo/core';
import type { TodoApi } from '../platform.ts';

/** Estados anteriores como mucho guardados en la pila de deshacer. */
const MAX_UNDO = 50;

/** La hecha espera en su sitio antes de bajar a «Hechas» (`--dur-done-hold`). */
const DONE_HOLD_MS = 800;

export interface ListsController {
  lists: TodoList[];
  /** Fecha de inicio por texto de tarea pendiente. */
  ages: Record<string, string>;
  saveError: string | null;
  add(listId: string, text: string): void;
  edit(id: string, text: string): void;
  setDone(id: string, done: boolean): void;
  setUrgent(id: string, urgent: boolean): void;
  remove(id: string): void;
  removeDone(listId: string): void;
  move(id: string, toIndex: number): void;
  /** Mueve la tarea a otra lista (o reordena en la suya) en `toIndex` dentro del destino. */
  moveToList(id: string, toListId: string, toIndex: number): void;
  addList(title: string): string;
  renameList(listId: string, title: string): void;
  removeList(listId: string): void;
  moveList(listId: string, toIndex: number): void;
  /** Deshace el último cambio; `true` si había algo que deshacer. */
  undo(): boolean;
  /** Añade listas importadas al final; devuelve los ids añadidos. */
  importLists(imported: readonly TodoList[]): string[];
  retry(): void;
  reload(markdown: string): void;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** ¿Las dos listas tienen las mismas tareas, en el mismo orden y con los mismos campos? */
function sameTasks(a: readonly Task[], b: readonly Task[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((task, index) => {
    const other = b[index]!;
    return task.id === other.id && task.text === other.text && task.done === other.done && task.urgent === other.urgent;
  });
}

/** ¿Son las mismas listas (ids, títulos y tareas)? */
function sameLists(a: readonly TodoList[], b: readonly TodoList[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((list, index) => {
    const other = b[index]!;
    return list.id === other.id && list.title === other.title && sameTasks(list.tasks, other.tasks);
  });
}

/** Pendientes delante de las hechas dentro de una lista, conservando el orden relativo. */
function normalizeTasks(tasks: readonly Task[]): Task[] {
  return [...tasks.filter((task) => !task.done), ...tasks.filter((task) => task.done)];
}

/** Cada lista con las pendientes delante (tras deshacer se limpian los temporizadores de «hecha»). */
function normalizeLists(lists: readonly TodoList[]): TodoList[] {
  return lists.map((list) => ({ ...list, tasks: normalizeTasks(list.tasks) }));
}

export function useLists(api: TodoApi, initialMarkdown: string): ListsController {
  const newId = useCallback(() => crypto.randomUUID(), []);
  const [lists, setLists] = useState<TodoList[]>(() => parseLists(initialMarkdown, newId));
  const [ages, setAges] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const history = useRef<TodoList[][]>([]);
  const current = useRef(lists);
  current.current = lists;
  const doneTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const saving = useRef(false);
  const queued = useRef<TodoList[] | null>(null);

  const refreshAges = useCallback((): void => {
    api.getAges().then(setAges, (cause: unknown) => {
      console.error(`No se pudieron leer las fechas de las tareas: ${messageOf(cause)}`);
    });
  }, [api]);

  useEffect(() => {
    refreshAges();
  }, [refreshAges]);

  /** Guarda en serie: si hay uno en vuelo, deja el último estado en cola (se descarta el resto). */
  const flushSaves = useCallback((): void => {
    if (saving.current) return;
    const next = queued.current;
    if (next === null) return;
    queued.current = null;
    saving.current = true;
    api.saveTasks(serializeLists(next)).then(
      () => {
        saving.current = false;
        // Solo el último guardado decide el aviso: si hay otro en cola, mandará él.
        if (queued.current === null) setSaveError(null);
        refreshAges();
        flushSaves();
      },
      (cause: unknown) => {
        saving.current = false;
        if (queued.current === null) setSaveError(messageOf(cause));
        flushSaves();
      },
    );
  }, [api, refreshAges]);

  const save = useCallback(
    (next: readonly TodoList[]) => {
      queued.current = [...next];
      flushSaves();
    },
    [flushSaves],
  );

  const commit = useCallback(
    (next: TodoList[]) => {
      current.current = next;
      setLists(next);
      save(next);
    },
    [save],
  );

  const pushUndo = useCallback((previous: TodoList[]) => {
    const stack = history.current;
    stack.push(previous);
    if (stack.length > MAX_UNDO) stack.shift();
  }, []);

  const mutate = useCallback(
    (update: (board: TodoList[]) => TodoList[]) => {
      const previous = current.current;
      const next = update(previous);
      if (sameLists(previous, next)) return;
      pushUndo(previous);
      commit(next);
    },
    [commit, pushUndo],
  );

  /** Lista que contiene la tarea, o undefined. */
  const listIdOfTask = useCallback(
    (board: readonly TodoList[], id: string): string | undefined => listOfTask(board, id)?.id,
    [],
  );

  const add = useCallback(
    (listId: string, text: string) => mutate((board) => updateList(board, listId, (tasks) => addTask(tasks, text, newId))),
    [mutate, newId],
  );

  const edit = useCallback(
    (id: string, text: string) =>
      mutate((board) => {
        const listId = listIdOfTask(board, id);
        return listId === undefined ? board : updateList(board, listId, (tasks) => editTask(tasks, id, text));
      }),
    [mutate, listIdOfTask],
  );

  const changeUrgent = useCallback(
    (id: string, urgent: boolean) =>
      mutate((board) => {
        const listId = listIdOfTask(board, id);
        return listId === undefined ? board : updateList(board, listId, (tasks) => setUrgent(tasks, id, urgent));
      }),
    [mutate, listIdOfTask],
  );

  const remove = useCallback(
    (id: string) =>
      mutate((board) => {
        const listId = listIdOfTask(board, id);
        return listId === undefined ? board : updateList(board, listId, (tasks) => removeTask(tasks, id));
      }),
    [mutate, listIdOfTask],
  );

  const removeAllDone = useCallback(
    (listId: string) => mutate((board) => updateList(board, listId, removeDone)),
    [mutate],
  );

  const changeDone = useCallback(
    (id: string, done: boolean) => {
      // Un temporizador previo de la misma tarea ya no vale (§4.9).
      const previousTimer = doneTimers.current.get(id);
      if (previousTimer !== undefined) {
        clearTimeout(previousTimer);
        doneTimers.current.delete(id);
      }
      const previous = current.current;
      const list = listOfTask(previous, id);
      if (list === undefined) return;
      if (!done) {
        mutate((board) => updateList(board, list.id, (tasks) => setDone(tasks, id, false)));
        return;
      }
      // Marcar hecha: se pinta en su sitio y baja al principio de las hechas pasada la espera.
      if (!list.tasks.some((task) => task.id === id && !task.done)) return;
      const marked = updateList(previous, list.id, (tasks) =>
        tasks.map((task) => (task.id === id ? { ...task, done: true } : task)),
      );
      pushUndo(previous);
      commit(marked);
      const timer = setTimeout(() => {
        doneTimers.current.delete(id);
        const board = current.current;
        const now = listOfTask(board, id);
        if (now === undefined || !now.tasks.some((task) => task.id === id && task.done)) return;
        // Se vuelve a marcar desde el estado pendiente para que `setDone` la coloque bien.
        const reordered = updateList(board, now.id, (tasks) =>
          setDone(
            tasks.map((task) => (task.id === id ? { ...task, done: false } : task)),
            id,
            true,
          ),
        );
        current.current = reordered;
        setLists(reordered);
        save(reordered);
      }, DONE_HOLD_MS);
      doneTimers.current.set(id, timer);
    },
    [commit, mutate, pushUndo, save],
  );

  const move = useCallback(
    (id: string, toIndex: number) =>
      mutate((board) => {
        const listId = listIdOfTask(board, id);
        return listId === undefined ? board : updateList(board, listId, (tasks) => moveTask(tasks, id, toIndex));
      }),
    [mutate, listIdOfTask],
  );

  const moveToList = useCallback(
    (id: string, toListId: string, toIndex: number) => {
      // Si la tarea tenía pendiente la espera de «hecha», se aplica antes de mover (§4.9, v2.2).
      const timer = doneTimers.current.get(id);
      if (timer !== undefined) {
        clearTimeout(timer);
        doneTimers.current.delete(id);
      }
      mutate((board) => moveTaskToList(board, id, toListId, toIndex));
    },
    [mutate],
  );

  const addNewList = useCallback(
    (title: string): string => {
      const previous = current.current;
      const next = addList(previous, title, newId);
      if (next.length === previous.length) return '';
      pushUndo(previous);
      commit(next);
      return next[next.length - 1]!.id;
    },
    [commit, newId, pushUndo],
  );

  const rename = useCallback(
    (listId: string, title: string) => mutate((board) => renameList(board, listId, title)),
    [mutate],
  );

  const removeColumn = useCallback(
    (listId: string) => mutate((board) => removeList(board, listId)),
    [mutate],
  );

  const moveColumn = useCallback(
    (listId: string, toIndex: number) => mutate((board) => moveList(board, listId, toIndex)),
    [mutate],
  );

  const clearTimers = useCallback(() => {
    for (const timer of doneTimers.current.values()) clearTimeout(timer);
    doneTimers.current.clear();
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const undo = useCallback((): boolean => {
    clearTimers();
    const previous = history.current.pop();
    if (previous === undefined) return false;
    const restored = normalizeLists(previous);
    current.current = restored;
    setLists(restored);
    save(restored);
    return true;
  }, [clearTimers, save]);

  const importLists = useCallback(
    (imported: readonly TodoList[]): string[] => {
      const previous = current.current;
      const result = applyImport(previous, imported);
      if (result.addedIds.length === 0) return [];
      pushUndo(previous);
      commit(result.lists);
      return result.addedIds;
    },
    [commit, pushUndo],
  );

  const retry = useCallback(() => save(current.current), [save]);

  const reload = useCallback(
    (markdown: string) => {
      clearTimers();
      history.current = [];
      const next = parseLists(markdown, newId);
      current.current = next;
      setLists(next);
      refreshAges();
    },
    [clearTimers, newId, refreshAges],
  );

  return useMemo<ListsController>(
    () => ({
      lists,
      ages,
      saveError,
      add,
      edit,
      setDone: changeDone,
      setUrgent: changeUrgent,
      remove,
      removeDone: removeAllDone,
      move,
      moveToList,
      addList: addNewList,
      renameList: rename,
      removeList: removeColumn,
      moveList: moveColumn,
      undo,
      importLists,
      retry,
      reload,
    }),
    [
      lists,
      ages,
      saveError,
      add,
      edit,
      changeDone,
      changeUrgent,
      remove,
      removeAllDone,
      move,
      moveToList,
      addNewList,
      rename,
      removeColumn,
      moveColumn,
      undo,
      importLists,
      retry,
      reload,
    ],
  );
}
