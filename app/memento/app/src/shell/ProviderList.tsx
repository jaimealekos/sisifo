// Lista de proveedores de calendario, en una columna.
import { CALENDAR_PROVIDERS, providerById, type CalendarProviderId } from './calendar-providers.ts';
import { t } from '../i18n/index.ts';

export function ProviderList(p: {
  onSelect(id: CalendarProviderId): void;
}) {
  return (
    <ul className="provider-list" aria-label={t('Proveedores de calendario')}>
      {CALENDAR_PROVIDERS.map((entry) => {
        const provider = providerById(entry.id);
        return (
          <li key={provider.id}>
            <button type="button" className="provider-item" aria-label={provider.name} onClick={() => p.onSelect(provider.id)}>
              <span className="provider-name">{provider.name}</span>
              {provider.description && <span className="provider-description">{provider.description}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
