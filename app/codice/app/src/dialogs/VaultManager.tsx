// Gestión de vaults.
import { useState } from 'react';
import type { DeviceSettings, Platform, VaultRef } from '../platform.ts';
import { Button, Menu, Modal, Notice } from '../components/index.ts';
import { ConnectVaultDialog } from './ConnectVaultDialog.tsx';
import { CreateVaultDialog } from './CreateVaultDialog.tsx';
import { withRecentVault, messageOf, type OnOpened } from './logic.ts';
import { t } from '../i18n/index.ts';

export function VaultManager(p: {
  platform: Platform;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  current: VaultRef | null;
  missing?: VaultRef;
  onOpened: OnOpened;
  /** Cierra el vault abierto; con ella, también se puede quitar de la lista el vault abierto. */
  onCloseCurrent?: () => Promise<void>;
  onClose: () => void;
}) {
  const [dialog, setDialog] = useState<'create' | 'connect' | null>(null);
  const [confirmForget, setConfirmForget] = useState<VaultRef | null>(null);
  const [rowMenu, setRowMenu] = useState<{ ref: VaultRef; at: { x: number; y: number } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(
    p.missing?.localId ?? p.current?.localId ?? p.settings.recentVaults[0]?.localId ?? null,
  );
  const pwa = p.platform.kind === 'pwa';

  const open = (ref: VaultRef): void => {
    p.onOpened(ref);
  };

  const openFolder = async (): Promise<void> => {
    try {
      const ref = await p.platform.pickFolder();
      if (ref === null) return;
      p.onSettingsChange(withRecentVault(p.settings, ref));
      p.onOpened(ref);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const forget = async (ref: VaultRef): Promise<void> => {
    try {
      await p.platform.forgetVault(ref.localId);
      p.onSettingsChange({
        ...p.settings,
        recentVaults: p.settings.recentVaults.filter((known) => known.localId !== ref.localId),
      });
      setConfirmForget(null);
      if (selected === ref.localId) setSelected(null);
      // Se quita de la lista antes de cerrar: al cerrarse, este gestor se desmonta.
      if (ref.localId === p.current?.localId) await p.onCloseCurrent?.();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <Modal title={t('Vaults')} width={780} height={500} onClose={p.onClose}>
      <div className="vault-manager">
        <div className="vault-manager-list">
          {p.settings.recentVaults.map((ref) => (
            <button
              type="button"
              key={ref.localId}
              className={`vault-manager-row${selected === ref.localId ? ' is-selected' : ''}`}
              onClick={() => {
                setSelected(ref.localId);
                open(ref);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setRowMenu({ ref, at: { x: event.clientX, y: event.clientY } });
              }}
            >
              <span className="vault-row-name">{ref.name}</span>
              <span className="vault-row-files">{ref.folder ?? t('En la app')}</span>
            </button>
          ))}
        </div>
        <div className="vault-manager-body">
          <div className="welcome-logo" aria-hidden="true">
            C
          </div>
          <h2 className="welcome-title">Codice</h2>{/* // sin traducir */}
          <p className="welcome-version">{t('Versión {version}', { version: p.platform.appVersion })}</p>
          {p.missing !== undefined ? (
            <div className="vault-missing">
              <Notice kind="warning" message={t('No se encuentra el vault «{name}»', { name: p.missing.name })} />
              <p className="field-help">
                {t(
                  'La carpeta {folder} no existe o no está disponible. Si la has movido, ábrela de nuevo con «Abrir una carpeta como vault». Si está en una unidad de red, cuando vuelva a estar conectada basta con pulsar «Reintentar».',
                  { folder: p.missing.folder ?? '' },
                )}
              </p>
              <Button variant="primary" onClick={() => open(p.missing!)}>
                {t('Reintentar')}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmForget(p.missing!)}>
                {t('Quitar de la lista')}
              </Button>
            </div>
          ) : null}
          <div className="welcome-options">
            <div className="welcome-option">
              <div className="welcome-option-text">
                <span className="welcome-option-title">{t('Crear un vault nuevo')}</span>
                <span className="welcome-option-description">
                  {t('Crea una carpeta nueva para tus notas y, si quieres, súbela al servidor.')}
                </span>
              </div>
              <Button variant={pwa || p.missing !== undefined ? 'secondary' : 'primary'} onClick={() => setDialog('create')}>
                {t('Crear')}
              </Button>
            </div>
            {!pwa ? (
              <div className="welcome-option">
                <div className="welcome-option-text">
                  <span className="welcome-option-title">{t('Abrir una carpeta como vault')}</span>
                  <span className="welcome-option-description">{t('Usa una carpeta de notas que ya tengas en este equipo.')}</span>
                </div>
                <Button variant="secondary" onClick={() => void openFolder()}>
                  {t('Abrir')}
                </Button>
              </div>
            ) : null}
            <div className="welcome-option">
              <div className="welcome-option-text">
                <span className="welcome-option-title">{t('Conectar un vault del servidor')}</span>
                <span className="welcome-option-description">
                  {t('Descarga un vault que ya está en el NAS y mantenlo sincronizado.')}
                </span>
              </div>
              <Button variant={pwa && p.missing === undefined ? 'primary' : 'secondary'} onClick={() => setDialog('connect')}>
                {t('Conectar')}
              </Button>
            </div>
          </div>
          {error !== null ? <Notice kind="error" message={error} /> : null}
        </div>
      </div>
      {rowMenu !== null ? (
        <Menu
          anchor={rowMenu.at}
          items={[
            {
              id: 'forget',
              label: t('Quitar de la lista'),
              icon: 'x',
              danger: true,
              // El vault abierto solo se puede quitar si el gestor sabe cerrarlo.
              disabled: rowMenu.ref.localId === p.current?.localId && p.onCloseCurrent === undefined,
            },
          ]}
          onSelect={() => setConfirmForget(rowMenu.ref)}
          onClose={() => setRowMenu(null)}
        />
      ) : null}
      {confirmForget !== null ? (
        <Modal
          title={t('Quitar de la lista')}
          width={440}
          onClose={() => setConfirmForget(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirmForget(null)}>
                {t('Cancelar')}
              </Button>
              <Button variant="danger" onClick={() => void forget(confirmForget)}>
                {t('Quitar de la lista')}
              </Button>
            </>
          }
        >
          <p className="dialog-text">
            {confirmForget.localId === p.current?.localId
              ? t(
                  'Se cerrará el vault y se quitará «{name}» de la lista de este dispositivo. No se borrará ningún fichero.',
                  { name: confirmForget.name },
                )
              : t('Se quitará «{name}» de la lista de este dispositivo. No se borrará ningún fichero.', {
                  name: confirmForget.name,
                })}
          </p>
        </Modal>
      ) : null}
      {dialog === 'create' ? (
        <CreateVaultDialog
          platform={p.platform}
          settings={p.settings}
          onSettingsChange={p.onSettingsChange}
          onOpened={p.onOpened}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'connect' ? (
        <ConnectVaultDialog
          platform={p.platform}
          settings={p.settings}
          onSettingsChange={p.onSettingsChange}
          onOpened={p.onOpened}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </Modal>
  );
}
