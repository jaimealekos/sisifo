// Lista de proveedores de contactos, en una columna.
import { t } from '../i18n/index.ts';
import type { ProviderId } from '../platform.ts';
import { PROVIDERS } from './providers.ts';

export function ProviderList(p: { onSelect(id: ProviderId): void }) {
  return (
    <ul className="provider-list" aria-label={t('Proveedores de contactos')}>
      {PROVIDERS.map((provider) => (
        <li key={provider.id}>
          <button type="button" className="provider-item" onClick={() => p.onSelect(provider.id)}>
            <span className="provider-name">{t(provider.name)}</span>
            <span className="provider-description">{t(provider.description)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
