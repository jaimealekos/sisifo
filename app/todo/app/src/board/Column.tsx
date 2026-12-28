// Columna de una lista: cabecera, «Añadir tarea» propio y la
// lista de esa lista dentro de una zona que se desplaza sola.
import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { TodoList } from '@todo/core';
import { AddTask } from '../tasks/AddTask.tsx';
import { TaskList } from '../tasks/TaskList.tsx';
import { ColumnHeader } from './ColumnHeader.tsx';

export interface ColumnProps {
  list: TodoList;
  /** Fecha de inicio por texto de tarea pendiente. */
  ages: Record<string, string>;
  index: number;
  count: number;
  selectedId: string | null;
  taskEditingId: string | null;
  titleEditingId: string | null;
  dragging: boolean;
  /** Columna destino de un arrastre de fila a otra lista (§4.12). */
  dropTarget: boolean;
  /** Tarea que se arrastra, o `null`. */
  draggingTaskId: string | null;
  /** Destino del arrastre en esta lista, o `null` si no es la destino. */
  drop: { index: number; done: boolean } | null;
  onAdd(listId: string, text: string): void;
  onSelect(id: string): void;
  onToggleDone(id: string): void;
  onToggleUrgent(id: string): void;
  onRemove(id: string): void;
  onStartEdit(id: string): void;
  onCommitEdit(id: string, text: string): void;
  onCancelEdit(): void;
  onRowPointerDown(event: ReactPointerEvent<HTMLDivElement>, id: string): void;
  onContextMenu(event: ReactMouseEvent<HTMLDivElement>, id: string): void;
  onRemoveDone(listId: string): void;
  onFocusList(listId: string): void;
  onStartRename(listId: string): void;
  onCommitRename(listId: string, title: string): void;
  onCancelRename(): void;
  onRemoveList(listId: string): void;
  onMenuOpenChange(open: boolean): void;
  onColumnPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
}

export function Column(p: ColumnProps) {
  const addRef = useRef<HTMLInputElement>(null);
  const active = p.selectedId !== null && p.list.tasks.some((task) => task.id === p.selectedId);

  return (
    <section
      className={`todo-column${p.dragging ? ' is-dragging' : ''}${p.dropTarget ? ' is-drop-target' : ''}`}
      data-list-id={p.list.id}
      aria-labelledby={`todo-list-title-${p.list.id}`}
    >
      <ColumnHeader
        list={p.list}
        index={p.index}
        count={p.count}
        editing={p.titleEditingId === p.list.id}
        onMenuOpenChange={p.onMenuOpenChange}
        onStartRename={() => p.onStartRename(p.list.id)}
        onCommitRename={(title) => p.onCommitRename(p.list.id, title)}
        onCancelRename={p.onCancelRename}
        onRemoveList={() => p.onRemoveList(p.list.id)}
        onRemoveDone={() => p.onRemoveDone(p.list.id)}
        onPointerDown={p.onColumnPointerDown}
      />
      <AddTask
        inputRef={addRef}
        listTitle={p.list.title}
        onAdd={(text) => p.onAdd(p.list.id, text)}
        onFocusList={() => p.onFocusList(p.list.id)}
      />
      <div className="todo-column-body">
        <TaskList
          list={p.list}
          ages={p.ages}
          active={active}
          selectedId={p.selectedId}
          editingId={p.taskEditingId}
          draggingId={p.draggingTaskId}
          drop={p.drop}
          onSelect={p.onSelect}
          onToggleDone={p.onToggleDone}
          onToggleUrgent={p.onToggleUrgent}
          onRemove={p.onRemove}
          onStartEdit={p.onStartEdit}
          onCommitEdit={p.onCommitEdit}
          onCancelEdit={p.onCancelEdit}
          onRemoveDone={() => p.onRemoveDone(p.list.id)}
          onRowPointerDown={p.onRowPointerDown}
          onContextMenu={p.onContextMenu}
        />
      </div>
    </section>
  );
}
