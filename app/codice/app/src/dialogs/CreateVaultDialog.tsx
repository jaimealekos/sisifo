// Modal «Crear vault».
import { useState } from 'react';
import type { DeviceSettings, Platform, VaultRef } from '../platform.ts';
import { Button, Modal, Notice, TextField } from '../components/index.ts';
import { validateName } from '../vault/index.ts';
import { t } from '../i18n/index.ts';
import { isVaultExistsError, messageOf, proposeVaultName, withRecentVault, type OnOpened } from './logic.ts';

export function CreateVaultDialog(p: {
  platform: Platform;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  onOpened: OnOpened;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState<VaultRef | null>(null);
  const [sync, setSync] = useState(p.settings.serverUrl !== '');
  const [error, setError] = useState<string | null>(null);
  const [localRef, setLocalRef] = useState<VaultRef | null>(null);
  const [busy, setBusy] = useState(false);
  const pwa = p.platform.kind === 'pwa';
  const hasServer = p.settings.serverUrl !== '';

  const chooseFolder = async (): Promise<void> => {
    try {
      const picked = await p.platform.pickFolder();
      if (picked !== null) setFolder(picked);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const submit = async (): Promise<void> => {
    const trimmed = name.trim();
    const nameError =
      trimmed === '' ? t('Escribe un nombre para el vault.') : validateName(trimmed, new Set(), 'folder');
    if (nameError !== null) {
      setError(nameError);
      return;
    }
    if (!pwa && folder === null) {
      setError(t('Elige una ubicación para el vault.'));
      return;
    }
    setError(null);
    setLocalRef(null);
    setBusy(true);
    let local: VaultRef | null = null;
    try {
      let ref: VaultRef;
      if (pwa) {
        try {
          ref = await p.platform.createVault('', trimmed);
        } catch (cause) {
          // PWA: `createVault` ya crea el vault remoto; si el nombre existe, se propone otro
          // (§2.2, sin borrar nada).
          if (!isVaultExistsError(cause)) throw cause;
          const list = await p.platform.listRemoteVaults();
          ref = await p.platform.createVault('', proposeVaultName(trimmed, list.map((vault) => vault.id)));
        }
      } else {
        local = await p.platform.createVault(folder!.folder ?? '', trimmed);
        ref = local;
        if (sync) {
          const remote = await p.platform.createRemoteVault(trimmed);
          ref = await p.platform.linkVault(ref, remote);
        }
      }
      p.onSettingsChange(withRecentVault(p.settings, ref));
      p.onOpened(ref);
      p.onClose();
    } catch (cause) {
      if (local !== null) {
        setLocalRef(local);
        setError(
          t(
            'El vault local «{name}» ya se ha creado, pero no se ha podido vincular con el servidor: {detail}. Puedes abrirlo sin vincular y conectarlo más tarde.',
            { name: trimmed, detail: messageOf(cause) },
          ),
        );
      } else {
        setError(messageOf(cause));
      }
      setBusy(false);
    }
  };

  const openLocal = (): void => {
    if (localRef === null) return;
    p.onSettingsChange(withRecentVault(p.settings, localRef));
    p.onOpened(localRef);
    p.onClose();
  };

  const target = folder === null ? '' : `${folder.folder ?? ''}\\${name.trim()}`;

  return (
    <Modal
      title={t('Crear vault')}
      width={440}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="secondary" onClick={p.onClose}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" loading={busy} loadingText={t('Creando…')} onClick={() => void submit()}>
            {t('Crear vault')}
          </Button>
        </>
      }
    >
      <div className="dialog-form">
        <TextField
          label={t('Nombre')}
          value={name}
          placeholder={t('Cuaderno')}
          onChange={(value) => {
            setName(value);
            setError(null);
            setLocalRef(null);
          }}
          onSubmit={() => void submit()}
        />
        {!pwa ? (
          <div className="dialog-field">
            <label className="field-label" htmlFor="vault-location">
              {t('Ubicación')}
            </label>
            <div className="field-inline">
              <input
                id="vault-location"
                className="text-field-input"
                readOnly
                value={folder?.folder ?? ''}
              />
              <Button variant="secondary" onClick={() => void chooseFolder()}>
                {t('Elegir…')}
              </Button>
            </div>
          </div>
        ) : null}
        {!pwa ? (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={sync}
              disabled={!hasServer}
              onChange={(event) => setSync(event.target.checked)}
            />
            <span>{t('Sincronizar con el servidor')}</span>
          </label>
        ) : null}
        {!pwa && !hasServer ? (
          <p className="field-help">{t('Configura antes el servidor en Ajustes → Sincronización.')}</p>
        ) : null}
        {!pwa && folder !== null && name.trim() !== '' ? (
          <p className="field-help">{t('Se creará {target}', { target })}</p>
        ) : null}
        {error !== null ? (
          localRef !== null ? (
            <Notice
              kind="warning"
              message={error}
              action={{ label: t('Abrir sin vincular'), onClick: openLocal }}
            />
          ) : (
            <Notice kind="error" message={error} />
          )
        ) : null}
      </div>
    </Modal>
  );
}
