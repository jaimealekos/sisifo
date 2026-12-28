// Añadir calendario: elegir proveedor y conectar.
import { useState } from 'react';
import type { CalendarConfig } from '@memento/core';
import { Button, Modal } from '../components/index.ts';
import type { MementoApi } from '../platform.ts';
import { ConnectProvider } from './ConnectProvider.tsx';
import { ProviderList } from './ProviderList.tsx';
import { providerById, type CalendarProviderId } from './calendar-providers.ts';
import { t } from '../i18n/index.ts';

export function AddCalendar(p: {
  api: MementoApi;
  calendars: CalendarConfig[];
  googleClientConfigured: boolean;
  onOpenSettings(): void;
  onClose(): void;
  onDone(): void;
}) {
  const [selected, setSelected] = useState<CalendarProviderId | null>(null);

  return (
    <Modal
      title={t('Añadir calendario')}
      width={520}
      onClose={p.onClose}
      footer={
        <Button variant="secondary" onClick={p.onClose}>
          {t('Cancelar')}
        </Button>
      }
    >
      <div className="add-calendar">
        {selected === null ? (
          <ProviderList onSelect={setSelected} />
        ) : (
          <ConnectProvider
            key={selected}
            api={p.api}
            provider={providerById(selected)}
            calendars={p.calendars}
            googleClientConfigured={p.googleClientConfigured}
            onBack={() => setSelected(null)}
            onOpenSettings={p.onOpenSettings}
            onDone={() => {
              p.onDone();
              p.onClose();
            }}
          />
        )}
      </div>
    </Modal>
  );
}
