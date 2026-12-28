// Pantallas de estado sobre la invitada: sin conexión, fallo y caída.
import { Button, Icon } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { Phase } from './view-state.ts';

export function StatusPanel(p: {
  phase: Phase;
  error: string | null;
  providerName: string;
  onRetry(): void;
}) {
  if (p.phase === 'loading' || p.phase === 'ready') return null;

  if (p.phase === 'offline') {
    return (
      <section className="gmail-status" role="status">
        <Icon name="wifi-off" size={32} className="gmail-status-icon" />
        <h2 className="gmail-status-title">{t('Sin conexión')}</h2>
        <p className="gmail-status-text">
          {t('{provider} volverá a cargarse solo cuando vuelva la red.', { provider: p.providerName })}
        </p>
        <Button variant="primary" onClick={p.onRetry}>
          {t('Reintentar')}
        </Button>
      </section>
    );
  }

  if (p.phase === 'failed') {
    return (
      <section className="gmail-status" role="alert">
        <Icon name="triangle-alert" size={32} className="gmail-status-icon" />
        <h2 className="gmail-status-title">
          {t('No se pudo abrir {provider}', { provider: p.providerName })}
        </h2>
        <p className="gmail-status-text">{p.error}</p>
        <Button variant="primary" onClick={p.onRetry}>
          {t('Reintentar')}
        </Button>
      </section>
    );
  }

  return (
    <section className="gmail-status" role="alert">
      <Icon name="triangle-alert" size={32} className="gmail-status-icon" />
      <h2 className="gmail-status-title">
        {t('{provider} se ha cerrado inesperadamente', { provider: p.providerName })}
      </h2>
      <Button variant="primary" onClick={p.onRetry}>
        {t('Volver a cargar')}
      </Button>
    </section>
  );
}
