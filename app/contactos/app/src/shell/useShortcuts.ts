// Atajos globales de la pantalla principal. Ninguno de una sola tecla actúa mientras se escribe.
import { useEffect, useRef } from 'react';

export interface ShortcutHandlers {
  enabled: boolean;
  onCreate(): void;
  onSearch(): void;
  onEdit(): void;
  onDelete(): void;
  onSync(): void;
  onMove(delta: number): void;
  onEdge(edge: 'first' | 'last'): void;
  onLetter(letter: string): void;
}

function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const h = latest.current;
      if (!h.enabled) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (mod && key === 'n') {
        event.preventDefault();
        h.onCreate();
        return;
      }
      if (mod && key === 'f') {
        event.preventDefault();
        h.onSearch();
        return;
      }
      if (mod && key === 'r') {
        event.preventDefault();
        h.onSync();
        return;
      }
      if (inTextField(event.target)) return;

      if (event.key === 'F2') {
        event.preventDefault();
        h.onEdit();
      } else if (event.key === 'Delete') {
        event.preventDefault();
        h.onDelete();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        h.onMove(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        h.onMove(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        h.onEdge('first');
      } else if (event.key === 'End') {
        event.preventDefault();
        h.onEdge('last');
      } else if (!mod && !event.altKey && event.key.length === 1 && /\p{L}/u.test(event.key)) {
        event.preventDefault();
        h.onLetter(event.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
