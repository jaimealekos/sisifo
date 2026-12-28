// Recarga de la pantalla principal: conserva la selección por
// (título de lista, texto) y el desplazamiento del tablero y de cada columna, y espera a que
// termine una edición en curso.
import { useCallback, useEffect, useRef } from 'react';
import { listOfTask } from '@todo/core';
import { t } from '../i18n/index.ts';
import type { ListsController } from '../tasks/useLists.ts';

/** Edición guardada durante una recarga pendiente para reaplicarla por su texto original. */
export interface PendingEdit {
  listTitle: string;
  original: string;
  text: string;
}

export interface ReloadSelection {
  reload(markdown: string): void;
  /** Recarga sin conservar nada (cambio de carpeta). */
  reloadImmediate(markdown: string): void;
  handleFileChanged(markdown: string): void;
  /** Devuelve y vacía la recarga pendiente, o `null`. */
  takePendingReload(): string | null;
  setPendingEdit(edit: PendingEdit | null): void;
  /** `true` mientras dura el render en que se acaba de recolocar la selección. */
  justReselected: { current: boolean };
}

interface Selection {
  listTitle: string;
  text: string;
}

export function useReloadSelection(p: {
  controller: ListsController;
  selectedIdRef: { current: string | null };
  taskEditingRef: { current: string | null };
  titleEditingRef: { current: string | null };
  /** `true` mientras hay un arrastre de fila o un menú de fila abierto (§4.15 v2.2). */
  extraBusyRef: { current: boolean };
  setSelectedId(id: string | null): void;
  setToast(message: string | null): void;
  setPolite(message: string): void;
}): ReloadSelection {
  const controllerRef = useRef(p.controller);
  controllerRef.current = p.controller;
  const pendingReload = useRef<string | null>(null);
  const pendingEdit = useRef<PendingEdit | null>(null);
  const pendingSelection = useRef<Selection | null>(null);
  const reselect = useRef(false);
  const savedScroll = useRef<{ left: number; tops: number[] } | null>(null);

  const selectionOf = useCallback((): Selection | null => {
    const id = p.selectedIdRef.current;
    if (id === null) return null;
    const list = listOfTask(controllerRef.current.lists, id);
    const task = list?.tasks.find((candidate) => candidate.id === id);
    return list !== undefined && task !== undefined ? { listTitle: list.title, text: task.text } : null;
  }, [p.selectedIdRef]);

  const captureScroll = useCallback(() => {
    const board = document.querySelector<HTMLElement>('.todo-board');
    const bodies = [...document.querySelectorAll<HTMLElement>('.todo-column-body')];
    savedScroll.current = { left: board?.scrollLeft ?? 0, tops: bodies.map((body) => body.scrollTop) };
  }, []);

  const restoreScroll = useCallback(() => {
    const saved = savedScroll.current;
    if (saved === null) return;
    savedScroll.current = null;
    const board = document.querySelector<HTMLElement>('.todo-board');
    if (board !== null) board.scrollLeft = saved.left;
    const bodies = [...document.querySelectorAll<HTMLElement>('.todo-column-body')];
    bodies.forEach((body, index) => {
      body.scrollTop = saved.tops[index] ?? 0;
    });
  }, []);

  const reload = useCallback(
    (markdown: string) => {
      pendingSelection.current = selectionOf();
      reselect.current = true;
      captureScroll();
      p.setToast(null);
      controllerRef.current.reload(markdown);
    },
    [captureScroll, p, selectionOf],
  );

  const reloadImmediate = useCallback((markdown: string) => {
    pendingReload.current = null;
    pendingEdit.current = null;
    reselect.current = false;
    controllerRef.current.reload(markdown);
  }, []);

  const handleFileChanged = useCallback(
    (markdown: string) => {
      if (p.taskEditingRef.current !== null || p.titleEditingRef.current !== null || p.extraBusyRef.current) {
        pendingReload.current = markdown;
        return;
      }
      reload(markdown);
    },
    [p.taskEditingRef, p.titleEditingRef, p.extraBusyRef, reload],
  );

  const takePendingReload = useCallback((): string | null => {
    const markdown = pendingReload.current;
    pendingReload.current = null;
    return markdown;
  }, []);

  const setPendingEdit = useCallback((edit: PendingEdit | null) => {
    pendingEdit.current = edit;
  }, []);

  // `true` durante el render en que se acaba de recolocar la selección: evita que el
  // limpiado de selección del que llama la pise.
  const justReselected = useRef(false);

  // Tras una recarga, vuelve a seleccionar la tarea con el mismo título de lista y texto.
  useEffect(() => {
    if (!reselect.current) return;
    reselect.current = false;
    justReselected.current = true;
    setTimeout(() => {
      justReselected.current = false;
    }, 0);
    const saved = pendingSelection.current;
    pendingSelection.current = null;
    if (saved === null) {
      p.setSelectedId(null);
    } else {
      const list = p.controller.lists.find((candidate) => candidate.title === saved.listTitle);
      const task = list?.tasks.find((candidate) => candidate.text === saved.text);
      p.setSelectedId(task?.id ?? null);
    }
    restoreScroll();
  }, [p.controller.lists, restoreScroll, p]);

  // Una edición que llegó con la recarga pendiente se reaplica por el texto original.
  useEffect(() => {
    const pending = pendingEdit.current;
    if (pending === null) return;
    pendingEdit.current = null;
    const list = p.controller.lists.find((candidate) => candidate.title === pending.listTitle);
    const match = list?.tasks.find((candidate) => candidate.text === pending.original);
    if (match === undefined) {
      p.setPolite(t('{task}, la tarea ya no existe; edición descartada.', { task: pending.original }));
      return;
    }
    p.controller.edit(match.id, pending.text);
  }, [p]);

  return { reload, reloadImmediate, handleFileChanged, takePendingReload, setPendingEdit, justReselected };
}
