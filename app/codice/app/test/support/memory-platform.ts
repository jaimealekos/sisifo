// Platform en memoria para las pruebas de ui-shell.
// Se apoya en MemoryHost (memory-host.ts) sobre MemoryVaultFs de core.

import { VaultUnavailableError } from '@codice/core';
import type {
  DeviceSettings,
  PickedFile,
  Platform,
  RemoteVaultInfo,
  ServerCheck,
  VaultEvent,
  VaultHost,
  VaultRef,
} from '../../src/platform.ts';
import { MemoryHost } from './memory-host.ts';

export interface MemoryVault {
  ref: VaultRef;
  files?: Record<string, string | Uint8Array>;
}

export interface MemoryPlatformOptions {
  settings?: Partial<DeviceSettings>;
  vaults?: MemoryVault[];
  /** localId de vaults cuyo openVault lanza VaultUnavailableError. */
  failOpen?: string[];
  kind?: 'desktop' | 'pwa';
  appVersion?: string;
  pickedFiles?: PickedFile[];
  /** Retardo de cada read del host, para probar cargas lentas. */
  readDelayMs?: number;
}

export interface MemoryPlatform extends Platform {
  readonly settings: DeviceSettings;
  readonly hosts: Map<string, MemoryHost>;
  setSettings(settings: DeviceSettings): void;
  emit(localId: string, event: VaultEvent): void;
  quit(): Promise<void>;
  /** Hace que el openVault de ese vault deje de fallar (la carpeta vuelve a estar disponible). */
  recover(localId: string): void;
}

export const DEFAULT_TEST_SETTINGS: DeviceSettings = {
  deviceName: 'Prueba',
  serverUrl: '',
  colorMode: 'dark',
  defaultView: 'edit',
  zoom: 100,
  readableLineLength: true,
  spellcheck: false,
  recentVaults: [],
  reopenLastVault: true,
};

/** Crea un ref de vault sencillo. */
export function testVaultRef(localId: string, name: string, folder: string | null = null): VaultRef {
  return { localId, name, folder, remoteVaultId: null };
}

/** MemoryHost con retardo en cada lectura, para probar cargas lentas. */
class DelayedHost extends MemoryHost {
  private readonly delay: number;

  constructor(files: Record<string, string | Uint8Array>, ref: VaultRef, delay: number) {
    super(files, ref);
    this.delay = delay;
  }

  override async read(path: string): Promise<Uint8Array> {
    await new Promise((resolve) => setTimeout(resolve, this.delay));
    return super.read(path);
  }
}

export function createMemoryPlatform(options: MemoryPlatformOptions = {}): MemoryPlatform {
  const vaults = options.vaults ?? [];
  const failOpen = new Set(options.failOpen ?? []);
  const hosts = new Map<string, MemoryHost>();
  const picked = [...(options.pickedFiles ?? [])];
  const quitListeners = new Set<() => Promise<void>>();
  const revealCalls: { path: string }[] = [];
  const externalCalls: string[] = [];

  const recent = options.settings?.recentVaults ?? vaults.map((vault) => vault.ref);
  let settings: DeviceSettings = { ...DEFAULT_TEST_SETTINGS, ...options.settings, recentVaults: recent };

  const platform: MemoryPlatform = {
    kind: options.kind ?? 'desktop',
    appVersion: options.appVersion ?? '0.1.0-test',
    get settings() {
      return settings;
    },
    hosts,
    setSettings(next: DeviceSettings) {
      settings = next;
    },
    async loadSettings() {
      return settings;
    },
    async saveSettings(next: DeviceSettings) {
      settings = next;
    },
    async openVault(target: VaultRef) {
      if (failOpen.has(target.localId)) {
        throw new VaultUnavailableError(`No existe la carpeta ${target.folder ?? target.name}`);
      }
      const existing = hosts.get(target.localId);
      if (existing !== undefined) return existing;
      const vault = vaults.find((entry) => entry.ref.localId === target.localId);
      const delay = options.readDelayMs ?? 0;
      const host = delay > 0 ? new DelayedHost(vault?.files ?? {}, target, delay) : new MemoryHost(vault?.files ?? {}, target);
      hosts.set(target.localId, host);
      return host;
    },
    async pickFolder() {
      return null;
    },
    async createVault(parentFolder: string, name: string) {
      return { localId: `nuevo-${name}`, name, folder: `${parentFolder}/${name}`, remoteVaultId: null };
    },
    async checkServer(): Promise<ServerCheck> {
      return { ok: true, info: { user: 'dev', device: 'dev', mode: 'dev' } };
    },
    async listRemoteVaults(): Promise<RemoteVaultInfo[]> {
      return [];
    },
    async createRemoteVault(name: string) {
      return { id: name, name, files: 0 };
    },
    async deleteRemoteVault(_name: string) {},
    async linkVault(ref: VaultRef | null, remote: RemoteVaultInfo) {
      if (ref !== null) return { ...ref, remoteVaultId: remote.id };
      return { localId: `remoto-${remote.id}`, name: remote.name, folder: null, remoteVaultId: remote.id };
    },
    async forgetVault(localId: string) {
      settings = { ...settings, recentVaults: settings.recentVaults.filter((vault) => vault.localId !== localId) };
    },
    async pickFile(): Promise<PickedFile | null> {
      return picked.shift() ?? null;
    },
    async revealInSystem(_vault: VaultHost, path: string) {
      revealCalls.push({ path });
    },
    async openExternal(url: string) {
      externalCalls.push(url);
    },
    onBeforeQuit(listener: () => Promise<void>) {
      quitListeners.add(listener);
      return () => quitListeners.delete(listener);
    },
    emit(localId: string, event: VaultEvent) {
      hosts.get(localId)?.emit(event);
    },
    async quit() {
      for (const listener of [...quitListeners]) await listener();
    },
    recover(localId: string) {
      failOpen.delete(localId);
    },
  };

  return platform;
}
