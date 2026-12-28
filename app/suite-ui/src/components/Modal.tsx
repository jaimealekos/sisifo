// Ventana modal en portal, con foco atrapado.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton.tsx';
import { focusableWithin } from './focus.ts';
import { t } from '../i18n/ui.ts';

export function Modal(p: {
  title: string;
  width?: number;
  height?: number;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // El foco previo se toma al renderizar: al llegar al efecto, un campo con autoFocus ya lo ha movido.
  const [previous] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));

  useEffect(() => {
    const dialog = ref.current;
    if (dialog !== null && !dialog.contains(document.activeElement)) {
      const target = p.initialFocus?.current ?? focusableWithin(dialog)[0] ?? dialog;
      target.focus();
    }
    return () => {
      if (previous !== null) previous.focus();
    };
  }, [p.initialFocus, previous]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      p.onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = ref.current;
    if (dialog === null) return;
    const focusables = focusableWithin(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const activeElement = document.activeElement;
    if (event.shiftKey && (activeElement === first || !dialog.contains(activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) p.onClose();
      }}
    >
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ width: p.width, height: p.height }}
        onKeyDown={onKeyDown}
      >
        <header className="modal-header">
          <h2 className="modal-title" id={titleId}>
            {p.title}
          </h2>
          <IconButton icon="x" label={t('Cerrar')} shortcut="Esc" onClick={() => p.onClose()} />
        </header>
        <div className="modal-body">{p.children}</div>
        {p.footer !== undefined ? <footer className="modal-footer">{p.footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
