// Servicios de Electron que necesita el módulo de Contactos. Se cargan de forma perezosa
// (tras el bloqueo) para que `module.ts` se pueda importar y probar sin Electron.

import { webcrypto } from 'node:crypto';
import type {
  BrowserWindow,
  OpenDialogOptions,
  SaveDialogOptions,
} from 'electron';
import type { HttpFn } from '@contactos/core';
import { createHostCrypto } from '@memento/desktop/host/file-crypto';
import { createHttpFn } from '@memento/desktop/host/http';
import type { HostCrypto, TextCrypto } from '@memento/desktop/host/secrets';
import { downloadPhoto } from './host/photos.ts';
import { t } from './i18n/index.ts';
import type { IpcMainLike } from './module-ipc.ts';

function vcfFilter(): Array<{ name: string; extensions: string[] }> {
  return [{ name: t('Contactos vCard'), extensions: ['vcf'] }];
}

/** Electron resumido a lo que el módulo necesita; permite doblarlo en las pruebas. */
export interface ModuleRuntime {
  ipcMain: IpcMainLike;
  http: HttpFn;
  crypto: HostCrypto;
  openExternal(url: string): Promise<void>;
  pickOpenVcf(parent: BrowserWindow | null): Promise<string | null>;
  pickSaveVcf(parent: BrowserWindow | null, defaultName: string): Promise<string | null>;
  now(): number;
  random(bytes: number): Uint8Array;
  fetchPhoto(url: string, signal: AbortSignal): Promise<{ type: string; bytes: Uint8Array }>;
}

/** Parte de `safeStorage` de Electron que usa el cifrado; permite doblarla en las pruebas. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/** Cifrado de Windows (DPAPI) a través de `safeStorage`. */
export function safeStorageCrypto(safeStorage: SafeStorageLike): TextCrypto {
  return {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, 'base64')),
  };
}

/** Carga Electron bajo demanda y devuelve sus servicios. */
export async function loadElectronRuntime(dataDir: string): Promise<ModuleRuntime> {
  const { dialog, ipcMain, safeStorage, shell } = await import('electron');
  const hostCrypto = await createHostCrypto(dataDir, safeStorageCrypto(safeStorage));
  const http = createHttpFn();
  return {
    ipcMain: ipcMain as unknown as IpcMainLike,
    http,
    crypto: hostCrypto,
    openExternal: (url) => shell.openExternal(url),
    pickOpenVcf: async (parent) => {
      const options: OpenDialogOptions = {
        title: t('Elegir vCard'),
        properties: ['openFile'],
        filters: vcfFilter(),
      };
      const result = parent === null
        ? await dialog.showOpenDialog(options)
        : await dialog.showOpenDialog(parent, options);
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    pickSaveVcf: async (parent, defaultName) => {
      const options: SaveDialogOptions = {
        title: t('Guardar contactos'),
        defaultPath: defaultName,
        filters: vcfFilter(),
      };
      const result = parent === null
        ? await dialog.showSaveDialog(options)
        : await dialog.showSaveDialog(parent, options);
      return result.canceled ? null : result.filePath ?? null;
    },
    now: () => Date.now(),
    random: (bytes) => webcrypto.getRandomValues(new Uint8Array(bytes)),
    fetchPhoto: downloadPhoto,
  };
}
