// Modal para añadir otra cuenta con el mismo patrón que la bienvenida.
import { useState } from 'react';
import { Modal } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { ContactosApi, ContactosSettings, ProviderId } from '../platform.ts';
import { ConnectProvider } from './ConnectProvider.tsx';
import { ProviderList } from './ProviderList.tsx';
import { providerById } from './providers.ts';

export function AddAccount(p: {
  api: ContactosApi;
  settings: ContactosSettings;
  onClose(): void;
  onRefresh(): void;
}) {
  const [selected, setSelected] = useState<ProviderId | null>(null);

  return (
    <Modal title={t('Añadir cuenta')} width={520} onClose={p.onClose}>
      <div className="add-account">
        {selected === null ? (
          <ProviderList onSelect={setSelected} />
        ) : (
          <ConnectProvider
            key={selected}
            api={p.api}
            provider={providerById(selected)}
            settings={p.settings}
            onBack={() => setSelected(null)}
            onDone={() => {
              p.onRefresh();
              p.onClose();
            }}
            onRefresh={p.onRefresh}
          />
        )}
      </div>
    </Modal>
  );
}
