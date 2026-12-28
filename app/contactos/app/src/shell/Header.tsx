// Barra de título de 48 px: nombre, acciones y controles de ventana.
import { IconButton } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { WindowAction } from '../platform.ts';
import { WindowControls } from './WindowControls.tsx';

export interface HeaderProps {
  maximized: boolean;
  canCreate: boolean;
  syncing: boolean;
  sidebarOpen: boolean;
  onMenu(): void;
  onNew(): void;
  onSync(): void;
  onSettings(): void;
  onWindowControl(action: WindowAction): void;
}

export function Header(p: HeaderProps) {
  return (
    <header className="contacts-header">
      <IconButton icon="menu" label={t('Menú')} onClick={p.onMenu} />
      <h1 className="contacts-title">{t('Contactos')}</h1>
      <span className="contacts-header-spacer" onDoubleClick={() => p.onWindowControl('maximize')} />
      <IconButton
        icon="user-plus"
        label={t('Nuevo contacto (Ctrl+N)')}
        disabled={!p.canCreate}
        onClick={p.onNew}
      />
      <IconButton
        icon="refresh-cw"
        label={t('Sincronizar (Ctrl+R)')}
        active={p.syncing}
        onClick={p.onSync}
      />
      <IconButton icon="settings" label={t('Ajustes')} onClick={p.onSettings} />
      <span className="contacts-header-gap" />
      <WindowControls maximized={p.maximized} onAction={p.onWindowControl} />
    </header>
  );
}
