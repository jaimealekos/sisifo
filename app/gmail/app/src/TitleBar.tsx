// Barra de título de 48 px: navegación, título o pestañas de cuentas, contador, menú y
// controles de ventana.
import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Button, Icon, IconButton, Menu, Modal, type MenuItem } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { ContentTheme, WindowAction } from './platform.ts';

/** Datos visibles de una pestaña de cuenta. */
export interface TitleTab {
  id: string;
  name: string;
  unread: number;
  active: boolean;
}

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

function menuItems(
  contentTheme: ContentTheme,
  dark: boolean,
  activeDisplayName: string,
  showCompose: boolean,
  showThemes: boolean,
): MenuItem[] {
  const items: MenuItem[] = [{ id: 'accounts', label: t('Cuentas de correo…'), icon: 'mail' }];
  if (showCompose) items.push({ id: 'compose', label: t('Redactar correo'), icon: 'mail-plus' });
  items.push(
    { id: 'reload', label: t('Volver a cargar'), icon: 'rotate-cw', shortcut: 'F5' },
    { id: 'external', label: t('Abrir en el navegador'), icon: 'external-link' },
  );
  if (showThemes) {
    if (dark) {
      items.push(
        {
          id: 'theme-sisifo',
          label: t('Tema de Sísifo'),
          icon: 'palette',
          checked: contentTheme === 'sisifo',
          separatorBefore: true,
        },
        { id: 'theme-google', label: t('Tema de Google'), icon: 'globe', checked: contentTheme === 'google' },
      );
    } else {
      items.push({
        id: 'theme-light-note',
        label: t('En modo claro, Gmail usa sus colores normales'),
        disabled: true,
        separatorBefore: true,
      });
    }
  }
  items.push({
    id: 'clear-session',
    label: t('Cerrar sesión y borrar datos de {account}…', { account: activeDisplayName }),
    icon: 'log-out',
    danger: true,
    separatorBefore: true,
  });
  return items;
}

export interface TitleBarProps {
  title: string;
  account: string | null;
  unread: number | null;
  tabs: readonly TitleTab[];
  activeDisplayName: string;
  canGoBack: boolean;
  canGoForward: boolean;
  maximized: boolean;
  dark: boolean;
  contentTheme: ContentTheme;
  showCompose: boolean;
  showThemes: boolean;
  onSelectAccount(id: string): void;
  onBack(): void;
  onForward(): void;
  onReload(): void;
  onCompose(): void;
  onOpenExternal(): void;
  onOpenAccounts(): void;
  onContentTheme(theme: ContentTheme): void;
  onClearSession(): void;
  onWindowControl(action: WindowAction): void;
}

export function TitleBar(p: TitleBarProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirming, setConfirming] = useState(false);

  const select = (id: string): void => {
    if (id === 'accounts') p.onOpenAccounts();
    else if (id === 'compose') p.onCompose();
    else if (id === 'reload') p.onReload();
    else if (id === 'external') p.onOpenExternal();
    else if (id === 'theme-sisifo') {
      if (p.contentTheme !== 'sisifo') p.onContentTheme('sisifo');
    } else if (id === 'theme-google') {
      if (p.contentTheme !== 'google') p.onContentTheme('google');
    } else if (id === 'clear-session') setConfirming(true);
  };

  const moveTab = (activeIndex: number, delta: 1 | -1): void => {
    if (p.tabs.length === 0) return;
    const next = p.tabs[(activeIndex + delta + p.tabs.length) % p.tabs.length]!;
    p.onSelectAccount(next.id);
  };

  const onTabListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const activeIndex = p.tabs.findIndex((tab) => tab.active);
    if (activeIndex === -1) return;
    moveTab(activeIndex, event.key === 'ArrowRight' ? 1 : -1);
  };

  const showTabs = p.tabs.length >= 2;

  return (
    <header className="gmail-header">
      <IconButton icon="arrow-left" label={t('Atrás')} disabled={!p.canGoBack} onClick={p.onBack} />
      <IconButton icon="arrow-right" label={t('Adelante')} disabled={!p.canGoForward} onClick={p.onForward} />
      <IconButton icon="rotate-cw" label={t('Volver a cargar')} shortcut="F5" onClick={p.onReload} />
      <span className="gmail-header-gap" />
      {showTabs ? (
        <div className="gmail-tabs" role="tablist" aria-label={t('Cuentas de correo')} onKeyDown={onTabListKeyDown}>
          {p.tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className="gmail-tab"
              aria-selected={tab.active}
              tabIndex={tab.active ? 0 : -1}
              title={tab.name}
              onClick={() => p.onSelectAccount(tab.id)}
            >
              <span className="gmail-tab-name">{tab.name}</span>
              {tab.unread > 0 ? <span className="gmail-tab-unread">{tab.unread}</span> : null}
            </button>
          ))}
        </div>
      ) : (
        <>
          <h1 className="gmail-title" title={p.title}>
            {p.title}
          </h1>
          {p.account !== null ? <span className="gmail-account">{p.account}</span> : null}
          {p.unread !== null && p.unread > 0 ? (
            <span className="gmail-count">{t('{count} sin leer', { count: p.unread })}</span>
          ) : null}
        </>
      )}
      <span className="gmail-header-spacer" onDoubleClick={() => p.onWindowControl('maximize')} />
      <IconButton
        icon="ellipsis"
        label={t('Más opciones')}
        onClick={(event) => setAnchor(event.currentTarget as HTMLElement)}
      />
      {anchor !== null ? (
        <Menu
          items={menuItems(p.contentTheme, p.dark, p.activeDisplayName, p.showCompose, p.showThemes)}
          anchor={anchor}
          placement="below"
          onSelect={select}
          onClose={() => setAnchor(null)}
        />
      ) : null}
      <span className="gmail-header-gap" />
      <WindowControls maximized={p.maximized} onAction={p.onWindowControl} />
      {confirming ? (
        <Modal
          title={t('¿Cerrar la sesión de {account}?', { account: p.activeDisplayName })}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {t('Cancelar')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirming(false);
                  p.onClearSession();
                }}
              >
                {t('Cerrar sesión')}
              </Button>
            </>
          }
        >
          <p className="gmail-modal-text">
            {t(
              'Se borrarán las cookies y los datos guardados de {account} en Sísifo. Tendrás que volver a iniciar sesión.',
              { account: p.activeDisplayName },
            )}
          </p>
        </Modal>
      ) : null}
    </header>
  );
}
