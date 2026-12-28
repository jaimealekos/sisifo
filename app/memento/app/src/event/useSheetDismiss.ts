// Esc y clic fuera de la ficha de evento.
import { useEffect, useRef, type RefObject } from 'react';

const OVERLAYS = '[role="dialog"], [role="alertdialog"], .event-alert-overlay, .palette-overlay';

/**
 * Esc se escucha en `document` en captura: así vale aunque el foco haya quedado en `body`
 * (al quitar un aviso) y no llega a `closeTop`/`useShortcuts` de App. El selector de fecha,
 * los menús flotantes y los diálogos por encima cierran lo suyo y no se tocan.
 */
export function useSheetDismiss(ref: RefObject<HTMLElement | null>, onEscape: () => void, onOutside: () => void): void {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const outsideRef = useRef(onOutside);
  outsideRef.current = onOutside;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.target instanceof Element) {
        if (event.target.closest('[data-floating-child]') !== null) return;
        const dialog = event.target.closest('[role="dialog"], [role="alertdialog"]');
        if (dialog !== null && dialog !== ref.current) return;
        if (event.target.closest('.event-alert-overlay, .palette-overlay') !== null) return;
      }
      event.preventDefault();
      event.stopPropagation();
      escapeRef.current();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [ref]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const node = ref.current;
      if (node === null || !(event.target instanceof Node) || node.contains(event.target)) return;
      if (event.target instanceof Element) {
        if (event.target.closest('[data-floating-child]') !== null) return;
        if (event.target.closest(OVERLAYS) !== null) return;
      }
      outsideRef.current();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [ref]);
}
