// Lista de una columna: dos grupos (pendientes y hechas), estados vacíos y marcadores de
// inserción del arrastre de filas, que gobierna el tablero.
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Button, Icon } from '@suite/ui';
import { t } from '../i18n/index.ts';
import { localDate, sinceOf, stoneFor, weeksBetween, type Stone, type Task, type TodoList } from '@todo/core';
import { TaskRow } from './TaskRow.tsx';

const ROLL_MS = 700;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export interface TaskListProps {
  list: TodoList;
  /** Fecha de inicio por texto de tarea pendiente. */
  ages: Record<string, string>;
  /** La lista contiene la tarea elegida: lleva `aria-activedescendant`. */
  active: boolean;
  selectedId: string | null;
  editingId: string | null;
  /** Tarea que se está arrastrando, o `null`. */
  draggingId: string | null;
  /** Destino del arrastre en esta lista (índice y sección), o `null` si no es la destino. */
  drop: { index: number; done: boolean } | null;
  onSelect(id: string): void;
  onToggleDone(id: string): void;
  onToggleUrgent(id: string): void;
  onRemove(id: string): void;
  onStartEdit(id: string): void;
  onCommitEdit(id: string, text: string): void;
  onCancelEdit(): void;
  onRemoveDone(): void;
  onRowPointerDown(event: ReactPointerEvent<HTMLDivElement>, taskId: string): void;
  onContextMenu(event: ReactMouseEvent<HTMLDivElement>, taskId: string): void;
}

/** Línea de inserción de 2 px con círculo en su extremo izquierdo (§4.12). */
function DropLine() {
  return <div className="todo-drop-line" aria-hidden="true" />;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION).matches;
}

