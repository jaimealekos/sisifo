// Mantiene el foco dentro de una sección cuando desaparece el control que lo tenía: si cae en
// `body`, el diálogo que la contiene deja de recibir Escape y Tab.

import { useEffect, useRef } from 'react';
import type { FocusEvent, RefObject } from 'react';

export interface KeepFocus {
  ref: RefObject<HTMLElement | null>;
  onFocus: () => void;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
}

export function useKeepFocus(): KeepFocus {
  const ref = useRef<HTMLElement | null>(null);
  const inside = useRef(false);

  // Sin dependencias: se comprueba tras cada cambio de la sección.
  useEffect(() => {
    if (!inside.current || document.activeElement !== document.body) return;
    ref.current?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)')?.focus();
  });

  return {
    ref,
    onFocus: () => {
      inside.current = true;
    },
    onBlur: (event) => {
      // Un control que se desactiva también pierde el foco: ese caso sí hay que recuperarlo.
      if (!event.target.matches(':disabled')) inside.current = false;
    },
  };
}
