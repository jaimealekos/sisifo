// Vuelta a entrar en una cuenta cuya contraseña ha caducado.
import { useState } from 'react';
import type { Account } from '@memento/core';
import { Button, Modal } from '../components/index.ts';
import { t } from '../i18n/index.ts';

export function PasswordPrompt(p: {
  account: Account;
  /** true si no hay contraseña guardada (primer arranque o almacén vacío); false si el servidor la rechazó. */
  missing: boolean;
  onSubmit(password: string): void;
  onCancel(): void;
}) {
  const [password, setPassword] = useState('');

  return (
    <Modal
      title={p.missing
        ? t('Entra en {account}', { account: p.account.label })
        : t('Vuelve a entrar en {account}', { account: p.account.label })}
      width={420}
      onClose={p.onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={p.onCancel}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" disabled={password === ''} onClick={() => p.onSubmit(password)}>
            {t('Entrar')}
          </Button>
        </>
      }
    >
      <div className="shell-form">
        <p className="shell-hint">
          {p.missing
            ? t('Escribe la contraseña de CalDAV para sincronizar. Se guarda cifrada en este equipo.')
            : t('El servidor ha rechazado la contraseña guardada. Escríbela de nuevo para seguir sincronizando.')}
        </p>
        <label className="shell-field">
          <span>{t('Contraseña')}</span>
          <input
            type="password"
            value={password}
            autoComplete="current-password"
            autoFocus
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && password !== '') p.onSubmit(password);
            }}
          />
        </label>
      </div>
    </Modal>
  );
}
