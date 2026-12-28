// Ajustes → Sincronización.
import { useState } from 'react';
import type {
  DeviceSettings,
  Platform,
  RemoteVaultInfo,
  ServerCheck,
  ServerInfo,
  VaultHost,
  VaultRef,
} from '../../platform.ts';
import { Button, Icon, TextField } from '../../components/index.ts';
import type { IconName } from '../../components/index.ts';
import { VaultNameConflictDialog } from '../VaultNameConflictDialog.tsx';
import { locale, msg, t } from '../../i18n/index.ts';
import {
  failureText,
  isVaultExistsError,
  isVaultNotFoundError,
  messageOf,
  successText,
  withRecentVault,
} from '../logic.ts';

export interface SyncSettingsProps {
  platform: Platform;
  host: VaultHost;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  sync: { lastCycleAt: number | null; blockedDeletes: string[] };
  /** Abre la pestaña «Sincronización». */
  onOpenSync?: () => void;
  onServerChecked?: (info: ServerInfo) => void;
  vault: VaultRef;
  /** Se llama con la referencia ya vinculada; debe reabrir el vault para que empiece a sincronizar. */
  onVaultLinked: (ref: VaultRef) => Promise<void>;
}

const STATUS: Record<string, { icon: IconName; label: string; tone: string }> = {
  idle: { icon: 'cloud-check', label: msg('Sincronizado'), tone: 'ok' },
  syncing: { icon: 'refresh-cw', label: msg('Sincronizando…'), tone: 'busy' },
  offline: { icon: 'cloud-off', label: msg('Sin conexión'), tone: 'muted' },
  blocked: { icon: 'triangle-alert', label: msg('Borrados frenados'), tone: 'warning' },
  error: { icon: 'triangle-alert', label: msg('Error de sincronización'), tone: 'error' },
};

