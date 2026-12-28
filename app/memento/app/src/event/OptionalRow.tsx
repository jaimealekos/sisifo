// Fila opcional de la ficha de evento (lugar o descripción): marcador que se
// sustituye por el campo con el foco dentro.
import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '../components/index.ts';
import { t } from '../i18n/index.ts';

export function OptionalRow(p: {
  icon: IconName;
  label: string;
  placeholder: string;
  value: string;
  multiline?: boolean;
  onEnter?(): void;
  onChange(value: string): void;
}) {
  const [open, setOpen] = useState(p.value !== '');
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const wantFocus = useRef(false);

  useEffect(() => {
    if (wantFocus.current && open) {
      wantFocus.current = false;
      fieldRef.current?.focus();
    }
  }, [open]);

  const rowOpen = open || p.value.trim() !== '';
  if (!rowOpen) {
    return (
      <button
        type="button"
        className="event-sheet-add"
        onClick={() => {
          wantFocus.current = true;
          setOpen(true);
        }}
      >
        <Icon name={p.icon} size={16} className="event-sheet-row-icon" aria-hidden="true" />
        {t('Añadir {field}', { field: p.placeholder.toLowerCase() })}
      </button>
    );
  }

  return (
    <div className="event-sheet-row">
      <Icon name={p.icon} size={16} className="event-sheet-row-icon" aria-hidden="true" />
      {p.multiline === true ? (
        <textarea
          ref={fieldRef}
          className="event-sheet-description event-sheet-value"
          aria-label={p.label}
          placeholder={p.placeholder}
          value={p.value}
          onChange={(event) => p.onChange(event.target.value)}
          onBlur={() => {
            if (p.value.trim() === '') setOpen(false);
          }}
        />
      ) : (
        <input
          ref={fieldRef}
          className="event-sheet-field event-sheet-value"
          type="text"
          aria-label={p.label}
          placeholder={p.placeholder}
          value={p.value}
          onChange={(event) => p.onChange(event.target.value)}
          onBlur={() => {
            if (p.value.trim() === '') setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              p.onEnter?.();
            }
          }}
        />
      )}
    </div>
  );
}
