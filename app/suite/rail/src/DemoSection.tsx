// Sección «Probar con datos de ejemplo» de Opciones.

import { Button } from '@suite/ui';
import { t } from './i18n/index.ts';

export interface DemoSectionProps {
  onDemo?: () => void;
}

export function DemoSection({ onDemo }: DemoSectionProps) {
  return (
    <section>
      <h3 className="opt-section-title">{t('Probar con datos de ejemplo')}</h3>
      <div className="opt-group">
        <div className="opt-row">
          <span className="opt-text">
            <span className="opt-desc">
              {t('Se reinicia Sísifo con datos inventados. Nada de lo que hagas se conserva.')}
            </span>
          </span>
          <Button variant="secondary" disabled={onDemo === undefined} onClick={() => onDemo?.()}>
            {t('Probar con datos de ejemplo')}
          </Button>
        </div>
      </div>
    </section>
  );
}
