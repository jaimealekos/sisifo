// Teclado del tablero. Letras y teclas sueltas solo con el
// foco fuera de campos de texto.
import { useEffect, useRef } from 'react';
import type { TodoList } from '@todo/core';
import { listOfTask } from '@todo/core';

export interface ListKeyHandlers {
  /** Se desactiva con el menú o los ajustes abiertos. */
  enabled: boolean;
  lists: TodoList[];
  selectedId: string | null;
  onSelect(id: string | null): void;
  /** Lleva el foco a la lista (columna) indicada. */
  onSelectColumn(listId: string): void;
  onToggleDone(id: string): void;
  onToggleUrgent(id: string): void;
  onEdit(id: string): void;
  onRemove(id: string): void;
  /** Mueve la tarea una posición dentro de su sección. */
  onMoveBy(id: string, delta: number): void;
  /** Mueve la columna un puesto. */
  onMoveColumn(listId: string, delta: number): void;
  /** Mueve la elegida a la lista vecina (`delta`): pendiente al final, hecha al principio (v2.2). */
  onMoveToList(id: string, delta: number): void;
  /** Abre el menú contextual de la fila elegida (Mayús+F10 o tecla Menú). */
  onOpenTaskMenu(): void;
  onUndo(): void;
  onOpenSettings(): void;
  onNewList(): void;
  /** `null` cuando no hay columna determinada: el que llama decide (la primera). */
  onFocusAdd(listId: string | null): void;
}

function isTextField(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.tagName === 'SELECT' ||
    element.isContentEditable
  );
}

function isButton(element: Element | null): boolean {
  return element instanceof HTMLElement && (element.tagName === 'BUTTON' || element.tagName === 'A');
}

/** `data-list-id` de la sección de columna que contiene el elemento, o null. */
function columnIdOf(element: Element | null): string | null {
  if (!(element instanceof HTMLElement)) return null;
  const section = element.closest('[data-list-id]');
  return section instanceof HTMLElement ? (section.dataset.listId ?? null) : null;
}

/** El elemento activo es el `<h2>` de una columna (renombrar en línea, §4.4). */
function isColumnTitle(element: Element | null): boolean {
  return element instanceof HTMLElement && element.tagName === 'H2';
}

/** Estado que comparten los grupos de teclas. */
interface KeyContext {
  event: KeyboardEvent;
  h: ListKeyHandlers;
  active: Element | null;
  selected: string | null;
  selectedList: TodoList | undefined;
  focusedColumn: string | null;
}

/** Ctrl+Mayús+N / Ctrl+N / Ctrl+, / Ctrl+Z. Devuelve `true` si consume la tecla. */
function handleCtrl(ctx: KeyContext): boolean {
  const { event, h, selectedList, focusedColumn } = ctx;
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return false;
  if (event.shiftKey && event.key.toLowerCase() === 'n') {
    event.preventDefault();
    h.onNewList();
  } else if (event.key.toLowerCase() === 'n') {
    event.preventDefault();
    h.onFocusAdd(selectedList?.id ?? focusedColumn);
  } else if (event.key === ',') {
    event.preventDefault();
    h.onOpenSettings();
  } else if (event.key.toLowerCase() === 'z') {
    event.preventDefault();
    h.onUndo();
  }
  return true;
}

/** Alt+←/→ mueve la columna; Alt+Mayús+←/→ la tarea a la lista vecina (§6 v2.2). */
function handleAlt(ctx: KeyContext): boolean {
  const { event, h, selected, selectedList, focusedColumn } = ctx;
  if (!event.altKey) return false;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const dir = event.key === 'ArrowLeft' ? -1 : 1;
    if (event.shiftKey) {
      if (selected !== null) {
        event.preventDefault();
        h.onMoveToList(selected, dir);
      }
      return true;
    }
    const listId = focusedColumn ?? selectedList?.id;
    if (listId !== null && listId !== undefined) {
      event.preventDefault();
      h.onMoveColumn(listId, dir);
    }
  } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && selected !== null) {
    event.preventDefault();
    h.onMoveBy(selected, event.key === 'ArrowUp' ? -1 : 1);
  }
  return true;
}

/** Columna donde actúan las flechas: la de la elegida, la enfocada, o la primera. */
function currentListOf(ctx: KeyContext): TodoList | undefined {
  const { h, selectedList, focusedColumn } = ctx;
  return (
    selectedList ??
    (focusedColumn !== null ? h.lists.find((list) => list.id === focusedColumn) : undefined) ??
    h.lists[0]
  );
}

