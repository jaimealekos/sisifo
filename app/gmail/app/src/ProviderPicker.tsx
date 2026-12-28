// Selector de proveedor de correo: una fila por proveedor con botón real y foco visible.
import { useRef, useState } from 'react';
import { Icon, Notice } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { ProviderId, ProviderInfo } from './platform.ts';

export function ProviderPicker(p: {
  providers: readonly ProviderInfo[];
  error?: string | null;
  onDismissError?: () => void;
  onSelect(provider: ProviderId): void | Promise<unknown>;
}) {
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const select = (provider: ProviderId): void => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const finish = (): void => {
      busy.current = false;
      setPending(false);
    };
    let result: void | Promise<unknown>;
    try {
      result = p.onSelect(provider);
    } catch (error) {
      finish();
      throw error;
    }
    Promise.resolve(result).then(finish, finish);
  };

  return (
    <section className="provider-picker" aria-labelledby="provider-picker-title">
      <h2 className="provider-picker-title" id="provider-picker-title">
        {t('Elige tu correo')}
      </h2>
      <p className="provider-picker-text">
        {t(
          'Se abre su web e inicias sesión en ella; Sísifo no ve ni guarda tu contraseña.',
        )}
      </p>
      {p.error !== undefined && p.error !== null ? (
        <Notice kind="error" message={p.error} onDismiss={p.onDismissError} />
      ) : null}
      <div className="provider-list">
        {p.providers.map((provider) => (
          <button
            key={provider.id}
            type="button"
            className="provider-option"
            disabled={pending}
            onClick={() => select(provider.id)}
          >
            <Icon name="mail" size={24} className="provider-option-icon" />
            <span className="provider-option-body">
              <span className="provider-option-name">{provider.name}</span>
              <span className="provider-option-desc">{provider.description}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
