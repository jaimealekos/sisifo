// Platform de la PWA: ajustes en IndexedDB, vaults siempre vinculados al servidor
// y ficheros elegidos con el selector del navegador.

import { createVault as createRemoteVaultOnServer, deleteVault, listVaults } from '@codice/core';
import { clearIndex } from '@codice/core/browser';
import type {
  DeviceSettings,
  PickedFile,
  Platform,
  RemoteVaultInfo,
  ServerCheck,
  ServerInfo,
  VaultHost,
  VaultRef,
} from '@codice/app/platform';
import { clearJournal } from './journal-store.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { openPwaVault } from './vault-host.ts';

const SERVER_CHECK_TIMEOUT_MS = 8000;

/** Servidor válido: https:// o http:// a 127.0.0.1 (las mismas reglas que en escritorio). */
function isServerUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

function parseServerInfo(value: unknown): ServerInfo | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.user !== 'string' || typeof record.device !== 'string') return null;
  if (record.mode !== 'tsnet' && record.mode !== 'dev') return null;
  return { user: record.user, device: record.device, mode: record.mode };
}

/** GET <url>/api/v1/whoami con X-Codice-Device (el servidor lo exige); nunca lanza, el motivo del fallo va en el resultado. */
export async function checkServer(url: string, device: string, timeoutMs = SERVER_CHECK_TIMEOUT_MS): Promise<ServerCheck> {
  if (!isServerUrl(url)) return { ok: false, reason: 'invalid-url' };
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${url.replace(/\/+$/, '')}/api/v1/whoami`, {
      headers: { 'X-Codice-Device': device },
      signal: controller.signal,
    });
    if (response.status === 403) return { ok: false, reason: 'forbidden' };
    if (!response.ok) return { ok: false, reason: 'not-codice' };
    const info = parseServerInfo(await response.json());
    return info === null ? { ok: false, reason: 'not-codice' } : { ok: true, info };
  } catch {
    return { ok: false, reason: 'unreachable' };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** Selector de archivos creado al vuelo; null si se cancela. */
function pickFile(extensions: string[]): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (extensions.length > 0) input.accept = extensions.join(',');
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file === undefined) {
        resolve(null);
        return;
      }
      file.arrayBuffer().then(
        (buffer) => resolve({ name: file.name, data: new Uint8Array(buffer) }),
        () => resolve(null),
      );
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Crea el `Platform` de la PWA. Uno por proceso de interfaz. */
export function createPwaPlatform(): Platform {
  let settings: DeviceSettings | null = null;
  let openVaultHost: VaultHost | null = null;
  /** Servidor con el que se abrió o enlazó cada vault en esta sesión (para detectar reenlaces). */
  const linkedServers = new Map<string, string>();

  const currentSettings = async (): Promise<DeviceSettings> => {
    if (settings === null) settings = await loadSettings();
    return settings;
  };

  const remote = async (): Promise<{ baseUrl: string; device: string }> => {
    const current = await currentSettings();
    return { baseUrl: `${current.serverUrl}/api/v1`, device: current.deviceName };
  };

  const platform: Platform = {
    kind: 'pwa',
    loadSettings: () => currentSettings(),
    saveSettings: async (next) => {
      await saveSettings(next);
      settings = next;
    },
    openVault: async (ref) => {
      const current = await currentSettings();
      const host = await openPwaVault(ref, current);
      openVaultHost = host;
      linkedServers.set(ref.localId, current.serverUrl);
      const closeHost = host.close.bind(host);
      host.close = async () => {
        if (openVaultHost === host) openVaultHost = null;
        await closeHost();
      };
      return host;
    },
    pickFolder: async () => null,
    createVault: async (_parentFolder, name) => {
      const info = await platform.createRemoteVault(name);
      return platform.linkVault(null, info);
    },
    checkServer: async (url) => checkServer(url, (await currentSettings()).deviceName),
    listRemoteVaults: async () => {
      const vaults = await listVaults(await remote());
      return vaults.map((vault) => ({ id: vault.name, name: vault.name, files: vault.files }));
    },
    createRemoteVault: async (name) => {
      const info = await createRemoteVaultOnServer(await remote(), name);
      return { id: info.name, name: info.name, files: info.files };
    },
    deleteRemoteVault: async (name) => {
      await deleteVault(await remote(), name);
    },
    linkVault: async (ref, remoteVault) => {
      const current = await currentSettings();
      if (ref === null) {
        const localId = globalThis.crypto.randomUUID();
        linkedServers.set(localId, current.serverUrl);
        return { localId, name: remoteVault.name, folder: null, remoteVaultId: remoteVault.id };
      }
      // Otro servidor/vault invalida el estado local anterior: se cierra el host de ese
      // vault y se vacían índice y registro.
      const previousServer = linkedServers.get(ref.localId) ?? null;
      const changed =
        ref.remoteVaultId !== remoteVault.id ||
        (previousServer !== null && previousServer !== current.serverUrl);
      if (changed) {
        if (openVaultHost !== null && openVaultHost.ref.localId === ref.localId) await openVaultHost.close();
        await clearIndex(ref.localId);
        await clearJournal(ref.localId);
      }
      linkedServers.set(ref.localId, current.serverUrl);
      return { ...ref, name: remoteVault.name, remoteVaultId: remoteVault.id };
    },
    forgetVault: async (localId) => {
      const current = await currentSettings();
      const next = { ...current, recentVaults: current.recentVaults.filter((vault) => vault.localId !== localId) };
      await saveSettings(next);
      settings = next;
    },
    pickFile: (extensions) => pickFile(extensions),
    openExternal: async (url) => {
      globalThis.open(url, '_blank', 'noopener');
    },
    onBeforeQuit: (listener) => {
      const save = (): Promise<void> =>
        listener().catch((error) => {
          console.error('No se pudieron guardar los cambios antes de que la app quedara en segundo plano:', error);
        });
      // Al ocultarse, primero se guarda y después se sincroniza ya, sin esperar el debounce de subida:
      // iOS congela la app a los pocos segundos.
      // `hidden` evita repetir el guardado cuando `pagehide` sigue a `visibilitychange`.
      let hidden = false;
      const saveAndSync = (): void => {
        if (hidden) return;
        hidden = true;
        const host = openVaultHost;
        void save().then(() => {
          host?.syncNow().catch((error) => {
            console.warn('No se pudo sincronizar al ocultar la app:', error);
          });
        });
      };
      const onVisibility = (): void => {
        if (document.visibilityState === 'hidden') {
          saveAndSync();
        } else if (document.visibilityState === 'visible') {
          hidden = false;
          if (openVaultHost !== null) {
            const host = openVaultHost;
            void host.syncNow().catch((error) => {
              console.warn('No se pudo sincronizar al volver a la pantalla:', error);
            });
          }
        }
      };
      const onPageHide = (): void => {
        saveAndSync();
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onPageHide);
      return () => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', onPageHide);
      };
    },
    get appVersion(): string {
      return __APP_VERSION__;
    },
  };
  return platform;
}
