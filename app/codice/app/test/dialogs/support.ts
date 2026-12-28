// Dobles de prueba para los diálogos (sin red). Solo para `test/dialogs/*.test.tsx`.
import type {
  DeviceSettings,
  Platform,
  RemoteVaultInfo,
  ServerCheck,
  VaultEvent,
  VaultHost,
  VaultRef,
} from '../../src/platform.ts';
import type { FileVersion } from '@codice/core';

export const REF: VaultRef = {
  localId: 'local-1',
  name: 'Cuaderno',
  folder: 'F:/notas/Cuaderno',
  remoteVaultId: null,
};

export function makeSettings(over: Partial<DeviceSettings> = {}): DeviceSettings {
  return {
    deviceName: 'EQUIPO',
    serverUrl: '',
    colorMode: 'dark',
    defaultView: 'edit',
    zoom: 100,
    readableLineLength: true,
    spellcheck: true,
    recentVaults: [],
    reopenLastVault: true,
    ...over,
  };
}

export function makePlatform(over: Partial<Platform> = {}): Platform {
  return {
    kind: 'desktop',
    appVersion: '0.1.0',
    loadSettings: async () => makeSettings(),
    saveSettings: async () => {},
    openVault: async () => makeHost(),
    pickFolder: async () => REF,
    createVault: async () => REF,
    checkServer: async (): Promise<ServerCheck> => ({ ok: true, info: { user: 'usuario', device: 'equipo', mode: 'tsnet' } }),
    listRemoteVaults: async (): Promise<RemoteVaultInfo[]> => [],
    createRemoteVault: async (name: string) => ({ id: name, name, files: 0 }),
    deleteRemoteVault: async () => {},
    linkVault: async () => REF,
    forgetVault: async () => {},
    pickFile: async () => null,
    openExternal: async () => {},
    onBeforeQuit: () => () => {},
    ...over,
  };
}

export function makeHost(over: Partial<VaultHost> = {}): VaultHost {
  return {
    ref: REF,
    list: async () => new Map(),
    stat: async () => null,
    read: async () => new Uint8Array(),
    write: async () => ({ size: 0, mtime: 0 }),
    move: async () => ({ size: 0, mtime: 0 }),
    trash: async () => {},
    resourceUrl: () => '',
    notifyLocalChange: () => {},
    syncStatus: 'idle',
    pendingCount: async () => 0,
    syncNow: async () => ({ pulled: 0, pushed: 0, conflicts: 0, deletesBlocked: 0 }),
    confirmDeletes: () => {},
    listVersions: async () => [],
    readVersion: async () => new Uint8Array(),
    syncLog: async () => [],
    syncFiles: async () => [],
    on: () => () => {},
    close: async () => {},
    ...over,
  };
}

export function makeVersion(over: Partial<FileVersion> = {}): FileVersion {
  return {
    version: 1,
    path: 'nota.md',
    hash: 'h',
    size: 1,
    deleted: false,
    mtime: 0,
    device: 'EQUIPO',
    seq: 1,
    createdAt: 0,
    ...over,
  };
}

export function captureProgress(): { host: VaultHost; emit: (event: VaultEvent) => void; ready: () => boolean } {
  let listener: ((event: VaultEvent) => void) | null = null;
  const host = makeHost({
    on: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
  });
  return {
    host,
    emit: (event) => listener?.(event),
    ready: () => listener !== null,
  };
}
