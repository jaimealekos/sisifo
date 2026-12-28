// Controles de ventana sin marco (minus · maximizar/restaurar · cerrar).
import { Icon } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { WindowAction } from '../platform.ts';

export function WindowControls(p: { maximized: boolean; onAction(action: WindowAction): void }) {
  return (
    <div className="window-controls">
      <button
        type="button"
        className="winctl"
        aria-label={t('Minimizar')}
        title={t('Minimizar')}
        onClick={() => p.onAction('minimize')}
      >
        <Icon name="minus" size={16} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        className="winctl"
        aria-label={p.maximized ? t('Restaurar') : t('Maximizar')}
        title={p.maximized ? t('Restaurar') : t('Maximizar')}
        onClick={() => p.onAction('maximize')}
      >
        <Icon name={p.maximized ? 'copy' : 'square'} size={16} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        className="winctl winctl-close"
        aria-label={t('Cerrar')}
        title={t('Cerrar')}
        onClick={() => p.onAction('close')}
      >
        <Icon name="x" size={16} strokeWidth={1.5} />
      </button>
    </div>
  );
}
