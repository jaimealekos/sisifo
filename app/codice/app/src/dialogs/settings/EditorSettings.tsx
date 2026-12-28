// Ajustes → Editor.
import type { DeviceSettings } from '../../platform.ts';
import { Icon, Toggle } from '../../components/index.ts';
import { msg, t } from '../../i18n/index.ts';

export interface EditorSettingsProps {
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
}

const VIEWS = [
  { value: 'edit', label: msg('Edición'), icon: 'pencil' },
  { value: 'read', label: msg('Lectura'), icon: 'book-open' },
] as const;

export function EditorSettings(p: EditorSettingsProps) {
  return (
    <section className="settings-section">
      <h2 className="settings-title">{t('Editor')}</h2>

      <div className="settings-row">
        <div className="settings-row-text">
          <span className="settings-row-name">{t('Vista por defecto')}</span>
          <span className="settings-row-description">
            {t('Cómo se abren las notas: edición con vista previa en vivo, o solo lectura.')}
          </span>
        </div>
        <div className="segmented" role="radiogroup" aria-label={t('Vista por defecto')}>
          {VIEWS.map((view) => (
            <button
              type="button"
              key={view.value}
              role="radio"
              aria-checked={p.settings.defaultView === view.value}
              className={`segmented-option${p.settings.defaultView === view.value ? ' is-selected' : ''}`}
              onClick={() => p.onSettingsChange({ ...p.settings, defaultView: view.value })}
            >
              <Icon name={view.icon} size={16} />
              {t(view.label)}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <Toggle
          label={t('Ancho de línea legible')}
          description={t('Limita el texto a una columna de 680 px en edición y lectura.')}
          checked={p.settings.readableLineLength}
          onChange={(value) => p.onSettingsChange({ ...p.settings, readableLineLength: value })}
        />
      </div>

      <div className="settings-row">
        <Toggle
          label={t('Corrector ortográfico')}
          description={t('Subraya las palabras mal escritas mientras editas.')}
          checked={p.settings.spellcheck}
          onChange={(value) => p.onSettingsChange({ ...p.settings, spellcheck: value })}
        />
      </div>
    </section>
  );
}
