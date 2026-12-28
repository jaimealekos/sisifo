// Tablero de columnas: desplazamiento horizontal con
// la rueda sobre el espacio libre, reordenación de columnas arrastrando la cabecera y arrastre de
// filas entre columnas, que gobierna el hook `useTaskDrag` a nivel de tablero.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { TodoList } from '@todo/core';
import { Column } from './Column.tsx';
import { NewListButton } from './NewListButton.tsx';
import { AUTOSCROLL_EDGE, DRAG_THRESHOLD, useAutoScroll } from './useAutoScroll.ts';
import { useTaskDrag } from './useTaskDrag.ts';

/** Píxeles por línea cuando la rueda informa en líneas (`deltaMode` 1). */
const WHEEL_LINE_PX = 40;

export interface BoardProps {
  lists: TodoList[];
  /** Fecha de inicio por texto de tarea pendiente. */
  ages: Record<string, string>;
  selectedId: string | null;
  taskEditingId: string | null;
  titleEditingId: string | null;
  onAdd(listId: string, text: string): void;
  onSelect(id: string): void;
  onToggleDone(id: string): void;
  onToggleUrgent(id: string): void;
  onRemove(id: string): void;
  onStartEdit(id: string): void;
  onCommitEdit(id: string, text: string): void;
  onCancelEdit(): void;
  /** Mueve una tarea a otra lista (o la reordena en la suya) en la posición indicada. */
  onMoveTaskToList(id: string, toListId: string, toIndex: number): void;
  onRemoveDone(listId: string): void;
  onFocusList(listId: string): void;
  onStartRename(listId: string): void;
  onCommitRename(listId: string, title: string): void;
  onCancelRename(): void;
  onRemoveList(listId: string): void;
  onMenuOpenChange(open: boolean): void;
  /** Índice final de la columna en el array resultante. */
  onMoveColumn(listId: string, toIndex: number): void;
  onNewList(): void;
  onTaskMenu(taskId: string, anchor: { x: number; y: number }): void;
  /** `true` al empezar un arrastre de fila y `false` al terminar (§4.15). */
  onTaskDragChange(active: boolean): void;
}

