// Menú contextual de una fila: editar, hecha, urgente,
// mover a otra lista y borrar. Bloque «Mover a» con un elemento por cada otra lista.
import { Menu, type MenuItem } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { Task, TodoList } from '@todo/core';
import { truncate } from '../shell/text.ts';

export interface TaskMenuProps {
  task: Task;
  lists: TodoList[];
  anchor: { x: number; y: number } | HTMLElement;
  onEdit(): void;
  onToggleDone(): void;
  onToggleUrgent(): void;
  onMove(toListId: string): void;
  onRemove(): void;
  onClose(): void;
}

export function TaskMenu(p: TaskMenuProps) {
  const index = p.lists.findIndex((list) => list.tasks.some((task) => task.id === p.task.id));
  if (index < 0) return null;

  const others = p.lists.map((list, at) => ({ list, at })).filter(({ at }) => at !== index);
  const moveItems: MenuItem[] =
    others.length === 0
      ? [{ id: 'move-none', label: t('Mover a otra lista'), disabled: true, separatorBefore: true }]
      : others.map(({ list, at }, position) => ({
          id: `move-${list.id}`,
          label: t('Mover a «{list}»', { list: truncate(list.title) }),
          shortcut: at === index - 1 ? t('Alt+Mayús+←') : at === index + 1 ? t('Alt+Mayús+→') : undefined,
          separatorBefore: position === 0,
        }));

  const items: MenuItem[] = [
    { id: 'edit', label: t('Editar'), icon: 'pencil', shortcut: 'F2' },
    {
      id: 'done',
      label: p.task.done ? t('Marcar pendiente') : t('Marcar hecha'),
      icon: p.task.done ? 'rotate-ccw' : 'check',
      shortcut: t('Espacio'),
    },
    {
      id: 'urgent',
      label: p.task.urgent ? t('Quitar urgente') : t('Marcar urgente'),
      icon: 'flag',
      shortcut: 'U',
    },
    ...moveItems,
    { id: 'remove', label: t('Borrar'), icon: 'trash-2', shortcut: t('Supr'), danger: true, separatorBefore: true },
  ];

  const select = (id: string) => {
    if (id === 'edit') p.onEdit();
    else if (id === 'done') p.onToggleDone();
    else if (id === 'urgent') p.onToggleUrgent();
    else if (id === 'remove') p.onRemove();
    else if (id.startsWith('move-')) p.onMove(id.slice('move-'.length));
  };

  return <Menu items={items} anchor={p.anchor} placement="below" onSelect={select} onClose={p.onClose} />;
}