/** ↑/↓/Inicio/Fin dentro de la columna y ←/→ a la columna vecina con tareas. */
function handleNavigation(ctx: KeyContext): boolean {
  const { event, h, selected } = ctx;
  const currentList = currentListOf(ctx);
  if (currentList === undefined) return false;
  const currentIndex = selected === null ? -1 : currentList.tasks.findIndex((task) => task.id === selected);
  const pick = (index: number) => {
    const task = currentList.tasks[index];
    if (task !== undefined) h.onSelect(task.id);
  };

  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault();
      pick(currentIndex < 0 ? 0 : Math.min(currentIndex + 1, currentList.tasks.length - 1));
      return true;
    case 'ArrowUp':
      event.preventDefault();
      pick(currentIndex < 0 ? currentList.tasks.length - 1 : Math.max(currentIndex - 1, 0));
      return true;
    case 'Home':
      event.preventDefault();
      pick(0);
      return true;
    case 'End':
      event.preventDefault();
      pick(currentList.tasks.length - 1);
      return true;
    case 'ArrowLeft':
    case 'ArrowRight': {
      // Columna vecina con tareas, saltando las vacías; en el extremo, nada (§6).
      const dir = event.key === 'ArrowRight' ? 1 : -1;
      let at = h.lists.indexOf(currentList) + dir;
      while (at >= 0 && at < h.lists.length && h.lists[at]!.tasks.length === 0) at += dir;
      if (at < 0 || at >= h.lists.length) return true;
      event.preventDefault();
      const targetList = h.lists[at]!;
      const wanted = currentIndex < 0 ? 0 : currentIndex;
      const clamped = Math.min(wanted, targetList.tasks.length - 1);
      const task = targetList.tasks[clamped];
      if (task !== undefined) h.onSelect(task.id);
      h.onSelectColumn(targetList.id);
      return true;
    }
    default:
      return false;
  }
}

/** Espacio, F2, Intro, Supr, Esc y U sobre la fila enfocada o la elegida. */
function handleActions(ctx: KeyContext): boolean {
  const { event, h, active, selected } = ctx;
  // Con el foco en un botón de fila, F2/Supr/U actúan sobre esa fila (§6, §7).
  const focusedRow = (): string | null => {
    if (!(active instanceof HTMLElement)) return null;
    const row = active.closest('[data-task-id]');
    return row instanceof HTMLElement ? (row.dataset.taskId ?? null) : null;
  };
  const target = focusedRow() ?? selected;

  switch (event.key) {
    case ' ':
      if (isButton(active) || selected === null) return false;
      event.preventDefault();
      h.onToggleDone(selected);
      return true;
    case 'F2':
      if (target === null) return false;
      event.preventDefault();
      h.onEdit(target);
      return true;
    case 'Enter':
      if (isButton(active) || selected === null) return false;
      event.preventDefault();
      h.onEdit(selected);
      return true;
    case 'Delete':
      if (target === null) return false;
      event.preventDefault();
      h.onRemove(target);
      return true;
    case 'Escape':
      h.onSelect(null);
      return true;
    case 'F10':
      if (!event.shiftKey || selected === null) return false;
      event.preventDefault();
      h.onOpenTaskMenu();
      return true;
    case 'ContextMenu':
      if (selected === null) return false;
      event.preventDefault();
      h.onOpenTaskMenu();
      return true;
    default:
      if (event.key.toLowerCase() === 'u' && target !== null) {
        event.preventDefault();
        h.onToggleUrgent(target);
        return true;
      }
      return false;
  }
}

export function useListKeys(handlers: ListKeyHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const h = latest.current;
      if (!h.enabled) return;
      const active = document.activeElement;
      if (isTextField(active)) return;
      const selected = h.selectedId;
      const ctx: KeyContext = {
        event,
        h,
        active,
        selected,
        selectedList: selected === null ? undefined : listOfTask(h.lists, selected),
        focusedColumn: columnIdOf(active),
      };

      if (handleCtrl(ctx)) return;
      if (handleAlt(ctx)) return;
      // Con el foco en un título de columna, F2/Intro renombran (lo hace la cabecera) y
      // Supr/Espacio/U no actúan sobre la tarea elegida (§6, §4.4).
      if (isColumnTitle(active)) {
        if (event.key === 'Delete') event.preventDefault();
        return;
      }
      if (handleNavigation(ctx)) return;
      handleActions(ctx);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
