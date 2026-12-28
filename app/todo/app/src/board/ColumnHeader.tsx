// Cabecera de columna: título, contador, menú y renombrar
// en línea. Es el asa para reordenar la columna (§4.7).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { IconButton, Menu, type MenuItem } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { TodoList } from '@todo/core';

export interface ColumnHeaderProps {
  list: TodoList;
  /** Posición 0-based de la columna. */
  index: number;
  /** Número total de columnas. */
  count: number;
  editing: boolean;
  onMenuOpenChange(open: boolean): void;
  onStartRename(): void;
  onCommitRename(title: string): void;
  onCancelRename(): void;
  onRemoveList(): void;
  onRemoveDone(): void;
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
}

/** Campo de renombrar en línea: Intro guarda, Esc cancela, perder el foco guarda (§4.4). */
function RenameInput(p: { initial: string; onCommit(title: string): void; onCancel(): void }) {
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
      className="todo-col-title-input"
      aria-label={t('Nombre de la lista')}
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

export function ColumnHeader(p: ColumnHeaderProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const wasEditing = useRef(false);
  const pending = p.list.tasks.filter((task) => !task.done).length;
  const doneCount = p.list.tasks.length - pending;
  const hintId = `todo-list-hint-${p.list.id}`;
  const titleId = `todo-list-title-${p.list.id}`;

  // Al terminar de renombrar (Intro o Esc) el foco vuelve al título (§4.4).
  useEffect(() => {
    if (wasEditing.current && !p.editing) titleRef.current?.focus();
    wasEditing.current = p.editing;
  }, [p.editing]);

  const items: MenuItem[] = [
    { id: 'rename', label: t('Renombrar'), icon: 'pencil', shortcut: 'F2' },
    { id: 'clear-done', label: t('Borrar hechas'), icon: 'trash-2', disabled: doneCount === 0 },
    { id: 'remove', label: t('Borrar lista'), icon: 'trash', danger: true, separatorBefore: true, disabled: p.count <= 1 },
  ];

  const closeMenu = () => {
    setMenuOpen(false);
    p.onMenuOpenChange(false);
  };

  const select = (id: string) => {
    closeMenu();
    if (id === 'rename') p.onStartRename();
    else if (id === 'clear-done') p.onRemoveDone();
    else if (id === 'remove') p.onRemoveList();
  };

  return (
    <div className="todo-col-header" onPointerDown={p.onPointerDown}>
      {p.editing ? (
        <RenameInput initial={p.list.title} onCommit={p.onCommitRename} onCancel={p.onCancelRename} />
      ) : (
        <>
          <h2
            id={titleId}
            ref={titleRef}
            className="todo-col-title"
            tabIndex={0}
            title={p.list.title}
            aria-describedby={hintId}
            onDoubleClick={p.onStartRename}
            onKeyDown={(event) => {
              if (event.key === 'F2' || event.key === 'Enter') {
                event.preventDefault();
                p.onStartRename();
              }
            }}
          >
            {p.list.title}
          </h2>
          {pending > 0 ? (
            <span className="todo-col-count">
              {pending}
              <span className="sr-only">{pending === 1 ? t(' pendiente') : t(' pendientes')}</span>
            </span>
          ) : null}
          <span className="sr-only" id={hintId}>
            {t(
              'Lista {index} de {count}. F2 para renombrar; Alt+flecha izquierda y Alt+flecha derecha para moverla.',
              { index: p.index + 1, count: p.count },
            )}
          </span>
          <span className="todo-col-spacer" />
          <IconButton
            icon="ellipsis"
            label={t('Opciones de la lista «{title}»', { title: p.list.title })}
            onClick={(event) => {
              setAnchor(event.currentTarget as HTMLElement);
              setMenuOpen(true);
              p.onMenuOpenChange(true);
            }}
          />
          {menuOpen && anchor !== null ? (
            <Menu items={items} anchor={anchor} placement="below" onSelect={select} onClose={closeMenu} />
          ) : null}
        </>
      )}
    </div>
  );
}
