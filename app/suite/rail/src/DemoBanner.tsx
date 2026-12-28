// Franja de la demostración: botón en el rail, encima del botón de menú, que abre un menú
// para salir de los datos de ejemplo.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Menu, type MenuItem } from '@suite/ui';
import { t } from './i18n/index.ts';

export interface DemoBannerProps {
  onExit?: () => void;
  onOverlay?: (on: boolean) => void;
}

export function DemoBanner({ onExit, onOverlay }: DemoBannerProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    onOverlay?.(true);
    return () => onOverlay?.(false);
  }, [open, onOverlay]);

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  const anchor = useMemo(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    return { x: (rect?.right ?? 0) + 4, y: rect?.bottom ?? window.innerHeight };
  }, [open]);

  const items: MenuItem[] = [
    { id: 'exit-demo', label: t('Salir de los datos de ejemplo'), icon: 'log-out' },
  ];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`rail-demo-btn${open ? ' is-open' : ''}`}
        aria-label={t('Datos de ejemplo. Salir')}
        title={t('Datos de ejemplo. Salir')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="flask-conical" size={18} strokeWidth={2} />
      </button>
      {open ? (
        <Menu
          items={items}
          anchor={anchor}
          onSelect={(id) => {
            if (id === 'exit-demo') onExit?.();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
