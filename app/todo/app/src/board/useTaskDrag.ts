// Arrastre de filas a nivel de tablero: decide la columna
// destino por la x del puntero y la posición por el centro vertical de las filas de la sección
// de la arrastrada, comparte el fantasma y la línea de inserción entre todas las columnas y
// desplaza el tablero y la columna destino.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { TodoList } from '@todo/core';
import { AUTOSCROLL_EDGE, DRAG_THRESHOLD, useAutoScroll } from './useAutoScroll.ts';

/** Destino de un arrastre de fila: lista, índice de inserción y sección de la arrastrada. */
export interface TaskDrop {
  listId: string;
  index: number;
  /** `true` si la tarea arrastrada está hecha: la sección destino es «hechas». */
  done: boolean;
}

export interface TaskDragHandlers {
  draggingId: string | null;
  drop: TaskDrop | null;
  ghost: { text: string; x: number; y: number } | null;
  start(event: ReactPointerEvent<HTMLElement>, listId: string, taskId: string): void;
  move(event: ReactPointerEvent<HTMLElement>): void;
  finish(move: boolean): void;
}

export interface TaskDragOptions {
  lists: TodoList[];
  boardRef: RefObject<HTMLElement | null>;
  /** Aplica el movimiento (a otra lista o reordenación) con el índice final. */
  onMove(id: string, toListId: string, toIndex: number): void;
  /** Avisa del inicio y del fin del arrastre (espera de la recarga externa, §4.15). */
  onActiveChange(active: boolean): void;
}

interface Origin {
  taskId: string;
  listId: string;
  x: number;
  y: number;
  done: boolean;
}

/** Columna del tablero con ese id, o `null` (sin depender del selector con comillas). */
function columnOf(board: HTMLElement, listId: string): HTMLElement | null {
  for (const column of board.querySelectorAll<HTMLElement>('.todo-column[data-list-id]')) {
    if (column.dataset.listId === listId) return column;
  }
  return null;
}

/** Columna del elemento bajo el puntero, usada si el DOM no tiene geometría. */
function targetColumnId(target: EventTarget | null): string | null {
  const hit = target instanceof HTMLElement ? target.closest('[data-list-id]') : null;
  return hit instanceof HTMLElement ? (hit.dataset.listId ?? null) : null;
}

/**
 * Columna cuya x visible contiene al puntero (§4.12): recorta la x al ancho visible del tablero
 * y, si cae en un hueco o fuera, elige el borde más cercano; a igual distancia conserva la
 * destino anterior.
 */
function columnIdAt(board: HTMLElement, clientX: number, previousId: string | null): string | null {
  const rect = board.getBoundingClientRect();
  const left = rect.left + board.clientLeft;
  const width = board.clientWidth > 0 ? board.clientWidth : rect.width;
  const right = left + width;
  const x = Math.min(Math.max(clientX, left), right);
  const columns = [...board.querySelectorAll<HTMLElement>('.todo-column[data-list-id]')].filter((column) => {
    const columnRect = column.getBoundingClientRect();
    return columnRect.width > 0 && columnRect.right > left && columnRect.left < right;
  });
  let nearest: string | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const column of columns) {
    const columnRect = column.getBoundingClientRect();
    if (x >= columnRect.left && x <= columnRect.right) return column.dataset.listId ?? null;
    const distance = Math.min(Math.abs(x - columnRect.left), Math.abs(x - columnRect.right));
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = column.dataset.listId ?? null;
    } else if (distance === nearestDistance && column.dataset.listId === previousId) {
      nearest = previousId;
    }
  }
  return nearest;
}

/**
 * Índice de inserción entre las filas de la sección de la arrastrada (§4.12): la primera fila
 * (sin contar la arrastrada) cuyo centro vertical queda por debajo de la y del puntero; si
 * ninguna, el final de la sección (`end`).
 */
function insertionIndex(
  column: HTMLElement,
  draggedId: string,
  done: boolean,
  clientY: number,
  end: number,
): number {
  for (const row of column.querySelectorAll<HTMLElement>('[data-task-index]')) {
    if (row.dataset.taskId === draggedId) continue;
    if (row.classList.contains('is-done') !== done) continue;
    const rect = row.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) return Number(row.dataset.taskIndex);
  }
  return end;
}

