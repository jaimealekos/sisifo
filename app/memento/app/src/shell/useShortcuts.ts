// Atajos de teclado globales.
import { useEffect, useRef } from 'react';
import type { ViewKind } from '../layout/index.ts';

export interface ShortcutHandlers {
  onView(view: ViewKind): void;
  onStep(delta: number): void;
  onToday(): void;
  onNew(): void;
  onSearch(): void;
  onUndo(): void;
  onSettings(): void;
  onSync(): void;
  onToggleSidebar(): void;
  onEscape(): void;
}

const VIEW_KEYS: Record<string, ViewKind> = { '1': 'month', '2': 'week', '3': 'day', '4': 'agenda' };

function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/** Instala los atajos una sola vez; los manejadores se leen del último render. */
export function useShortcuts(handlers: ShortcutHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const h = latest.current;
      const mod = event.ctrlKey || event.metaKey;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;

      // Ctrl+K y Esc valen también dentro de campos de texto; el resto no.
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        h.onSearch();
        return;
      }
      // Ctrl+Intro abre un evento nuevo, también con el foco en un campo de texto,
      // salvo dentro de un diálogo (la ficha, el editor o el selector lo consumen) (§14).
      if (mod && event.key === 'Enter') {
        if (event.defaultPrevented) return;
        if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="alertdialog"]') !== null) return;
        event.preventDefault();
        h.onNew();
        return;
      }
      if (event.key === 'Escape') {
        h.onEscape();
        return;
      }
      if (inTextField(event.target)) return;

      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        h.onUndo();
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        h.onToggleSidebar();
      } else if (mod && event.key === ',') {
        event.preventDefault();
        h.onSettings();
      } else if (event.key === 'F5') {
        event.preventDefault();
        h.onSync();
      } else if (!plain) {
        // Los atajos de una sola tecla no actúan con Ctrl, Meta ni Alt.
        return;
      } else if (event.key in VIEW_KEYS) {
        event.preventDefault();
        h.onView(VIEW_KEYS[event.key]!);
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        h.onStep(-1);
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        h.onStep(1);
      } else if (event.key.toLowerCase() === 't') {
        event.preventDefault();
        h.onToday();
      } else if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        h.onNew();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
