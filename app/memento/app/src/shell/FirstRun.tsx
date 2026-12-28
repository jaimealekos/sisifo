// Primer arranque: bienvenida y conexión con un proveedor de calendario.
import { useState } from 'react';
import { Icon, WindowControls } from '../components/index.ts';
import type { MementoApi } from '../platform.ts';
import { ConnectProvider } from './ConnectProvider.tsx';
import { ProviderList } from './ProviderList.tsx';
import { providerById, type CalendarProviderId } from './calendar-providers.ts';
import { t } from '../i18n/index.ts';

export function FirstRun(p: {
  api: MementoApi;
  maximized: boolean;
  googleClientConfigured: boolean;
  onDone(): void;
  onOpenSettings(): void;
}) {
  const [selected, setSelected] = useState<CalendarProviderId | null>(null);

  return (
    <div className="first-run">
      <div className="first-run-drag">
        <WindowControls maximized={p.maximized} onAction={(action) => p.api.windowControl(action)} />
      </div>
      <div className="first-run-card">
        <div className="first-run-logo" aria-hidden="true">
          <Icon name="calendar" size={32} />
        </div>
        <h1 className="first-run-title">{t('Tu agenda')}</h1>
        {selected === null ? (
          <>
            <p className="first-run-subtitle">{t('Elige dónde tienes tu calendario.')}</p>
            <ProviderList onSelect={setSelected} />
          </>
        ) : (
          <ConnectProvider
            key={selected}
            api={p.api}
            provider={providerById(selected)}
            calendars={[]}
            googleClientConfigured={p.googleClientConfigured}
            preselectAll
            onBack={() => setSelected(null)}
            onOpenSettings={p.onOpenSettings}
            onDone={p.onDone}
          />
        )}
      </div>
    </div>
  );
}
