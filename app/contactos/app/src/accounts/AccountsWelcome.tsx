// Bienvenida sin cuentas: «Tus contactos», proveedores y formulario del elegido.
import { useState } from 'react';
import { Icon } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { ContactosApi, ContactosSettings, ProviderId, WindowAction } from '../platform.ts';
import { WindowControls } from '../shell/WindowControls.tsx';
import { ConnectProvider } from './ConnectProvider.tsx';
import { ProviderList } from './ProviderList.tsx';
import { providerById } from './providers.ts';

export function AccountsWelcome(p: {
  api: ContactosApi;
  settings: ContactosSettings;
  maximized: boolean;
  onWindowControl(action: WindowAction): void;
  onRefresh(): void;
}) {
  const [selected, setSelected] = useState<ProviderId | null>(null);

  return (
    <div className="contacts-welcome-frame">
      <header className="contacts-drag">
        <span className="contacts-drag-spacer" />
        <WindowControls maximized={p.maximized} onAction={p.onWindowControl} />
      </header>
      <div className="contacts-welcome">
        <div className="contacts-welcome-card">
          <div className="contacts-welcome-logo" aria-hidden="true">
            <Icon name="users" size={32} />
          </div>
          <h1 className="contacts-welcome-title">{t('Tus contactos')}</h1>
          {selected === null ? (
            <>
              <p className="contacts-welcome-subtitle">{t('Elige dónde tienes tus contactos.')}</p>
              <ProviderList onSelect={setSelected} />
            </>
          ) : (
            <ConnectProvider
              key={selected}
              api={p.api}
              provider={providerById(selected)}
              settings={p.settings}
              onBack={() => setSelected(null)}
              onDone={p.onRefresh}
              onRefresh={p.onRefresh}
            />
          )}
        </div>
      </div>
    </div>
  );
}
