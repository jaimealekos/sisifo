// Canales IPC compartidos entre el proceso principal, el preload y el renderer.
// El preload solo expone los de `INVOKE_CHANNELS` y `EVENT_CHANNELS`.

import type { FileStat } from '@codice/core';
import type { VaultEvent } from '../../app/src/platform.ts';

/** Canales renderer → main, con respuesta. */
export const INVOKE_CHANNELS = [
  'settings:load',
  'settings:save',
  'vault:open',
  'vault:close',
  'vault:list',
  'vault:stat',
  'vault:read',
  'vault:write',
  'vault:move',
  'vault:trash',
  'vault:notify',
  'vault:status',
  'vault:pending',
  'vault:sync-now',
  'vault:confirm-deletes',
  'vault:versions',
  'vault:read-version',
  'vault:sync-log',
  'vault:sync-files',
  'dialog:pick-folder',
  'dialog:pick-file',
  'vault:create',
  'server:check',
  'remote:list',
  'remote:create',
  'remote:delete',
  'vault:link',
  'vault:forget',
  'vault:import-notion',
  'vault:import-cancel',
  'note:export-pdf-path',
  'note:export-pdf',
  'note:reveal-pdf',
  'shell:reveal',
  'shell:open-external',
  'window:minimize',
  'window:toggle-maximize',
  'window:close',
  'window:maximized',
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

/** Canales main → renderer, por eventos. */
export const EVENT_CHANNELS = [
  'vault:event',
  'vault:import-progress',
  'window:maximized',
  'app:before-quit',
  'app:open-note',
] as const;

export type EventChannel = (typeof EVENT_CHANNELS)[number];

/** Error listo para cruzar el IPC (el clonado estructurado no conserva las subclases). */
export interface SerializedError {
  name: string;
  message: string;
  /** Solo en InvalidPathError y FileNotFoundError, para reconstruir la clase. */
  path?: string;
  /** Solo en InvalidPathError. */
  reason?: string;
  /** Solo en VaultUnavailableError. */
  detail?: string;
}

/** Evento de vault con el error ya serializado. */
export type SerializedVaultEvent =
  | Exclude<VaultEvent, { type: 'error' }>
  | { type: 'error'; error: SerializedError };

/** Sobre de un evento de vault: indica a qué sesión pertenece. */
export interface VaultEventEnvelope {
  localId: string;
  event: SerializedVaultEvent;
}

/** `vault:list` cruza el IPC como entradas planas: contextBridge no admite `Map`. */
export type VaultListEntries = Array<[string, FileStat]>;
