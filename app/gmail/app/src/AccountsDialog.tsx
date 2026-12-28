// Diálogo «Cuentas de correo»: renombrar, quitar con confirmación y añadir proveedor.
import { useEffect, useState } from 'react';
import { Button, Modal, Notice, TextField } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { AccountInfo, ProviderId, ProviderInfo } from './platform.ts';
import { ProviderPicker } from './ProviderPicker.tsx';

function AccountRow(p: {
  account: AccountInfo;
  confirming: boolean;
  onAskRemove(): void;
  onCancelRemove(): void;
  onConfirmRemove(): void;
  onRename(label: string): void;
}) {
  const [value, setValue] = useState(p.account.label);

  useEffect(() => {
    setValue(p.account.label);
  }, [p.account.label]);

  const commit = (): void => {
    const next = value.trim().slice(0, 40);
    setValue(next);
    if (next !== p.account.label) p.onRename(next);
  };

  return (
    <div className="accounts-row">
      <TextField
        label={t('Nombre')}
        value={value}
        placeholder={p.account.providerName}
        onChange={setValue}
        onBlur={commit}
        onSubmit={commit}
      />
      <div className="accounts-row-footer">
        <span className="accounts-provider">{p.account.providerName}</span>
        {!p.confirming ? (
          <Button variant="ghost" icon="trash" onClick={p.onAskRemove}>
            {t('Quitar')}
          </Button>
        ) : null}
      </div>
      {p.confirming ? (
        <div className="accounts-confirm">
          <p className="accounts-confirm-text">
            {t('Se cerrará la sesión en Sísifo. Tus correos no se borran.')}
          </p>
          <div className="accounts-confirm-actions">
            <Button variant="secondary" onClick={p.onCancelRemove}>
              {t('Cancelar')}
            </Button>
            <Button variant="danger" onClick={p.onConfirmRemove}>
              {t('Quitar')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AccountsDialog(p: {
  accounts: readonly AccountInfo[];
  providers: readonly ProviderInfo[];
  maxAccounts: number;
  error?: string | null;
  onDismissError?: () => void;
  onClose(): void;
  onRename(id: string, label: string): void;
  onRemove(id: string): void;
  onAdd(provider: ProviderId): Promise<boolean>;
}) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const atMax = p.accounts.length >= p.maxAccounts;

  const chooseProvider = (provider: ProviderId): Promise<void> =>
    p.onAdd(provider).then(() => undefined);

  return (
    <Modal title={t('Cuentas de correo')} width={520} onClose={p.onClose}>
      <div className="accounts-dialog">
        {p.error !== undefined && p.error !== null ? (
          <Notice kind="error" message={p.error} onDismiss={p.onDismissError} />
        ) : null}
        <div className="accounts-list">
          {p.accounts.map((account) => (
            <AccountRow
              key={account.id}
              account={account}
              confirming={confirmingId === account.id}
              onAskRemove={() => setConfirmingId(account.id)}
              onCancelRemove={() => setConfirmingId(null)}
              onConfirmRemove={() => {
                setConfirmingId(null);
                p.onRemove(account.id);
              }}
              onRename={(label) => p.onRename(account.id, label)}
            />
          ))}
        </div>
        <div className="accounts-add">
          <div>
            <Button variant="secondary" icon="plus" disabled={atMax} onClick={() => setAdding(true)}>
              {t('Añadir cuenta')}
            </Button>
          </div>
          {atMax ? (
            <p className="accounts-max">
              {t('Ya hay {count} cuentas, que es el máximo.', { count: p.maxAccounts })}
            </p>
          ) : null}
          {adding && !atMax ? (
            <ProviderPicker providers={p.providers} onSelect={chooseProvider} />
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
