// Conflicto al subir un vault cuyo nombre ya existe en el servidor
//.
import { useState } from 'react';
import { Button, Modal, Notice, TextField } from '../components/index.ts';
import { validateName } from '../vault/index.ts';
import { messageOf, proposeVaultName, vaultFilesText } from './logic.ts';
import { t } from '../i18n/index.ts';

export function VaultNameConflictDialog(p: {
  /** Nombre del vault local que choca con el del servidor. */
  name: string;
  /** Ficheros vivos del vault del servidor. */
  files: number;
  /** Nombres de los vaults del servidor, para proponer uno libre. */
  taken: readonly string[];
  /** Enlaza la carpeta con el vault existente. */
  onMerge: () => Promise<void>;
  /** Crea el vault con `newName` y lo enlaza. */
  onUploadAs: (newName: string) => Promise<void>;
  /** Borra el vault del servidor y sube este. */
  onDeleteAndUpload: () => Promise<void>;
  onClose: () => void;
}) {
  const [proposed, setProposed] = useState(() => proposeVaultName(p.name, p.taken));
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = proposed.trim();
  const nameError = validateName(trimmed, new Set(p.taken), 'folder');
  const canUploadAs = trimmed !== '' && nameError === null;

  // Cualquier error se queda dentro de la ventana (§2.2).
  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(messageOf(cause, t('No se ha podido completar la operación con el servidor.')));
    } finally {
      setBusy(false);
    }
  };

  const deleteText = t(
    'Se borrará del servidor «{name}» con sus {files} y su historial. Los demás dispositivos enlazados a él dejarán de sincronizar hasta que lo vuelvan a conectar. Tus ficheros de este equipo no se tocan.',
    { name: p.name, files: vaultFilesText(p.files) },
  );

  // Mientras hay una operación en curso la ventana no se cierra por ningún camino (§2.2).
  const requestClose = (): void => {
    if (!busy) p.onClose();
  };

  const openConfirmation = (): void => {
    setTyped('');
    setError(null);
    setConfirming(true);
  };

  const cancelConfirmation = (): void => {
    setTyped('');
    setConfirming(false);
  };

  return (
    <Modal
      title={t('Ya existe «{name}» en el servidor', { name: p.name })}
      width={480}
      onClose={requestClose}
      footer={
        confirming ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={cancelConfirmation}>
              {t('Cancelar')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              loadingText={t('Borrando…')}
              disabled={typed !== p.name || busy}
              onClick={() => void run(p.onDeleteAndUpload)}
            >
              {t('Borrar y subir')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" loading={busy} disabled={busy} onClick={() => void run(p.onMerge)}>
              {t('Unir con el del servidor')}
            </Button>
            <Button variant="danger" disabled={busy} onClick={openConfirmation}>
              {t('Borrar el del servidor y subir este')}
            </Button>
          </>
        )
      }
    >
      {confirming ? (
        <div className="dialog-form">
          <p className="dialog-text">{deleteText}</p>
          <TextField
            label={t('Escribe «{name}» para confirmar', { name: p.name })}
            value={typed}
            placeholder={p.name}
            onChange={setTyped}
          />
          {error !== null ? <Notice kind="error" message={error} /> : null}
        </div>
      ) : (
        <div className="dialog-form">
          <p className="dialog-text">
            {t('El servidor ya tiene un vault con ese nombre: {files}.', { files: vaultFilesText(p.files) })}
          </p>
          <TextField
            label={t('Nuevo nombre')}
            value={proposed}
            error={nameError}
            onChange={(value) => {
              setProposed(value);
              setError(null);
            }}
            onSubmit={() => {
              if (canUploadAs && !busy) void run(() => p.onUploadAs(trimmed));
            }}
          />
          <div className="vault-conflict-actions">
            <Button
              variant="primary"
              loading={busy}
              loadingText={t('Subiendo…')}
              disabled={!canUploadAs || busy}
              onClick={() => void run(() => p.onUploadAs(trimmed))}
            >
              {t('Subir con otro nombre')}
            </Button>
          </div>
          {error !== null ? <Notice kind="error" message={error} /> : null}
        </div>
      )}
    </Modal>
  );
}