export function Board(p: BoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; title: string } | null>(null);
  const draggingRef = useRef<string | null>(null);
  const dropRef = useRef<number | null>(null);
  const start = useRef<{ id: string; x: number; y: number; title: string } | null>(null);
  const capture = useRef<{ element: HTMLElement; pointerId: number } | null>(null);
  const autoScroll = useAutoScroll();

  const taskDrag = useTaskDrag({
    lists: p.lists,
    boardRef,
    onMove: p.onMoveTaskToList,
    onActiveChange: p.onTaskDragChange,
  });
  const draggingTaskListId =
    taskDrag.draggingId === null
      ? null
      : p.lists.find((list) => list.tasks.some((task) => task.id === taskDrag.draggingId))?.id ?? null;

  /** Suelta la captura de puntero si sigue activa. */
  const releaseCapture = useCallback(() => {
    const held = capture.current;
    capture.current = null;
    if (held === null) return;
    if (typeof held.element.hasPointerCapture === 'function' && held.element.hasPointerCapture(held.pointerId)) {
      held.element.releasePointerCapture(held.pointerId);
    }
  }, []);

  const setDrop = useCallback((index: number | null) => {
    dropRef.current = index;
    setDropIndex(index);
  }, []);

  // Termina el arrastre de columna. Con `move` a true reordena; si no, solo limpia (Esc, cancelar).
  const endColumnDrag = useCallback(
    (move: boolean) => {
      const origin = start.current;
      const drop = dropRef.current;
      const dragging = draggingRef.current;
      start.current = null;
      draggingRef.current = null;
      dropRef.current = null;
      setDraggingId(null);
      setDropIndex(null);
      setGhost(null);
      autoScroll.stop();
      releaseCapture();
      if (!move || origin === null || dragging === null || drop === null) return;
      const originIndex = p.lists.findIndex((list) => list.id === origin.id);
      if (originIndex < 0) return;
      const to = drop > originIndex ? drop - 1 : drop;
      if (to === originIndex) return;
      p.onMoveColumn(dragging, to);
    },
    [autoScroll, p, releaseCapture],
  );

  useEffect(() => {
    if (draggingId === null) return;
    const onUp = () => endColumnDrag(true);
    const onCancel = () => endColumnDrag(false);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [draggingId, endColumnDrag]);

  useEffect(() => {
    if (draggingId === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      endColumnDrag(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draggingId, endColumnDrag]);

  /** Rueda vertical sobre el espacio libre del tablero → desplazamiento horizontal (§4.1). */
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (board === null) return;
    const onWheel = (event: WheelEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('.todo-column') !== null) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const factor = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? board.clientWidth : 1;
      board.scrollLeft += event.deltaY * factor;
    };
    board.addEventListener('wheel', onWheel, { passive: false });
    return () => board.removeEventListener('wheel', onWheel);
  }, []);

  const onColumnPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input') !== null) return;
    const section = target.closest('[data-list-id]');
    if (!(section instanceof HTMLElement)) return;
    const id = section.dataset.listId ?? null;
    const list = id === null ? undefined : p.lists.find((candidate) => candidate.id === id);
    if (list === undefined) return;
    start.current = { id: list.id, x: event.clientX, y: event.clientY, title: list.title };
    // Captura el puntero para seguir el arrastre aunque salga de la cabecera (§4.7).
    const header = event.currentTarget;
    if (typeof header.setPointerCapture === 'function') {
      header.setPointerCapture(event.pointerId);
      capture.current = { element: header, pointerId: event.pointerId };
    }
  };

  const trackColumnScroll = useCallback(
    (clientX: number) => {
      const board = boardRef.current;
      if (board === null) return;
      const rect = board.getBoundingClientRect();
      if (rect.width <= 0) return;
      const edge = Math.min(AUTOSCROLL_EDGE, rect.width / 2);
      if (clientX < rect.left + edge) {
        autoScroll.track(board, 'x', -1, Math.max(0, clientX - rect.left));
      } else if (clientX > rect.right - edge) {
        autoScroll.track(board, 'x', 1, Math.max(0, rect.right - clientX));
      } else {
        autoScroll.stop();
      }
    },
    [autoScroll],
  );

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    taskDrag.move(event);
    const origin = start.current;
    if (origin === null) return;
    // Si el botón ya no está pulsado (se soltó fuera), se cancela (§4.7).
    if (event.buttons === 0) {
      endColumnDrag(false);
      return;
    }
    if (draggingRef.current === null) {
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < DRAG_THRESHOLD) return;
      draggingRef.current = origin.id;
      setDraggingId(origin.id);
    }
    setGhost({ x: event.clientX, y: event.clientY, title: origin.title });
    const column = (event.target as HTMLElement).closest('[data-list-id]');
    if (column instanceof HTMLElement) {
      const index = p.lists.findIndex((list) => list.id === column.dataset.listId);
      if (index >= 0) {
        const rect = column.getBoundingClientRect();
        setDrop(index + (event.clientX > rect.left + rect.width / 2 ? 1 : 0));
      }
    }
    trackColumnScroll(event.clientX);
  };

  const column = (list: TodoList, index: number) => (
    <Column
      key={list.id}
      list={list}
      ages={p.ages}
      index={index}
      count={p.lists.length}
      dragging={draggingId === list.id}
      dropTarget={
        taskDrag.drop !== null && taskDrag.drop.listId === list.id && taskDrag.drop.listId !== draggingTaskListId
      }
      draggingTaskId={taskDrag.draggingId}
      drop={taskDrag.drop !== null && taskDrag.drop.listId === list.id ? taskDrag.drop : null}
      selectedId={p.selectedId}
      taskEditingId={p.taskEditingId}
      titleEditingId={p.titleEditingId}
      onAdd={p.onAdd}
      onSelect={p.onSelect}
      onToggleDone={p.onToggleDone}
      onToggleUrgent={p.onToggleUrgent}
      onRemove={p.onRemove}
      onStartEdit={p.onStartEdit}
      onCommitEdit={p.onCommitEdit}
      onCancelEdit={p.onCancelEdit}
      onRowPointerDown={(event, id) => taskDrag.start(event, list.id, id)}
      onContextMenu={(event, id) => p.onTaskMenu(id, { x: event.clientX, y: event.clientY })}
      onRemoveDone={p.onRemoveDone}
      onFocusList={p.onFocusList}
      onStartRename={p.onStartRename}
      onCommitRename={p.onCommitRename}
      onCancelRename={p.onCancelRename}
      onRemoveList={p.onRemoveList}
      onMenuOpenChange={p.onMenuOpenChange}
      onColumnPointerDown={onColumnPointerDown}
    />
  );

  const nodes: ReactNode[] = [];
  p.lists.forEach((list, index) => {
    if (draggingId !== null && dropIndex === index) {
      nodes.push(<div key={`todo-drop-${index}`} className="todo-col-drop" aria-hidden="true" />);
    }
    nodes.push(column(list, index));
  });
  if (draggingId !== null && dropIndex === p.lists.length) {
    nodes.push(<div key="todo-drop-end" className="todo-col-drop" aria-hidden="true" />);
  }

  return (
    <div
      className="todo-board"
      ref={boardRef}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        endColumnDrag(true);
        taskDrag.finish(true);
      }}
      onPointerCancel={() => {
        endColumnDrag(false);
        taskDrag.finish(false);
      }}
    >
      {nodes}
      <NewListButton onClick={p.onNewList} />
      {draggingId !== null && ghost !== null ? (
        <div className="todo-col-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
          {ghost.title}
        </div>
      ) : null}
      {taskDrag.ghost !== null ? (
        <div className="todo-task-ghost" style={{ left: taskDrag.ghost.x, top: taskDrag.ghost.y }} aria-hidden="true">
          {taskDrag.ghost.text}
        </div>
      ) : null}
    </div>
  );
}
