// Sube un panel flotante si su alto real lo saca por abajo de la ventana.
import { useLayoutEffect, type RefObject } from 'react';

const VIEWPORT_MARGIN = 8; // separación mínima con el borde de la ventana

export function useFitInViewport(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) return;
    const rect = node.getBoundingClientRect();
    const overflow = rect.bottom - (window.innerHeight - VIEWPORT_MARGIN);
    if (overflow > 0) node.style.top = `${Math.max(VIEWPORT_MARGIN, rect.top - overflow)}px`;
  });
}
