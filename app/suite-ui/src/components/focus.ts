// Utilidades puras de foco y tabulación itinerante.
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/** Índice siguiente de una lista según la tecla; no circular: en los extremos se queda. */
export function nextIndex(
  current: number,
  count: number,
  key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End',
): number {
  if (count <= 0) return 0;
  const last = count - 1;
  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return last;
    case 'ArrowUp':
      return current <= 0 ? 0 : Math.min(current - 1, last);
    case 'ArrowDown':
      return current < 0 ? 0 : Math.min(current + 1, last);
  }
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Elementos enfocables dentro de `root`, en orden de documento. */
export function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute('hidden') &&
      element.getAttribute('aria-hidden') !== 'true',
  );
}

/** Mantiene el foco dentro de un diálogo (Tab y Mayús+Tab cíclicos). */
export function trapTab(event: ReactKeyboardEvent, root: HTMLElement | null): void {
  if (root === null) return;
  const focusables = focusableWithin(root);
  if (focusables.length === 0) {
    event.preventDefault();
    root.focus();
    return;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