export function TaskList(p: TaskListProps) {
  const tasks = p.list.tasks;
  const today = localDate(new Date());
  const [rolling, setRolling] = useState<Record<string, Stone>>({});
  const previousStones = useRef(new Map<string, Stone>());
  const rollTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const previous = previousStones.current;
    const current = new Map<string, Stone>();
    for (const task of tasks) {
      if (task.done) continue;
      const since = sinceOf(p.ages, task.text);
      if (since === undefined) continue;
      const stone = stoneFor(since, today);
      if (stone !== null) current.set(task.id, stone);
    }
    const started: Array<[string, Stone]> = [];
    for (const task of tasks) {
      if (!task.done) continue;
      const before = previous.get(task.id);
      if (before !== undefined) started.push([task.id, before]);
    }
    previousStones.current = current;
    if (started.length === 0 || prefersReducedMotion()) return;
    setRolling((all) => {
      const next = { ...all };
      for (const [id, stone] of started) next[id] = stone;
      return next;
    });
    for (const [id] of started) {
      const existing = rollTimers.current.get(id);
      if (existing !== undefined) clearTimeout(existing);
      const timer = setTimeout(() => {
        rollTimers.current.delete(id);
        setRolling((all) => {
          const next = { ...all };
          delete next[id];
          return next;
        });
      }, ROLL_MS);
      rollTimers.current.set(id, timer);
    }
  }, [tasks, p.ages, today]);

  useEffect(() => {
    const timers = rollTimers.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  // Una hecha recién marcada sigue en su sitio hasta que acaba la espera (§4.9).
  const isHeld = (task: Task, index: number) =>
    task.done && tasks.slice(index + 1).some((other) => !other.done);
  const pending = tasks.filter((task, index) => !task.done || isHeld(task, index));
  const done = tasks.filter((task, index) => task.done && !isHeld(task, index));
  const indexOf = new Map(tasks.map((task, index) => [task.id, index]));

  const active = p.draggingId !== null && p.drop !== null;
  const pendingDrop = active && p.drop!.done === false ? p.drop!.index : null;
  const doneDrop = active && p.drop!.done === true ? p.drop!.index : null;
  const pendingBefore = pendingDrop === null ? undefined : pending.find((task) => indexOf.get(task.id) === pendingDrop);
  const doneBefore = doneDrop === null ? undefined : done.find((task) => indexOf.get(task.id) === doneDrop);
  const lastPending = pending.length > 0 ? pending[pending.length - 1] : undefined;
  const lastDone = done.length > 0 ? done[done.length - 1] : undefined;
  // La línea de fin de pendientes va dentro del grupo de pendientes, nunca bajo «Hechas · n».
  const pendingAfter = pendingDrop !== null && pendingBefore === undefined && lastPending !== undefined;
  const doneAfter = doneDrop !== null && doneBefore === undefined && lastDone !== undefined;
  const pendingTopLine = pendingDrop !== null && pendingBefore === undefined && lastPending === undefined;
  const doneProvisional = doneDrop !== null && doneBefore === undefined && lastDone === undefined;

  const row = (task: Task) => {
    const index = indexOf.get(task.id) ?? 0;
    let dropPosition: 'before' | 'after' | null = null;
    if (pendingBefore?.id === task.id || doneBefore?.id === task.id) dropPosition = 'before';
    else if ((pendingAfter && lastPending?.id === task.id) || (doneAfter && lastDone?.id === task.id)) {
      dropPosition = 'after';
    }
    const since = sinceOf(p.ages, task.text);
    const stone: Stone | null = task.done || since === undefined ? null : stoneFor(since, today);
    const weeks = stone === null || since === undefined ? 0 : weeksBetween(since, today);
    return (
      <TaskRow
        key={task.id}
        task={task}
        stone={stone}
        weeks={weeks}
        rolling={task.done ? rolling[task.id] ?? null : null}
        index={index}
        selected={task.id === p.selectedId}
        editing={task.id === p.editingId}
        dragging={task.id === p.draggingId}
        dropPosition={dropPosition}
        onSelect={() => p.onSelect(task.id)}
        onToggleDone={() => p.onToggleDone(task.id)}
        onToggleUrgent={() => p.onToggleUrgent(task.id)}
        onRemove={() => p.onRemove(task.id)}
        onStartEdit={() => p.onStartEdit(task.id)}
        onCommitEdit={(text) => p.onCommitEdit(task.id, text)}
        onCancelEdit={p.onCancelEdit}
        onPointerDown={(event) => p.onRowPointerDown(event, task.id)}
        onContextMenu={(event) => p.onContextMenu(event, task.id)}
      />
    );
  };

  return (
    <div className="todo-list">
      <div
        className="todo-listbox"
        role="listbox"
        aria-label={p.list.title}
        aria-activedescendant={p.active && p.selectedId !== null ? `todo-row-${p.selectedId}` : undefined}
        tabIndex={0}
      >
        {tasks.length === 0 ? (
          <>
            {pendingTopLine ? <DropLine /> : null}
            <div className="todo-empty">
              <Icon name="list-checks" size={24} className="todo-empty-icon" />
              <p className="todo-empty-title">{t('No hay tareas.')}</p>
              <p className="todo-empty-hint">{t('Escribe arriba y pulsa Intro.')}</p>
            </div>
          </>
        ) : (
          <>
            <div className="todo-group" role="group" aria-label={t('Pendientes')}>
              {pendingTopLine ? <DropLine /> : null}
              {pending.length === 0 ? <p className="todo-nothing">{t('Nada pendiente.')}</p> : pending.map(row)}
            </div>
            {done.length > 0 ? (
              <div className="todo-group todo-group-done" role="group" aria-label={t('Hechas')}>
                <div className="todo-section-head">
                  <h3 className="todo-section-title">{t('Hechas · {count}', { count: done.length })}</h3>
                  <div className="todo-clear-done">
                    <Button variant="ghost" icon="trash-2" onClick={p.onRemoveDone}>
                      {t('Borrar hechas')}
                    </Button>
                  </div>
                </div>
                {done.map(row)}
              </div>
            ) : null}
            {doneProvisional ? (
              <div className="todo-group todo-group-provisional" aria-hidden="true">
                <div className="todo-section-head">
                  <h3 className="todo-section-title">{t('Hechas')}</h3>
                </div>
                <DropLine />
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
