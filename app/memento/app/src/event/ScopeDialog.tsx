// Diálogo de alcance en eventos que se repiten.
import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { EditMode } from '@memento/core';
import { Button, focusableWithin } from '../components/index.ts';
import { trapTab } from '@suite/ui';
import { msg, t } from '../i18n/index.ts';

const OPTIONS: Array<{ mode: EditMode; title: string; description: string }> = [
  { mode: 'single', title: msg('Solo este'), description: msg('Solo este evento.') },
  { mode: 'following', title: msg('Este y los siguientes'), description: msg('Desde este evento en adelante.') },
  { mode: 'all', title: msg('Todos'), description: msg('Toda la serie, también los pasados.') },
];

export function ScopeDialog(p: {
  action: 'edit' | 'move' | 'delete';
  onPick(mode: EditMode): void;
  onCancel(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    groupRef.current?.focus();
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
    if (event.key === '1') {
      event.preventDefault();
      groupRef.current?.querySelector<HTMLInputElement>('input[value="single"]')?.click();
    } else if (event.key === '2') {
      event.preventDefault();
      groupRef.current?.querySelector<HTMLInputElement>('input[value="following"]')?.click();
    } else if (event.key === '3') {
      event.preventDefault();
      groupRef.current?.querySelector<HTMLInputElement>('input[value="all"]')?.click();
    } else if (event.key === 'Tab') {
      trapTab(event, ref.current);
    }
  };

  const question = p.action === 'delete'
    ? t('¿Qué eventos quieres eliminar?')
    : t('¿A qué eventos quieres aplicar el cambio?');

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
          {t('Este evento se repite')}
        </h2>
        <p className="event-alert-text" id={descriptionId}>
          {question}
        </p>
        <div className="event-scope-options" role="radiogroup" aria-label={t('Alcance')} ref={groupRef} tabIndex={-1}>
          {OPTIONS.map((option, index) => (
            <label key={option.mode} className="event-scope-option">
              <input
                type="radio"
                name="scope"
                value={option.mode}
                defaultChecked={index === 0}
                aria-label={t(option.title)}
              />
              <span className="event-scope-text">
                <span className="event-scope-title">{t(option.title)}</span>
                <span className="event-scope-description">{t(option.description)}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="event-alert-footer">
          <Button variant="secondary" onClick={() => p.onCancel()}>
            {t('Cancelar')}
          </Button>
          <Button
            variant={p.action === 'delete' ? 'danger' : 'primary'}
            onClick={() => {
              const input = groupRef.current?.querySelector<HTMLInputElement>('input[name="scope"]:checked');
              p.onPick((input?.value as EditMode | undefined) ?? 'single');
            }}
          >
            {p.action === 'delete' ? t('Eliminar') : t('Aplicar')}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