export function useTaskDrag(p: TaskDragOptions): TaskDragHandlers {
  const origin = useRef<Origin | null>(null);
  const draggingRef = useRef<string | null>(null);
  const dropRef = useRef<TaskDrop | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const capture = useRef<{ element: HTMLElement; pointerId: number } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<TaskDrop | null>(null);
  const [ghost, setGhost] = useState<{ text: string; x: number; y: number } | null>(null);
  const listsRef = useRef(p.lists);
  listsRef.current = p.lists;

  const releaseCapture = useCallback(() => {
    const held = capture.current;
    capture.current = null;
    if (held === null) return;
    if (typeof held.element.hasPointerCapture === 'function' && held.element.hasPointerCapture(held.pointerId)) {
      held.element.releasePointerCapture(held.pointerId);
    }
  }, []);

  /** Destino según el puntero: columna por x, índice por el centro de las filas de su sección. */
  const resolveDrop = useCallback(
    (clientX: number, clientY: number, target: EventTarget | null): TaskDrop | null => {
      const board = p.boardRef.current;
      const from = origin.current;
      if (board === null || from === null) return null;
      const listId = columnIdAt(board, clientX, dropRef.current?.listId ?? null) ?? targetColumnId(target);
      if (listId === null) return null;
      const list = listsRef.current.find((candidate) => candidate.id === listId);
      if (list === undefined) return null;
      const pendingCount = list.tasks.filter((task) => !task.done).length;
      const end = from.done ? list.tasks.length : pendingCount;
      const column = columnOf(board, listId);
      const index = column === null ? end : insertionIndex(column, from.taskId, from.done, clientY, end);
      if (listId === from.listId) {
        const originIndex = list.tasks.findIndex((task) => task.id === from.taskId);
        const to = originIndex >= 0 && originIndex < index ? index - 1 : index;
        // Sin indicador si el destino es la posición de origen (§4.12).
        if (to === originIndex) return null;
      }
      return { listId, index, done: from.done };
    },
    [p.boardRef],
  );

  // Autodesplazamiento en los dos ejes; cada cuadro recalcula el destino bajo el puntero.
  const autoScroll = useAutoScroll(() => {
    const pointer = lastPointer.current;
    if (pointer === null || draggingRef.current === null) return;
    const next = resolveDrop(pointer.x, pointer.y, null);
    dropRef.current = next;
    setDrop(next);
  });

  const applyAutoScroll = useCallback(
    (clientX: number, clientY: number, target: TaskDrop | null) => {
      const board = p.boardRef.current;
      if (board !== null) {
        const rect = board.getBoundingClientRect();
        if (rect.width > 0) {
          const edge = Math.min(AUTOSCROLL_EDGE, rect.width / 2);
          if (clientX < rect.left + edge) autoScroll.track(board, 'x', -1, Math.max(0, clientX - rect.left));
          else if (clientX > rect.right - edge) autoScroll.track(board, 'x', 1, Math.max(0, rect.right - clientX));
          else autoScroll.stop('x');
        } else autoScroll.stop('x');
      }
      const body = board === null || target === null ? null : columnOf(board, target.listId)?.querySelector<HTMLElement>('.todo-column-body') ?? null;
      if (body !== null) {
        const rect = body.getBoundingClientRect();
        if (rect.height > 0) {
          const edge = Math.min(AUTOSCROLL_EDGE, rect.height * 0.25);
          if (clientY < rect.top + edge) autoScroll.track(body, 'y', -1, Math.max(0, clientY - rect.top));
          else if (clientY > rect.bottom - edge) autoScroll.track(body, 'y', 1, Math.max(0, rect.bottom - clientY));
          else autoScroll.stop('y');
        } else autoScroll.stop('y');
      } else autoScroll.stop('y');
    },
    [autoScroll, p.boardRef],
  );

  const finish = useCallback(
    (move: boolean) => {
      const from = origin.current;
      const target = dropRef.current;
      const dragging = draggingRef.current;
      origin.current = null;
      draggingRef.current = null;
      dropRef.current = null;
      lastPointer.current = null;
      setDraggingId(null);
      setDrop(null);
      setGhost(null);
      autoScroll.stop();
      releaseCapture();
      if (move && from !== null && dragging !== null && target !== null) {
        const list = listsRef.current.find((candidate) => candidate.id === from.listId);
        const originIndex = list?.tasks.findIndex((task) => task.id === from.taskId) ?? -1;
        const to =
          target.listId === from.listId && originIndex >= 0 && originIndex < target.index
            ? target.index - 1
            : target.index;
        p.onMove(dragging, target.listId, to);
      }
      if (dragging !== null) p.onActiveChange(false);
    },
    [autoScroll, p, releaseCapture],
  );

  const start = useCallback((event: ReactPointerEvent<HTMLElement>, listId: string, taskId: string) => {
    if (event.button !== 0) return;
    const hit = event.target as HTMLElement;
    if (hit.closest('button, input') !== null) return;
    const task = listsRef.current.find((list) => list.id === listId)?.tasks.find((candidate) => candidate.id === taskId);
    if (task === undefined) return;
    origin.current = { taskId, listId, x: event.clientX, y: event.clientY, done: task.done };
    const element = event.currentTarget;
    if (typeof element.setPointerCapture === 'function') {
      element.setPointerCapture(event.pointerId);
      capture.current = { element, pointerId: event.pointerId };
    }
  }, []);

  const move = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const from = origin.current;
      if (from === null) return;
      if (event.buttons === 0) {
        finish(false);
        return;
      }
      if (draggingRef.current === null) {
        if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_THRESHOLD) return;
        draggingRef.current = from.taskId;
        setDraggingId(from.taskId);
        p.onActiveChange(true);
      }
      const task = listsRef.current.flatMap((list) => list.tasks).find((item) => item.id === from.taskId);
      setGhost({ text: task?.text ?? '', x: event.clientX, y: event.clientY });
      lastPointer.current = { x: event.clientX, y: event.clientY };
      const next = resolveDrop(event.clientX, event.clientY, event.target);
      dropRef.current = next;
      setDrop(next);
      applyAutoScroll(event.clientX, event.clientY, next);
    },
    [applyAutoScroll, finish, p, resolveDrop],
  );

  // Soltar el botón, cancelar, Esc o perder el foco de la ventana terminan el gesto (§4.12).
  useEffect(() => {
    if (draggingId === null) return;
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      finish(false);
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [draggingId, finish]);

  return { draggingId, drop, ghost, start, move, finish };
}
