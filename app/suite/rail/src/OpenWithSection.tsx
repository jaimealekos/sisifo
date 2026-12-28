// Sección «Abrir desde otros programas» de Opciones: interruptor de asociaciones y acceso
// a la página de programas predeterminados de Windows.

import { Button } from '@suite/ui';
import type { SuiteOptions } from '../../src/suite-preload.ts';
import { t } from './i18n/index.ts';

export interface OpenWithSectionProps {
  openWith: boolean;
  onChange: (patch: Partial<SuiteOptions>) => void;
  onOpenDefaultApps?: () => void;
}

export function OpenWithSection({ openWith, onChange, onOpenDefaultApps }: OpenWithSectionProps) {
  return (
    <section>
      <h3 className="opt-section-title">{t('Abrir desde otros programas')}</h3>
      <div className="opt-group">
        <label className="opt-row">
          <span className="opt-text">
            <span className="opt-label">
              {t('Ofrecer Sísifo para citas, contactos y direcciones de correo')}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="opt-switch"
            checked={openWith}
            onChange={(event) => onChange({ openWith: event.target.checked })}
          />
        </label>
        {openWith ? (
          <div className="opt-row">
            <Button
              variant="secondary"
              disabled={onOpenDefaultApps === undefined}
              onClick={() => onOpenDefaultApps?.()}
            >
              {t('Elegir en Windows')}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
