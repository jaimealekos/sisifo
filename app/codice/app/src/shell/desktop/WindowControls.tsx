// Controles de ventana sin marco.
import { useEffect, useState } from 'react';
import type { Platform } from '../../platform.ts';
import { Icon } from '../../components/index.ts';
import { t } from '../../i18n/index.ts';

type WindowApi = NonNullable<Platform['window']>;

export function WindowControls(p: { window: WindowApi }) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => p.window.onMaximizedChange(setMaximized), [p.window]);
  return (
    <div className="window-controls">
      <button type="button" className="winctl" aria-label={t('Minimizar')} title={t('Minimizar')} onClick={() => p.window.minimize()}>
        <Icon name="minus" size={16} strokeWidth={1.5} />
      </button>
      <button type="button" className="winctl" aria-label={t('Maximizar')} title={t('Maximizar')} onClick={() => p.window.toggleMaximize()}>
        <Icon name={maximized ? 'copy' : 'square'} size={16} strokeWidth={1.5} />
      </button>
      <button type="button" className="winctl winctl-close" aria-label={t('Cerrar')} title={t('Cerrar')} onClick={() => p.window.close()}>
        <Icon name="x" size={16} strokeWidth={1.5} />
      </button>
    </div>
  );
}
