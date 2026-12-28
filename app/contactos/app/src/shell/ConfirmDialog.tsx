// Diálogo de confirmación reutilizable (borrar, descartar, salir de una cuenta).
import { useState } from 'react';
import { Button, Modal } from '@suite/ui';
import { t } from '../i18n/index.ts';
import { errorMessage } from './messages.ts';

export function ConfirmDialog(p: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm(): Promise<void> | void;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    Promise.resolve(p.onConfirm()).then(
      () => setBusy(false),
      (cause: unknown) => {
        setBusy(false);
        setError(errorMessage(cause));
      },
    );
  };

  return (
    <Modal
      title={p.title}
      width={440}
      onClose={busy ? () => {} : p.onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={p.onClose}>
            {t('Cancelar')}
          </Button>
          <Button
            variant={p.danger === true ? 'danger' : 'primary'}
            loading={busy}
            loadingText={t('Guardando…')}
            onClick={confirm}
          >
            {p.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="confirm-dialog">
        <p className="confirm-message">{p.message}</p>
        {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
      </div>
    </Modal>
  );
}
