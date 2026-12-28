// Tarjeta de propiedades (frontmatter) en lectura.
import type { Frontmatter } from '../../markdown/index.ts';
import { Icon } from '../../components/index.ts';
import { t } from '../../i18n/index.ts';

function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => String(entry)).join(', ');
  if (value === null || value === undefined) return '';
  return String(value);
}

export function PropertiesCard(p: { frontmatter: Frontmatter | null }) {
  const data = p.frontmatter?.data;
  if (data === null || data === undefined || Object.keys(data).length === 0) return null;
  return (
    <section className="properties-card" aria-label={t('Propiedades')}>
      <header className="properties-header">{t('Propiedades')}</header>
      <dl className="properties-list">
        {Object.entries(data).map(([key, value]) => (
          <div className="properties-row" key={key}>
            <dt className="properties-key">
              <Icon name="text-align-start" size={15} />
              {key}
            </dt>
            <dd className="properties-value">{valueText(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