export function SyncSettings(p: SyncSettingsProps) {
  const [url, setUrl] = useState(p.settings.serverUrl);
  const [checking, setChecking] = useState(false);
  const [checkText, setCheckText] = useState<{ ok: boolean; text: string } | null>(null);
  const [deviceName, setDeviceName] = useState(p.settings.deviceName);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ remote: RemoteVaultInfo; taken: string[] } | null>(null);
  const desktop = p.platform.kind === 'desktop';
  const localOnly = p.vault.remoteVaultId === null;
  const status = STATUS[p.host.syncStatus] ?? STATUS.offline!;

  const verify = async (): Promise<void> => {
    setChecking(true);
    const result: ServerCheck = await p.platform.checkServer(url);
    setChecking(false);
    if (result.ok) {
      setCheckText({ ok: true, text: successText(result) });
      p.onSettingsChange({ ...p.settings, serverUrl: url });
      p.onServerChecked?.(result.info);
    } else {
      setCheckText({ ok: false, text: failureText(result.reason, url) });
    }
  };

  // Vincula la carpeta al vault remoto y reabre; `name` solo se cambia al subir con otro nombre.
  const finishLink = async (remote: RemoteVaultInfo, name?: string): Promise<void> => {
    const linked = await p.platform.linkVault(p.vault, remote);
    const ref = name === undefined ? linked : { ...linked, name };
    p.onSettingsChange(withRecentVault(p.settings, ref));
    await p.onVaultLinked(ref);
  };

  // Crea el vault en el servidor con el mismo nombre, vincula la carpeta y lo reabre:
  // la primera sincronización sube todos los ficheros. Si el nombre ya existe (§2.2):
  // vacío → se enlaza; con ficheros → ventana de conflicto.
  const upload = async (): Promise<void> => {
    setUploading(true);
    setUploadError(null);
    try {
      const remote = await p.platform.createRemoteVault(p.vault.name);
      await finishLink(remote);
    } catch (error) {
      if (!isVaultExistsError(error)) {
        setUploadError(messageOf(error, t('No se ha podido subir el vault al servidor.')));
        return;
      }
      try {
        const list = await p.platform.listRemoteVaults();
        const existing = list.find((vault) => vault.id === p.vault.name || vault.name === p.vault.name);
        if (existing === undefined || existing.files === 0) {
          await finishLink(existing ?? { id: p.vault.name, name: p.vault.name, files: 0 });
          return;
        }
        setConflict({ remote: existing, taken: list.map((vault) => vault.id) });
      } catch (cause) {
        setUploadError(messageOf(cause, t('No se ha podido comprobar el vault del servidor.')));
      }
    } finally {
      setUploading(false);
    }
  };

  const mergeExisting = async (): Promise<void> => {
    if (conflict === null) return;
    await finishLink(conflict.remote);
    setConflict(null);
  };

  const uploadWithNewName = async (newName: string): Promise<void> => {
    if (conflict === null) return;
    try {
      const created = await p.platform.createRemoteVault(newName);
      await finishLink(created, newName);
    } catch (error) {
      if (!isVaultExistsError(error)) throw error;
      // El nombre propuesto se ocupó entre medias: si el vault está vacío se enlaza; si no, error (§2.2).
      const list = await p.platform.listRemoteVaults();
      const existing = list.find((vault) => vault.id === newName || vault.name === newName);
      if (existing === undefined || existing.files > 0) {
        throw new Error(t('También existe «{name}» en el servidor.', { name: newName }));
      }
      await finishLink(existing, newName);
    }
    setConflict(null);
  };

  const deleteAndUpload = async (): Promise<void> => {
    if (conflict === null) return;
    const remoteName = conflict.remote.name;
    try {
      await p.platform.deleteRemoteVault(remoteName);
    } catch (error) {
      // Si otro dispositivo lo borró antes, el borrado ya está hecho.
      if (!isVaultNotFoundError(error)) throw error;
    }
    const created = await p.platform.createRemoteVault(remoteName);
    await finishLink(created);
    setConflict(null);
  };

  const saveDeviceName = (): void => {
    if (deviceName.trim() === '') {
      setDeviceError(t('Escribe un nombre para este dispositivo.'));
      return;
    }
    setDeviceError(null);
    p.onSettingsChange({ ...p.settings, deviceName: deviceName.trim() });
  };

  return (
    <section className="settings-section">
      <h2 className="settings-title">{t('Sincronización')}</h2>

      <div className="sync-card" aria-live="polite">
        <Icon name={status.icon} size={20} className={`sync-icon sync-${status.tone}`} />
        <span className="sync-state">{t(status.label)}</span>
        <span className="settings-row-description">
          {t('Último ciclo: {time}', { time: formatCycle(p.sync.lastCycleAt) })}
        </span>
      </div>

      {desktop ? (
        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-name">{t('Servidor')}</span>
            <span className="settings-row-description">{t('Dirección del servidor de Codice en la tailnet.')}</span>
          </div>
          <div className="dialog-field">
            <div className="field-inline">
              <input
                className="text-field-input"
                aria-label={t('Servidor')}
                value={url}
                placeholder={t('https://codice.tu-tailnet.ts.net')}
                onChange={(event) => setUrl(event.target.value)}
              />
              <Button variant="secondary" loading={checking} loadingText={t('Comprobando…')} onClick={() => void verify()}>
                {t('Comprobar')}
              </Button>
            </div>
            {checkText !== null ? (
              <p className={checkText.ok ? 'field-help field-ok' : 'field-error'}>{checkText.text}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {desktop && localOnly ? (
        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-name">{t('Subir este vault')}</span>
            <span className="settings-row-description">
              {t('«{name}» solo está en este equipo. Súbelo al servidor para abrirlo también en el móvil.', {
                name: p.vault.name,
              })}
            </span>
            {p.settings.serverUrl === '' ? (
              <p className="field-help">{t('Indica antes la dirección del servidor y pulsa «Comprobar».')}</p>
            ) : null}
            {uploadError !== null ? <p className="field-error">{uploadError}</p> : null}
          </div>
          <Button
            variant="primary"
            icon="upload"
            disabled={p.settings.serverUrl === ''}
            loading={uploading}
            loadingText={t('Subiendo…')}
            onClick={() => void upload()}
          >
            {t('Subir al servidor')}
          </Button>
        </div>
      ) : null}

      <div className="settings-row">
        <div className="settings-row-text">
          <span className="settings-row-name">{t('Nombre del dispositivo')}</span>
          <span className="settings-row-description">{t('Aparece en el historial de versiones y en las copias de conflicto.')}</span>
        </div>
        <TextField
          label={t('Nombre del dispositivo')}
          hideLabel
          value={deviceName}
          error={deviceError}
          onChange={(value) => {
            setDeviceName(value);
            setDeviceError(null);
          }}
          onSubmit={saveDeviceName}
          onCancel={saveDeviceName}
        />
      </div>

      <div className="settings-actions">
        <Button variant="secondary" icon="refresh-cw" onClick={() => void p.host.syncNow()}>
          {t('Sincronizar ahora')}
        </Button>
        {p.onOpenSync !== undefined ? (
          <Button variant="secondary" icon="activity" onClick={() => p.onOpenSync?.()}>
            {t('Ver estado y registro')}
          </Button>
        ) : null}
      </div>

      {p.sync.blockedDeletes.length > 0 ? (
        <div className="notice notice-warning" role="status">
          <h3 className="notice-title">
            {t('Se han frenado {count} borrados', { count: p.sync.blockedDeletes.length })}
          </h3>
          <p>
            {t(
              'La sincronización ha detenido un borrado de muchos ficheros a la vez por si fuera un error. Revisa la lista y confirma si quieres borrarlos también en el servidor.',
            )}
          </p>
          <ul className="blocked-list">
            {p.sync.blockedDeletes.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
          <Button variant="danger" onClick={() => p.host.confirmDeletes()}>
            {t('Borrar en el servidor')}
          </Button>
        </div>
      ) : null}

      {conflict !== null ? (
        <VaultNameConflictDialog
          name={p.vault.name}
          files={conflict.remote.files}
          taken={conflict.taken}
          onMerge={mergeExisting}
          onUploadAs={uploadWithNewName}
          onDeleteAndUpload={deleteAndUpload}
          onClose={() => setConflict(null)}
        />
      ) : null}
    </section>
  );
}

function formatCycle(lastCycleAt: number | null): string {
  if (lastCycleAt === null) return t('todavía sin ciclos');
  return new Date(lastCycleAt).toLocaleString(locale(), {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}
