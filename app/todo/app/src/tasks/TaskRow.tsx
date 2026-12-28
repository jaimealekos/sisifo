// Fila de tarea: casilla, texto, piedra, urgente y borrar; edición en línea
//.
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Icon, type IconName } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { Stone, Task } from '@todo/core';

const STONE_SIZES: Record<Stone, number> = { pebble: 8, stone: 11, rock: 14 };
const STONE_PATHS: Record<Stone, string> = {
  pebble: 'M3 9.5 L4.5 5 L8 3.5 L11.5 5.5 L13 9 L11 12 L6.5 12.5 Z',
  stone: 'M2 10.5 L3.5 5 L7 2.5 L11.5 3.5 L14 7.5 L12.5 11 L8.5 13.5 L4 12.5 Z',
  rock: 'M1.5 10 L3 5.5 L5.5 2 L9.5 1.5 L13.5 4.5 L14.5 9 L12 13 L8 14.5 L4 13 Z',
};

/** Silueta irregular de la piedra, del tamaño de su tipo. */
function StoneShape(p: { stone: Stone }) {
  const size = STONE_SIZES[p.stone];
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={STONE_PATHS[p.stone]} />
    </svg>
  );
}

/** Piedra de la fila, con nombre accesible y sin foco propio. */
function StoneMark(p: { stone: Stone; label: string }) {
  return (
    <span className="todo-stone" role="img" aria-label={p.label} title={p.label}>
      <StoneShape stone={p.stone} />
    </span>
  );
}

export interface TaskRowProps {
  task: Task;
  /** Piedra que ha ganado la tarea; `null` si no lleva. */
  stone: Stone | null;
  /** Semanas completas desde que empezó la tarea (para el nombre accesible). */
  weeks: number;
  /** Piedra que está rodando tras marcar hecha; `null` si no hay animación. */
  rolling: Stone | null;
  /** Índice global dentro de la lista (lo usa la reordenación). */
  index: number;
  selected: boolean;
  editing: boolean;
  dragging: boolean;
  /** `'before'`/`'after'` si el arrastre inserta aquí; `null` si no. */
  dropPosition: 'before' | 'after' | null;
  onSelect(): void;
  onToggleDone(): void;
  onToggleUrgent(): void;
  onRemove(): void;
  onStartEdit(): void;
  onCommitEdit(text: string): void;
  onCancelEdit(): void;
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
  onContextMenu(event: ReactMouseEvent<HTMLDivElement>): void;
}

/** Botón de fila: mismo aspecto que `IconButton` pero fuera del orden de tabulación (§7). */
function RowAction(p: {
  className: string;
  icon: IconName;
  label: string;
  active?: boolean;
  onClick(event: ReactMouseEvent): void;
}) {
  return (
    <button
      type="button"
      className={`icon-btn icon-btn-md ${p.className}`}
      aria-label={p.label}
      title={p.label}
      aria-pressed={p.active === true ? true : undefined}
      tabIndex={-1}
      onClick={p.onClick}
    >
      <Icon name={p.icon} size={18} />
    </button>
  );
}

/** Campo de edición en línea: Intro guarda, Esc cancela y perder el foco guarda (§4.10). */
function EditInput(p: { initial: string; onCommit(text: string): void; onCancel(): void }) {
  const [value, setValue] = useState(p.initial);
  const ref = useRef<HTMLInputElement>(null);
  // Un blur que siga a Intro/Esc no vuelve a guardar (el input se desmonta).
  const closed = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  return (
    <input
      ref={ref}
      className="todo-edit"
      aria-label={t('Editar tarea')}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          closed.current = true;
          p.onCommit(value);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          closed.current = true;
          p.onCancel();
        }
      }}
      onBlur={() => {
        if (!closed.current) p.onCommit(value);
      }}
    />
  );
}

export function TaskRow(p: TaskRowProps) {
  const { task } = p;
  const name = task.urgent
    ? task.done
      ? t('{task}, urgente, hecha', { task: task.text })
      : t('{task}, urgente', { task: task.text })
    : task.done
      ? t('{task}, hecha', { task: task.text })
      : task.text;
  const classes = ['todo-row'];
  if (task.done) classes.push('is-done');
  if (task.urgent) classes.push('is-urgent');
  if (p.selected) classes.push('is-selected');
  if (p.editing) classes.push('is-editing');
  if (p.dragging) classes.push('is-dragging');
  if (p.dropPosition !== null) classes.push('is-drop-target');
  if (p.dropPosition === 'after') classes.push('is-drop-after');
  if (p.stone !== null) classes.push('has-stone');
  const stoneLabel = t('Lleva {n} semanas aquí', { n: p.weeks });

  return (
    <div
      id={`todo-row-${task.id}`}
      role="option"
      aria-selected={p.selected}
      aria-checked={task.done}
      aria-label={name}
      aria-description={p.stone === null ? undefined : stoneLabel}
      className={classes.join(' ')}
      data-task-id={task.id}
      data-task-index={p.index}
      tabIndex={-1}
      onClick={p.onSelect}
      onDoubleClick={p.onStartEdit}
      onPointerDown={p.onPointerDown}
      onContextMenu={(event) => {
        if (p.editing) return;
        event.preventDefault();
        p.onContextMenu(event);
      }}
    >
      <span className="todo-check-cell">
        <button
          type="button"
          className="todo-check"
          aria-hidden="true"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            p.onToggleDone();
          }}
        >
          <Icon name="check" size={14} strokeWidth={2.5} />
        </button>
      </span>
      {p.editing ? (
        <EditInput initial={task.text} onCommit={p.onCommitEdit} onCancel={p.onCancelEdit} />
      ) : (
        <span className="todo-text">{task.text}</span>
      )}
      {p.stone !== null ? <StoneMark stone={p.stone} label={stoneLabel} /> : null}
      <RowAction
        className={`todo-urgent${task.urgent ? ' is-on' : ''}`}
        icon="flag"
        label={task.urgent ? t('Quitar urgente (U)') : t('Marcar urgente (U)')}
        active={task.urgent}
        onClick={(event) => {
          event.stopPropagation();
          p.onToggleUrgent();
        }}
      />
      <RowAction
        className="todo-remove"
        icon="trash-2"
        label={t('Borrar (Supr)')}
        onClick={(event) => {
          event.stopPropagation();
          p.onRemove();
        }}
      />
      {p.rolling !== null && task.done ? (
        <span className="todo-stone-roll" aria-hidden="true">
          <StoneShape stone={p.rolling} />
        </span>
      ) : null}
    </div>
  );
}
