// Avisos de cuentas (needsAuth, error), conflictos y contactos con pending.failed.
import { visibleName } from '@contactos/core';
import { Button, Notice } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { AccountView, ContactView, Snapshot } from '../platform.ts';

export function Notices(p: {
  snapshot: Snapshot;
  onReconnect(account: AccountView): void;
  onRetry(): void;
  onReapply(id: string): void;
  onDismiss(id: string): void;
  onRetryContact(contact: ContactView): void;
  /** Abre la ficha: ahí se corrige, o se elimina con su confirmación. */
  onOpenContact(contact: ContactView): void;
}) {
  const accountsNeedingAuth = p.snapshot.accounts.filter((account) => account.state === 'needsAuth');
  const accountsWithError = p.snapshot.accounts.filter((account) => account.state === 'error');
  const failedContacts = p.snapshot.contacts.filter(
    (contact) => contact.pending?.state === 'failed',
  );

  if (
    accountsNeedingAuth.length === 0 &&
    accountsWithError.length === 0 &&
    p.snapshot.conflicts.length === 0 &&
    failedContacts.length === 0
  ) {
    return null;
  }

  return (
    <div className="contacts-notices">
      {accountsNeedingAuth.map((account) => (
        <Notice
          key={`auth-${account.id}`}
          kind="warning"
          message={account.message !== '' ? account.message : t('{label} necesita que vuelvas a conectar la cuenta.', { label: account.label })}
          action={{ label: t('Volver a conectar'), onClick: () => p.onReconnect(account) }}
        />
      ))}
      {accountsWithError.map((account) => (
        <Notice
          key={`error-${account.id}`}
          kind="error"
          message={account.message !== '' ? account.message : t('Error en la cuenta {label}.', { label: account.label })}
          action={{ label: t('Reintentar'), onClick: p.onRetry }}
        />
      ))}
      {p.snapshot.conflicts.map((conflict) => (
        <div className="contacts-conflict-notice" role="status" key={`conflict-${conflict.id}`}>
          <span className="contacts-conflict-text">
            {t('«{name}» se modificó en este equipo y en el servidor a la vez.', { name: conflict.name })}
          </span>
          <span className="contacts-conflict-actions">
            <Button variant="secondary" onClick={() => p.onReapply(conflict.id)}>
              {t('Reaplicar')}
            </Button>
            <Button variant="danger" onClick={() => p.onDismiss(conflict.id)}>
              {t('Descartar')}
            </Button>
          </span>
        </div>
      ))}
      {failedContacts.map((contact) => {
        const name = visibleName(contact.fields) || t('Sin nombre');
        const message = contact.pending?.state === 'failed' ? contact.pending.message : '';
        return (
          <div className="contacts-conflict-notice" role="status" key={`failed-${contact.bookId}-${contact.remoteId}`}>
            <span className="contacts-conflict-text">
              {t('No se pudo subir «{name}»: {message}', { name, message })}
            </span>
            <span className="contacts-conflict-actions">
              <Button variant="secondary" onClick={() => p.onRetryContact(contact)}>
                {t('Reintentar')}
              </Button>
              <Button variant="secondary" onClick={() => p.onOpenContact(contact)}>
                {t('Abrir')}
              </Button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
