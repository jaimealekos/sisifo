// Menú de Sísifo (diseño §5.2) sobre el `Menu` de @suite/ui: «Buscar en todo», «Opciones» y «Salir».
// Mientras está abierto, la vista de la suite va encima de todo (`overlay(true)`).

import { useEffect } from 'react';
import { Menu, type MenuItem } from '@suite/ui';
import { t } from './i18n/index.ts';

export interface SuiteMenuProps {
  /** Punto donde se abre el menú (borde inferior del botón, hacia arriba). */
  anchor: { x: number; y: number };
  onSearch?: () => void;
  onOptions: () => void;
  onQuit: () => void;
  onOverlay: (on: boolean) => void;
  onClose: () => void;
}

export function SuiteMenu({ anchor, onSearch, onOptions, onQuit, onOverlay, onClose }: SuiteMenuProps) {
  useEffect(() => {
    onOverlay(true);
    return () => onOverlay(false);
  }, [onOverlay]);

  const onSelect = (id: string): void => {
    if (id === 'search') onSearch?.();
    else if (id === 'options') onOptions();
    else if (id === 'quit') onQuit();
  };

  const items: MenuItem[] = [
    { id: 'search', label: t('Buscar en todo'), icon: 'search', shortcut: 'Alt+0' },
    { id: 'options', label: t('Opciones'), icon: 'settings' },
    { id: 'quit', label: t('Salir'), icon: 'power', separatorBefore: true },
  ];

  return <Menu items={items} anchor={anchor} onSelect={onSelect} onClose={onClose} />;
}
