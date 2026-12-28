// Cabecera de 48 px: título, contador, menú «Más opciones» y controles de ventana
//.
import { useState } from 'react';
import { Icon, IconButton, Menu, type MenuItem } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { WindowAction } from '../platform.ts';

/** Controles de ventana sin marco (minus · maximizar/restaurar · cerrar). */
export function WindowControls(p: { maximized: boolean; onAction(action: WindowAction): void }) {
  return (
    <div className="window-controls">
      <button type="button" className="winctl" aria-label={t('Minimizar')} title={t('Minimizar')} onClick={() => p.onAction('minimize')}>
        <Icon name="minus" size={16} strokeWidth={1.5} />
      </button>
      <button type="button" className="winctl" aria-label={t('Maximizar')} title={t('Maximizar')} onClick={() => p.onAction('maximize')}>
        <Icon name={p.maximized ? 'copy' : 'square'} size={16} strokeWidth={1.5} />
      </button>
      <button type="button" className="winctl winctl-close" aria-label={t('Cerrar')} title={t('Cerrar')} onClick={() => p.onAction('close')}>
        <Icon name="x" size={16} strokeWidth={1.5} />
      </button>
    </div>
  );
}

function menuItems(): MenuItem[] {
  return [
    { id: 'new-list', label: t('Nueva lista'), icon: 'list-plus', shortcut: t('Ctrl+Mayús+N') },
    { id: 'folder', label: t('Cambiar carpeta…'), icon: 'folder-open', separatorBefore: true },
    { id: 'settings', label: t('Ajustes…'), icon: 'settings', shortcut: 'Ctrl+,' },
  ];
}

export interface HeaderProps {
  /** Ruta completa del fichero, para el `title` del título. */
  title: string;
  pending: number;
  maximized: boolean;
  menuOpen: boolean;
  onMenuOpenChange(open: boolean): void;
  onMenuSelect(id: 'new-list' | 'folder' | 'settings'): void;
  onWindowControl(action: WindowAction): void;
}

export function Header(p: HeaderProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  return (
    <header className="todo-header">
      <h1 className="todo-title" id="todo-title" title={p.title}>
        {t('Tareas')}
      </h1>
      {p.pending > 0 ? (
        <span className="todo-count">
          {p.pending === 1 ? t('1 pendiente') : t('{count} pendientes', { count: p.pending })}
        </span>
      ) : null}
      <span className="todo-header-spacer" onDoubleClick={() => p.onWindowControl('maximize')} />
      <IconButton
        icon="ellipsis"
        label={t('Más opciones')}
        onClick={(event) => {
          setAnchor(event.currentTarget as HTMLElement);
          p.onMenuOpenChange(true);
        }}
      />
      {p.menuOpen && anchor !== null ? (
        <Menu
          items={menuItems()}
          anchor={anchor}
          placement="below"
          onSelect={(id) => {
            p.onMenuOpenChange(false);
            p.onMenuSelect(id as 'new-list' | 'folder' | 'settings');
          }}
          onClose={() => p.onMenuOpenChange(false)}
        />
      ) : null}
      <span className="todo-header-gap" />
      <WindowControls maximized={p.maximized} onAction={p.onWindowControl} />
    </header>
  );
}
