// Modal «Conectar vault».
import { useEffect, useRef, useState } from 'react';
import type { DeviceSettings, Platform, RemoteVaultInfo, ServerCheck, VaultHost, VaultRef } from '../platform.ts';
import { Button, Modal, Notice } from '../components/index.ts';
import { t } from '../i18n/index.ts';
import { failureText, messageOf, successText, vaultFilesText, withRecentVault, type OnOpened } from './logic.ts';

interface Progress {
  done: number;
  total: number;
}

export function ConnectVaultDialog(p: {
  platform: Platform;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  onOpened: OnOpened;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(p.settings.serverUrl);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [vaults, setVaults] = useState<RemoteVaultInfo[]>([]);
  const [vaultsLoading, setVaultsLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [selected, setSelected] = useState<RemoteVaultInfo | null>(null);
  const [folder, setFolder] = useState<VaultRef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const linked = useRef<VaultRef | null>(null);
  const host = useRef<VaultHost | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const pwa = p.platform.kind === 'pwa';

  useEffect(() => {
    let active = true;
    p.platform
      .listRemoteVaults()
      .then((list) => {
        if (active) {
          setVaults(list);
          setVaultsLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(messageOf(cause));
          setListFailed(true);
          setVaultsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [p.platform]);

  useEffect(() => {
    return () => {
      unsubscribe.current?.();
    };
  }, []);

  const verify = async (): Promise<void> => {
    setChecking(true);
    setCheck(null);
    try {
      const result: ServerCheck = await p.platform.checkServer(url);
      if (result.ok) {
        setCheck({ ok: true, text: successText(result) });
        p.onSettingsChange({ ...p.settings, serverUrl: url });
      } else {
        setCheck({ ok: false, text: failureText(result.reason, url) });
      }
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setChecking(false);
    }
  };

  const chooseFolder = async (): Promise<void> => {
    try {
      const picked = await p.platform.pickFolder();
      if (picked !== null) setFolder(picked);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const finish = (): void => {
    const ref = linked.current;
    const open = host.current;
    if (ref !== null && open !== null) {
      p.onOpened(ref, open);
    }
    p.onClose();
  };

  const connect = async (): Promise<void> => {
    if (selected === null || (!pwa && folder === null)) return;
    setError(null);
    setConnecting(true);
    try {
      // Si ya se enlazó en un intento anterior, no se vuelve a enlazar: solo se abre.
      let ref = linked.current;
      if (ref === null) {
        ref = await p.platform.linkVault(pwa ? null : folder, selected);
        linked.current = ref;
      }
      const open = await p.platform.openVault(ref);
      host.current = open;
      // El oyente se engancha en cuanto hay host, antes de cualquier otro efecto: si no llega
      // ningún `download-progress` (vault de 0 ficheros), se termina al acabar la apertura.
      unsubscribe.current = open.on((event) => {
        if (event.type === 'download-progress') {
          setProgress({ done: event.done, total: event.total });
          if (event.total > 0 && event.done >= event.total) finish();
        }
      });
      p.onSettingsChange(withRecentVault(p.settings, ref));
      if (selected.files === 0) finish();
    } catch (cause) {
      setError(messageOf(cause));
      setConnecting(false);
    }
  };

  return (
    <Modal
      title={t('Conectar vault')}
      width={640}
      onClose={p.onClose}
      footer={
        progress !== null ? (
          <Button variant="secondary" onClick={finish}>
            {t('Ocultar')}
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={p.onClose}>
              {t('Cancelar')}
            </Button>
            <Button
              variant="primary"
              disabled={selected === null || (!pwa && folder === null)}
              loading={connecting}
              loadingText={t('Conectando…')}
              onClick={() => void connect()}
            >
              {t('Conectar y descargar')}
            </Button>
          </>
        )
      }
    >
      {progress !== null ? (
        <div className="dialog-form">
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
            <div className="progress-fill" style={{ width: `${percent(progress)}%` }} />
          </div>
          <p className="dialog-text">
            {t('Descargando {done} de {total} ficheros', { done: progress.done, total: progress.total })}
          </p>
          <p className="field-help">{t('Puedes cerrar esta ventana: la descarga sigue en segundo plano.')}</p>
        </div>
      ) : (
        <div className="dialog-form">
          <div className="dialog-field">
            <label className="field-label" htmlFor="connect-server">
              {t('Servidor')}
            </label>
            <div className="field-inline">
              <input
                id="connect-server"
                className="text-field-input"
                value={url}
                placeholder={t('https://codice.tu-tailnet.ts.net')}
                onChange={(event) => setUrl(event.target.value)}
              />
              <Button variant="secondary" loading={checking} loadingText={t('Comprobando…')} onClick={() => void verify()}>
                {t('Comprobar')}
              </Button>
            </div>
            {check !== null ? (
              <p className={check.ok ? 'field-help field-ok' : 'field-error'}>{check.text}</p>
            ) : null}
          </div>

          <div className="dialog-field">
            <span className="field-label">{t('Vault del servidor')}</span>
            <div className="vault-list" role="listbox" aria-label={t('Vault del servidor')}>
              {vaultsLoading ? (
                <div className="vault-skeleton" aria-hidden="true" />
              ) : listFailed ? (
                <p className="field-help">{t('No se ha podido leer la lista de vaults del servidor.')}</p>
              ) : vaults.length === 0 ? (
                <p className="field-help">{t('El servidor no tiene ningún vault todavía. Crea uno en este equipo y súbelo.')}</p>
              ) : (
                vaults.map((vault) => (
                  <button
                    type="button"
                    key={vault.id}
                    role="option"
                    aria-selected={selected?.id === vault.id}
                    className={`vault-row${selected?.id === vault.id ? ' is-selected' : ''}`}
                    onClick={() => setSelected(vault)}
                  >
                    <span className="vault-row-name">{vault.name}</span>
                    <span className="vault-row-files">{vaultFilesText(vault.files)}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {!pwa ? (
            <div className="dialog-field">
              <label className="field-label" htmlFor="connect-folder">
                {t('Carpeta de destino')}
              </label>
              <div className="field-inline">
                <input id="connect-folder" className="text-field-input" readOnly value={folder?.folder ?? ''} />
                <Button variant="secondary" onClick={() => void chooseFolder()}>
                  {t('Elegir…')}
                </Button>
              </div>
            </div>
          ) : null}

          {error !== null ? <Notice kind="error" message={error} /> : null}
        </div>
      )}
    </Modal>
  );
}

function percent(progress: Progress): number {
  return progress.total === 0 ? 0 : Math.round((progress.done / progress.total) * 100);
}
