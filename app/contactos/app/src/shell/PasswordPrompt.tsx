// Pide la contraseña de una cuenta CardDAV para volver a conectar.
import { useId, useState } from 'react';
import { Button, Modal } from '@suite/ui';
import { t } from '../i18n/index.ts';
import { errorMessage } from './messages.ts';

export function PasswordPrompt(p: {
  accountLabel: string;
  onConnect(password: string): Promise<void>;
  onClose(): void;
}) {
  const inputId = useId();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (busy) return;
    if (password === '') {
      setError(t('Escribe la contraseña.'));
      return;
    }
    setBusy(true);
    setError(null);
    p.onConnect(password).then(
      () => setBusy(false),
      (cause: unknown) => {
        setBusy(false);
        setError(errorMessage(cause));
      },
    );
  };

  return (
    <Modal
      title={t('Volver a conectar')}
      width={440}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={p.onClose}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" loading={busy} loadingText={t('Conectando…')} onClick={submit}>
            {t('Conectar')}
          </Button>
        </>
      }
    >
      <form
        className="password-prompt"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="shell-hint">{p.accountLabel}</p>
        <label className="shell-field" htmlFor={inputId}>
          <span>{t('Contraseña')}</span>
          <input
            id={inputId}
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  );
}
