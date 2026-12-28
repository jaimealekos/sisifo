// Confirmación de borrado de un evento no repetido.
import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button, focusableWithin } from '../components/index.ts';
import { trapTab } from '@suite/ui';
import { t } from '../i18n/index.ts';

export function DeleteDialog(p: { title: string; onConfirm(): void; onCancel(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    if (dialog !== null) focusableWithin(dialog)[0]?.focus();
    return () => {
      previous?.focus();
    };
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      p.onCancel();
      return;
    }
    if (event.key === 'Tab') trapTab(event, ref.current);
  };

  return createPortal(
    <div className="event-alert-overlay">
      <div
        ref={ref}
        className="event-alert"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 className="event-alert-title" id={titleId}>
          {t('¿Eliminar el evento?')}
        </h2>
        <p className="event-alert-text" id={descriptionId}>
          {t('Se eliminará «{title}».', { title: p.title })}
        </p>
        <div className="event-alert-footer">
          <Button variant="secondary" onClick={() => p.onCancel()}>
            {t('Cancelar')}
          </Button>
          <Button variant="danger" onClick={() => p.onConfirm()}>
            {t('Eliminar')}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
