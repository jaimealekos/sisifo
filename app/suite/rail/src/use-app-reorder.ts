// Reordenar los botones de la barra arrastrando: el botón cambia de hueco mientras se arrastra
// y el orden se comunica al soltar. Esc o la cancelación del puntero lo dejan como estaba.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

/** Píxeles que hay que mover el puntero para que un clic pase a ser un arrastre. */
export const REORDER_THRESHOLD = 5;

/** Lista con `id` movido a la posición `index` (recortada a los extremos). */
export function moveId(ids: readonly string[], id: string, index: number): string[] {
  const rest = ids.filter((candidate) => candidate !== id);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

interface Drag {
  id: string;
  startY: number;
  active: boolean;
}

export interface AppReorder {
  /** Ids en el orden que hay que pintar. */
  order: string[];
  draggingId: string | null;
  onPointerDown(event: ReactPointerEvent<HTMLLIElement>, id: string): void;
  onPointerMove(event: ReactPointerEvent<HTMLLIElement>): void;
  onPointerUp(): void;
  onPointerCancel(): void;
  /** Anula el clic que el navegador emite al soltar un arrastre. */
  onClickCapture(event: ReactMouseEvent): void;
}

export function useAppReorder(
  ids: string[],
  listRef: RefObject<HTMLUListElement | null>,
  onReorder: (ids: string[]) => void,
): AppReorder {
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);

  // Si cambian las apps durante el arrastre, el borrador deja de valer.
  const key = ids.join('|');
  const valid = draft !== null && draft.length === ids.length && ids.every((id) => draft.includes(id));
  const order = valid ? draft : ids;

  // El borrador se mantiene tras soltar hasta que llega el orden confirmado.
  useEffect(() => {
    drag.current = null;
    setDraggingId(null);
    setDraft(null);
  }, [key]);

  const end = useCallback(() => {
    if (drag.current?.active === true) {
      suppressClick.current = true;
      // El clic, si llega, lo hace en esta misma vuelta; después no se anula ninguno.
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
    }
    drag.current = null;
    setDraggingId(null);
  }, []);

  const cancel = useCallback(() => {
    end();
    setDraft(null);
  }, [end]);

  useEffect(() => {
    if (draggingId === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [draggingId, cancel]);

  return {
    order,
    draggingId,
    onPointerDown(event, id) {
      if (event.button !== 0 || ids.length < 2) return;
      drag.current = { id, startY: event.clientY, active: false };
    },
    onPointerMove(event) {
      const current = drag.current;
      if (current === null) return;
      if (!current.active) {
        if (Math.abs(event.clientY - current.startY) < REORDER_THRESHOLD) return;
        current.active = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDraggingId(current.id);
      }
      let index = 0;
      for (const item of listRef.current?.querySelectorAll<HTMLElement>('[data-app-item]') ?? []) {
        if (item.dataset.appItem === current.id) continue;
        const rect = item.getBoundingClientRect();
        if (event.clientY > rect.top + rect.height / 2) index += 1;
      }
      setDraft(moveId(order, current.id, index));
    },
    onPointerUp() {
      const moved = drag.current?.active === true && order.join('|') !== key;
      end();
      if (moved) onReorder(order);
      else setDraft(null);
    },
    onPointerCancel: cancel,
    onClickCapture(event) {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
