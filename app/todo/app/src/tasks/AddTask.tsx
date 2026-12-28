// Campo «Añadir tarea» de una columna: Intro añade al final de
// las pendientes de esa lista.
import type { RefObject } from 'react';
import { Icon } from '@suite/ui';
import { t } from '../i18n/index.ts';

export interface AddTaskProps {
  inputRef: RefObject<HTMLInputElement | null>;
  /** Título de la lista, para el `aria-label`. */
  listTitle: string;
  onAdd(text: string): void;
  /** ↓ pasa el foco a la lista de esta columna. */
  onFocusList(): void;
}

export function AddTask(p: AddTaskProps) {
  return (
    <div className="todo-add">
      <span className="todo-add-icon" aria-hidden="true">
        <Icon name="plus" size={18} />
      </span>
      <input
        ref={p.inputRef}
        type="text"
        className="todo-add-input"
        aria-label={t('Añadir tarea a «{list}»', { list: p.listTitle })}
        title={t('Intro añade la tarea al final de las pendientes (Ctrl+N)')}
        placeholder={t('Añadir tarea')}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            const text = event.currentTarget.value.trim();
            if (text === '') return;
            p.onAdd(text);
            event.currentTarget.value = '';
            event.currentTarget.focus();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.value = '';
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            p.onFocusList();
          }
        }}
      />
    </div>
  );
}
