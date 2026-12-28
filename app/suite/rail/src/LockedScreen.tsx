// Pantalla «Abierta como app independiente» (diseño §3): se pinta en el área de la app
// (x ≥ 56) cuando la app activa está bloqueada.

import type { CSSProperties } from 'react';
import { Button, Icon } from '@suite/ui';
import { AppIcon } from './AppIcon.tsx';
import type { WindowAction } from '../../src/suite-contract.ts';
import type { RailAppState } from '../../src/suite-preload.ts';
import { t } from './i18n/index.ts';

export type LockedStatus = 'idle' | 'closing' | 'opening' | 'error';

export interface LockedScreenProps {
  app: Pick<RailAppState, 'id' | 'name' | 'icon' | 'titlebarHeight'>;
  status?: LockedStatus;
  /** Mensaje real del fallo, tal y como lo manda el proceso principal (diseño §3.3). */
  error?: string | null;
  onTakeOver: (id: string) => void;
  /** Controles de ventana de la barra (diseño §3.1); sin él no se pintan. */
  onWindowAction?: (action: WindowAction) => void;
  maximized?: boolean;
}

function ErrorBox({ app, message }: { app: Pick<RailAppState, 'name'>; message: string }) {
  return (
    <div className="locked-error" role="alert">
      <p className="locked-error-title">
        <Icon name="triangle-alert" size={16} strokeWidth={2} />
        {t('{app} no ha arrancado', { app: app.name })}
      </p>
      <p className="locked-error-body">
        {t(
          'La ventana independiente se ha cerrado, pero {app} no ha podido arrancar dentro de Sísifo: {error}. Detalles en datos\\Sisifo\\sisifo.log, en la carpeta de Sísifo.',
          { app: app.name, error: message },
        )}
      </p>
    </div>
  );
}

/** Barra de título de las pantallas de la suite en el área de la app (diseño §3.1). */
export function ScreenTitlebar({
  app,
  onWindowAction,
  maximized = false,
}: {
  app: Pick<RailAppState, 'name' | 'titlebarHeight'>;
  onWindowAction?: (action: WindowAction) => void;
  maximized?: boolean;
}) {
  const windowControls: ReadonlyArray<{ action: WindowAction; icon: string; label: string }> = [
    { action: 'minimize', icon: 'minus', label: t('Minimizar') },
    maximized
      ? { action: 'maximize', icon: 'copy', label: t('Restaurar') }
      : { action: 'maximize', icon: 'square', label: t('Maximizar') },
    { action: 'close', icon: 'x', label: t('Cerrar') },
  ];
  return (
    <div className="locked-titlebar" style={{ '--suite-titlebar-h': `${app.titlebarHeight}px` } as CSSProperties}>
      <span className="locked-app-name">{app.name}</span>
      {onWindowAction === undefined ? null : (
        <div className="window-controls">
          {windowControls.map((control) => (
            <button
              key={control.action}
              type="button"
              className={`winctl${control.action === 'close' ? ' winctl-close' : ''}`}
              aria-label={control.label}
              title={control.label}
              tabIndex={-1}
              onClick={() => onWindowAction(control.action)}
            >
              <Icon name={control.icon} size={16} strokeWidth={1.5} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function LockedScreen({
  app,
  status = 'idle',
  error = null,
  onTakeOver,
  onWindowAction,
  maximized = false,
}: LockedScreenProps) {
  const busy = status === 'closing' || status === 'opening';
  const loadingText =
    status === 'closing'
      ? t('Cerrando {app}…', { app: app.name })
      : t('Abriendo {app}…', { app: app.name });
  const buttonText = status === 'error' ? t('Reintentar') : t('Cerrarla y abrir aquí');

  return (
    <main className="locked" aria-labelledby="independent-title">
      <ScreenTitlebar app={app} onWindowAction={onWindowAction} maximized={maximized} />
      <div className="locked-body">
        <div className="locked-card">
          <AppIcon name={app.icon} size={32} className="locked-app-icon" />
          <h1 className="locked-title" id="independent-title">
            {t('{app} está abierta como app independiente', { app: app.name })}
          </h1>
          <p className="locked-text">
            {t('Mientras esa ventana siga abierta, {app} no puede abrirse aquí: las dos usarían los mismos datos a la vez.', {
              app: app.name,
            })}
          </p>
          {status === 'error' && error !== null && error !== '' ? <ErrorBox app={app} message={error} /> : null}
          <Button variant="primary" loading={busy} loadingText={loadingText} onClick={() => onTakeOver(app.id)}>
            {buttonText}
          </Button>
          <p className="locked-help">{t('{app} guardará lo pendiente antes de cerrarse.', { app: app.name })}</p>
        </div>
      </div>
    </main>
  );
}
