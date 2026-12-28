// Acciones sobre listas del tablero: crear, renombrar,
// mover y borrar columnas, con sus avisos.
import { useCallback } from 'react';
import { t } from '../i18n/index.ts';
import type { ListsController } from './useLists.ts';
import { focusColumnTitle, revealColumnSoon } from '../shell/focus.ts';
import { truncate } from '../shell/text.ts';

export interface ListActions {
  startRename(listId: string): void;
  commitRename(listId: string, title: string): void;
  /** Cierra el renombrado sin cambios (Esc). */
  finishTitleEdit(): void;
  removeList(listId: string): void;
  newList(): void;
  moveColumnBy(listId: string, delta: number): void;
  moveColumnTo(listId: string, toIndex: number): void;
}

export function useListActions(p: {
  controller: ListsController;
  setSelectedId(id: string | null): void;
  setTaskEditingId(id: string | null): void;
  setTitleEditingId(id: string | null): void;
  setToast(message: string | null): void;
  setPolite(message: string): void;
  setAssertive(message: string): void;
  reload(markdown: string): void;
  takePendingReload(): string | null;
}): ListActions {
  const startRename = useCallback(
    (listId: string) => {
      p.setTaskEditingId(null);
      p.setTitleEditingId(listId);
    },
    [p],
  );

  const finishTitleEdit = useCallback(() => {
    p.setTitleEditingId(null);
    const pending = p.takePendingReload();
    if (pending !== null) p.reload(pending);
  }, [p]);

  const commitRename = useCallback(
    (listId: string, title: string) => {
      p.setTitleEditingId(null);
      const cleaned = title.trim();
      if (cleaned !== '') {
        const before = p.controller.lists.find((candidate) => candidate.id === listId);
        p.controller.renameList(listId, title);
        if (before !== undefined && before.title !== cleaned) {
          p.setPolite(t('Lista «{from}» renombrada como «{to}».', { from: before.title, to: cleaned }));
        }
      }
      const pending = p.takePendingReload();
      if (pending !== null) p.reload(pending);
    },
    [p],
  );

  const removeList = useCallback(
    (listId: string) => {
      const index = p.controller.lists.findIndex((candidate) => candidate.id === listId);
      const list = p.controller.lists[index];
      if (list === undefined || p.controller.lists.length <= 1) return;
      const neighbour = p.controller.lists[index + 1] ?? p.controller.lists[index - 1];
      p.controller.removeList(listId);
      p.setTaskEditingId(null);
      p.setTitleEditingId(null);
      p.setToast(t('Borrada la lista «{list}»', { list: truncate(list.title) }));
      if (neighbour !== undefined) setTimeout(() => focusColumnTitle(neighbour.id), 0);
    },
    [p],
  );

  const newList = useCallback(() => {
    const id = p.controller.addList('Nueva lista');
    if (id === '') return;
    p.setSelectedId(null);
    p.setTaskEditingId(null);
    p.setTitleEditingId(id);
    p.setToast(null);
    p.setPolite(t('Lista creada.'));
    revealColumnSoon(id);
  }, [p]);

  const moveColumnBy = useCallback(
    (listId: string, delta: number) => {
      const index = p.controller.lists.findIndex((candidate) => candidate.id === listId);
      const list = p.controller.lists[index];
      if (list === undefined) return;
      const to = index + delta;
      if (to < 0 || to >= p.controller.lists.length) return;
      p.controller.moveList(listId, to);
      p.setToast(null);
      p.setAssertive(
        t('{list}, columna {position} de {count}.', {
          list: list.title,
          position: to + 1,
          count: p.controller.lists.length,
        }),
      );
      revealColumnSoon(listId);
    },
    [p],
  );

  const moveColumnTo = useCallback(
    (listId: string, toIndex: number) => {
      const index = p.controller.lists.findIndex((candidate) => candidate.id === listId);
      const list = p.controller.lists[index];
      if (list === undefined) return;
      const to = Math.max(0, Math.min(toIndex, p.controller.lists.length - 1));
      if (to === index) return;
      p.controller.moveList(listId, to);
      p.setToast(null);
      p.setAssertive(
        t('{list}, columna {position} de {count}.', {
          list: list.title,
          position: to + 1,
          count: p.controller.lists.length,
        }),
      );
      revealColumnSoon(listId);
    },
    [p],
  );

  return { startRename, commitRename, finishTitleEdit, removeList, newList, moveColumnBy, moveColumnTo };
}
