// IPC, vaults y servidor del módulo de Codice. Sin `electron` en valores: recibe los
// puertos (ipcMain, dialog, shell) y el `AppContext` del anfitrión.

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';
import type { SyncTransport } from '@codice/core';
import {
  HttpTransport,
  VaultUnavailableError,
  createVault as createRemoteVaultOnServer,
  deleteVault as deleteRemoteVaultOnServer,
  listVaults as listRemoteVaultsOnServer,
} from '@codice/core';
import { NodeVaultFs } from '@codice/core/node';
import type { RemoteVaultInfo, ServerCheck, ServerInfo, VaultEvent, VaultRef } from '../../app/src/platform.ts';
import { errorResult, serializeError } from './ipc-errors.ts';
import type { SerializedVaultEvent, VaultListEntries } from './ipc.ts';
import {
  asRemoteVault,
  asSettings,
  asString,
  asStringArray,
  asUint8Array,
  asVaultRef,
  assertVaultName,
  invalid,
  isExternalUrl,
} from './ipc-validate.ts';
import { clearSyncState, linkChanged, readLink, readPreviousLink, writeLink } from './host/link.ts';
import type { SettingsStore } from './host/settings-store.ts';
import { FOLDER_UNAVAILABLE, VaultSession } from './host/vault-session.ts';
import type { AppContext } from './suite-contract.ts';
import type { CodicePorts } from './module-ports.ts';
import { registerNotionIpc } from './host/import-notion-ipc.ts';
import { registerPdfIpc } from './host/pdf-export.ts';
import { t } from './i18n/index.ts';

/** Tiempo máximo para comprobar un servidor, en ms. */
const SERVER_CHECK_TIMEOUT_MS = 8000;
/** Prefijo de la API del servidor. */
const API_SUFFIX = '/api/v1';

/** Estado que el módulo comparte con sus manejadores de IPC. */
export interface CodiceState {
  readonly settingsStore: SettingsStore;
  readonly sessions: Map<string, VaultSession>;
  readonly vaultRefs: Map<string, VaultRef>;
  readonly knownFolders: Set<string>;
  /** Aperturas en curso por localId: evita abrir dos veces el mismo vault a la vez. */
  readonly openingVaults: Map<string, Promise<void>>;
}

/** Avisos del módulo cuando cambian los vaults o llega un evento suyo (para la insignia). */
export interface CodiceHooks {
  onVaultEvent?(localId: string, event: VaultEvent): void;
  onVaultsChanged?(): void;
}

type IpcHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
type Handle = (channel: string, handler: IpcHandler) => void;

/** Normaliza la URL del servidor; null si no es https o http://127.0.0.1. */
function normalizeServerUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) return null;
  return `${url.protocol}//${url.host}`;
}

function asServerInfo(value: unknown): ServerInfo | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.user !== 'string' || typeof record.device !== 'string') return null;
  if (record.mode !== 'tsnet' && record.mode !== 'dev') return null;
  return { user: record.user, device: record.device, mode: record.mode };
}

async function checkServer(raw: string, device: string): Promise<ServerCheck> {
  const baseUrl = normalizeServerUrl(raw);
  if (baseUrl === null) return { ok: false, reason: 'invalid-url' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}${API_SUFFIX}/whoami`, {
      headers: { 'X-Codice-Device': device },
      signal: controller.signal,
    });
    if (res.status === 403) return { ok: false, reason: 'forbidden' };
    if (!res.ok) return { ok: false, reason: 'not-codice' };
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { ok: false, reason: 'not-codice' };
    }
    const info = asServerInfo(body);
    return info === null ? { ok: false, reason: 'not-codice' } : { ok: true, info };
  } catch (error) {
    console.error('No se pudo comprobar el servidor:', error);
    return { ok: false, reason: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

function serializeVaultEvent(event: VaultEvent): SerializedVaultEvent {
  return event.type === 'error' ? { type: 'error', error: serializeError(event.error) } : event;
}

function requireSession(state: CodiceState, localId: string): VaultSession {
  const session = state.sessions.get(localId);
  if (session === undefined) throw new Error(t('No hay ningún vault abierto con identificador «{id}».', { id: localId }));
  return session;
}

async function transportFor(ref: VaultRef, serverUrl: string, deviceName: string): Promise<SyncTransport | null> {
  if (ref.folder === null) return null;
  const link = await readLink(ref.folder);
  if (link === null) return null;
  return new HttpTransport({ baseUrl: `${serverUrl}${API_SUFFIX}`, vault: link.vaultId, device: deviceName });
}

/** La carpeta debe estar en la lista del main; `settings:save` no amplía esa lista. */
function assertKnownFolder(state: CodiceState, folder: string, channel: string): void {
  if (state.knownFolders.has(folder)) return;
  invalid(channel, t('la carpeta no es un vault conocido ni se ha elegido en esta sesión'));
}

/** Abre una sesión de vault: valida la carpeta, prepara el transporte y arranca el motor. */
async function openVaultSession(
  state: CodiceState,
  ref: VaultRef,
  ctx: AppContext,
  hooks: CodiceHooks,
): Promise<void> {
  const folder = ref.folder;
  if (folder === null || folder === '') invalid('vault:open', t('el vault no tiene carpeta en este dispositivo'));
  assertKnownFolder(state, folder, 'vault:open');
  if (!(await new NodeVaultFs(folder).isAvailable())) {
    throw new VaultUnavailableError(t(FOLDER_UNAVAILABLE));
  }
  const settings = await state.settingsStore.load();
  const linkTransport = await transportFor(ref, settings.serverUrl, settings.deviceName);
  let remoteFiles: number | null = null;
  if (linkTransport !== null && !existsSync(join(folder, '.codice', 'local', 'index.json'))) {
    try {
      const vaults = await listRemoteVaultsOnServer({
        baseUrl: `${settings.serverUrl}${API_SUFFIX}`,
        device: settings.deviceName,
      });
      const link = await readLink(folder);
      remoteFiles = vaults.find((vault) => vault.name === link?.vaultId)?.files ?? null;
    } catch (error) {
      console.error('No se pudo consultar el catálogo remoto al abrir el vault:', error);
      remoteFiles = null;
    }
  }
  const session = await VaultSession.open({
    ref,
    deviceName: settings.deviceName,
    transport: linkTransport,
    remoteFiles,
    // La escucha se registra antes de engine.start(): no se pierde el primer ciclo.
    onEvent: (event) => {
      ctx.webContents()?.send('vault:event', { localId: ref.localId, event: serializeVaultEvent(event) });
      hooks.onVaultEvent?.(ref.localId, event);
    },
  });
  state.sessions.set(ref.localId, session);
  state.vaultRefs.set(ref.localId, ref);
}

/** Envuelve el handler: valida el remitente y devuelve los fallos serializados. */
function createHandle(ports: CodicePorts, ctx: AppContext, channels: string[]): Handle {
  return (channel, handler) => {
    ports.ipcMain.handle(channel, async (event, ...args) => {
      try {
        const webContents = ctx.webContents();
        if (webContents === null || event.sender !== webContents) {
          throw new Error('Petición IPC rechazada: no procede de la ventana principal.');
        }
        return await handler(event as IpcMainInvokeEvent, ...args);
      } catch (error) {
        console.error(`El canal IPC «${channel}» falló:`, error);
        return errorResult(error);
      }
    });
    channels.push(channel);
  };
}

function registerSettingsIpc(state: CodiceState, handle: Handle): void {
  handle('settings:load', () => state.settingsStore.load());
  handle('settings:save', async (_event, rawSettings) => {
    await state.settingsStore.save(asSettings(rawSettings, 'settings:save'));
  });
}

function registerVaultIpc(state: CodiceState, handle: Handle, ctx: AppContext, hooks: CodiceHooks): void {
  handle('vault:open', async (_event, rawRef) => {
    const ref = asVaultRef(rawRef, 'vault:open');
    const opened = state.sessions.get(ref.localId);
    if (opened !== undefined) {
      // Ya estaba abierto: pasa a ser el último, que es el vault activo.
      state.sessions.delete(ref.localId);
      state.sessions.set(ref.localId, opened);
      hooks.onVaultsChanged?.();
      return;
    }
    // Reserva antes de abrir: una segunda invocación concurrente espera a la primera.
    const inFlight = state.openingVaults.get(ref.localId);
    if (inFlight !== undefined) {
      await inFlight;
      return;
    }
    const opening = openVaultSession(state, ref, ctx, hooks);
    state.openingVaults.set(ref.localId, opening.catch(() => {}));
    try {
      await opening;
      hooks.onVaultsChanged?.();
    } finally {
      state.openingVaults.delete(ref.localId);
    }
  });

  handle('vault:close', async (_event, rawLocalId) => {
    const localId = asString(rawLocalId, 'vault:close', 'localId');
    const session = state.sessions.get(localId);
    if (session === undefined) return;
    state.sessions.delete(localId);
    state.vaultRefs.delete(localId);
    await session.close();
    hooks.onVaultsChanged?.();
  });

  handle('vault:list', async (_event, rawLocalId) => {
    const localId = asString(rawLocalId, 'vault:list', 'localId');
    const entries: VaultListEntries = [...(await requireSession(state, localId).list())];
    return entries;
  });
  handle('vault:stat', (_event, rawLocalId, rawPath) =>
    requireSession(state, asString(rawLocalId, 'vault:stat', 'localId')).stat(
      asString(rawPath, 'vault:stat', 'path'),
    ),
  );
  handle('vault:read', (_event, rawLocalId, rawPath) =>
    requireSession(state, asString(rawLocalId, 'vault:read', 'localId')).read(
      asString(rawPath, 'vault:read', 'path'),
    ),
  );
  handle('vault:write', (_event, rawLocalId, rawPath, rawData) =>
    requireSession(state, asString(rawLocalId, 'vault:write', 'localId')).write(
      asString(rawPath, 'vault:write', 'path'),
      asUint8Array(rawData, 'vault:write', 'data'),
    ),
  );
  handle('vault:move', (_event, rawLocalId, rawFrom, rawTo) =>
    requireSession(state, asString(rawLocalId, 'vault:move', 'localId')).move(
      asString(rawFrom, 'vault:move', 'from'),
      asString(rawTo, 'vault:move', 'to'),
    ),
  );
  handle('vault:trash', (_event, rawLocalId, rawPath) =>
    requireSession(state, asString(rawLocalId, 'vault:trash', 'localId')).trash(
      asString(rawPath, 'vault:trash', 'path'),
    ),
  );
  handle('vault:notify', (_event, rawLocalId, rawPath) => {
    const localId = asString(rawLocalId, 'vault:notify', 'localId');
    const path = rawPath === undefined ? undefined : asString(rawPath, 'vault:notify', 'path');
    requireSession(state, localId).notifyLocalChange(path);
  });
  handle('vault:status', (_event, rawLocalId) =>
    requireSession(state, asString(rawLocalId, 'vault:status', 'localId')).syncStatus,
  );
  handle('vault:pending', (_event, rawLocalId) =>
    requireSession(state, asString(rawLocalId, 'vault:pending', 'localId')).pendingCount(),
  );
  handle('vault:sync-now', (_event, rawLocalId) =>
    requireSession(state, asString(rawLocalId, 'vault:sync-now', 'localId')).syncNow(),
  );
  handle('vault:confirm-deletes', (_event, rawLocalId) => {
    requireSession(state, asString(rawLocalId, 'vault:confirm-deletes', 'localId')).confirmDeletes();
  });
  handle('vault:versions', (_event, rawLocalId, rawPath) =>
    requireSession(state, asString(rawLocalId, 'vault:versions', 'localId')).listVersions(
      asString(rawPath, 'vault:versions', 'path'),
    ),
  );
  handle('vault:read-version', (_event, rawLocalId, rawHash) =>
    requireSession(state, asString(rawLocalId, 'vault:read-version', 'localId')).readVersion(
      asString(rawHash, 'vault:read-version', 'hash'),
    ),
  );
  handle('vault:sync-log', (_event, rawLocalId) =>
    requireSession(state, asString(rawLocalId, 'vault:sync-log', 'localId')).syncLog(),
  );
  handle('vault:sync-files', (_event, rawLocalId) =>
    requireSession(state, asString(rawLocalId, 'vault:sync-files', 'localId')).syncFiles(),
  );

  handle('vault:link', async (_event, rawRef, rawRemote) => {
    const ref = rawRef === null ? null : asVaultRef(rawRef, 'vault:link');
    if (ref === null || ref.folder === null) {
      throw new Error(t('Este dispositivo no puede vincular un vault sin carpeta.'));
    }
    assertKnownFolder(state, ref.folder, 'vault:link');
    const remote = asRemoteVault(rawRemote, 'vault:link');
    const settings = await state.settingsStore.load();
    const nextLink = { serverUrl: settings.serverUrl, vaultId: remote.id, vaultName: remote.name };
    // Enlazar a otro servidor/vault invalida el estado local anterior (índice y registro);
    // se borra antes de escribir el enlace.
    const previous = await readPreviousLink(ref.folder);
    if (linkChanged(previous, nextLink)) {
      const session = state.sessions.get(ref.localId);
      if (session !== undefined) {
        state.sessions.delete(ref.localId);
        state.vaultRefs.delete(ref.localId);
        await session.close();
      }
      await clearSyncState(ref.folder);
    }
    await writeLink(ref.folder, nextLink);
    hooks.onVaultsChanged?.();
    return { ...ref, remoteVaultId: remote.id } satisfies VaultRef;
  });

  handle('vault:forget', async (_event, rawLocalId) => {
    const localId = asString(rawLocalId, 'vault:forget', 'localId');
    const session = state.sessions.get(localId);
    state.sessions.delete(localId);
    state.vaultRefs.delete(localId);
    if (session !== undefined) await session.close();
    hooks.onVaultsChanged?.();
  });
}

function registerDialogIpc(state: CodiceState, handle: Handle, ctx: AppContext, ports: CodicePorts): void {
  handle('dialog:pick-folder', async () => {
    const result = await ports.dialog.showOpenDialog(ctx.window() ?? undefined, {
      properties: ['openDirectory', 'createDirectory'],
    });
    const folder = result.filePaths[0];
    if (result.canceled || folder === undefined) return null;
    state.knownFolders.add(folder);
    return { localId: randomUUID(), name: basename(folder), folder, remoteVaultId: null } satisfies VaultRef;
  });

  handle('dialog:pick-file', async (_event, rawExtensions) => {
    const extensions = asStringArray(rawExtensions, 'dialog:pick-file', 'extensions');
    const filters = extensions.length > 0 ? [{ name: t('Archivos permitidos'), extensions }] : [];
    const result = await ports.dialog.showOpenDialog(ctx.window() ?? undefined, {
      properties: ['openFile'],
      filters,
    });
    const file = result.filePaths[0];
    if (result.canceled || file === undefined) return null;
    return { name: basename(file), data: new Uint8Array(await readFile(file)) };
  });

  handle('vault:create', async (_event, rawParentFolder, rawName) => {
    const parentFolder = asString(rawParentFolder, 'vault:create', 'parentFolder');
    const name = asString(rawName, 'vault:create', 'name');
    assertVaultName(name, 'vault:create');
    assertKnownFolder(state, parentFolder, 'vault:create');
    const folder = resolve(parentFolder, name);
    if (existsSync(folder)) {
      throw new Error(
        t('Ya existe una carpeta «{name}» en {parentFolder}. Elige otro nombre o ábrela con «Abrir una carpeta como vault».', {
          name,
          parentFolder,
        }),
      );
    }
    await mkdir(folder, { recursive: true });
    state.knownFolders.add(folder);
    return { localId: randomUUID(), name, folder, remoteVaultId: null } satisfies VaultRef;
  });
}

function registerServerIpc(state: CodiceState, handle: Handle): void {
  handle('server:check', async (_event, rawUrl) =>
    checkServer(asString(rawUrl, 'server:check', 'url'), (await state.settingsStore.load()).deviceName),
  );

  handle('remote:list', async () => {
    const settings = await state.settingsStore.load();
    const vaults = await listRemoteVaultsOnServer({
      baseUrl: `${settings.serverUrl}${API_SUFFIX}`,
      device: settings.deviceName,
    });
    return vaults.map((vault): RemoteVaultInfo => ({ id: vault.name, name: vault.name, files: vault.files }));
  });

  handle('remote:create', async (_event, rawName) => {
    const name = asString(rawName, 'remote:create', 'name');
    const settings = await state.settingsStore.load();
    const vault = await createRemoteVaultOnServer(
      { baseUrl: `${settings.serverUrl}${API_SUFFIX}`, device: settings.deviceName },
      name,
    );
    return { id: vault.name, name: vault.name, files: vault.files } satisfies RemoteVaultInfo;
  });

  handle('remote:delete', async (_event, rawName) => {
    const name = asString(rawName, 'remote:delete', 'name');
    assertVaultName(name, 'remote:delete');
    const settings = await state.settingsStore.load();
    await deleteRemoteVaultOnServer(
      { baseUrl: `${settings.serverUrl}${API_SUFFIX}`, device: settings.deviceName },
      name,
    );
  });
}

function registerShellIpc(state: CodiceState, handle: Handle, ports: CodicePorts): void {
  handle('shell:reveal', (_event, rawLocalId, rawPath) => {
    const localId = asString(rawLocalId, 'shell:reveal', 'localId');
    const path = asString(rawPath, 'shell:reveal', 'path');
    const session = state.sessions.get(localId);
    const target = session?.resolveResource(path) ?? state.vaultRefs.get(localId)?.folder ?? null;
    if (target === null) throw new Error(t('No se puede mostrar la ruta: el vault no está disponible.'));
    ports.shell.showItemInFolder(resolve(target));
  });

  handle('shell:open-external', async (_event, rawUrl) => {
    const url = asString(rawUrl, 'shell:open-external', 'url');
    if (!isExternalUrl(url)) throw new Error(t('No se puede abrir la URL «{url}»: solo http, https o mailto.', { url }));
    await ports.shell.openExternal(url);
  });
}

function registerWindowIpc(handle: Handle, ctx: AppContext): void {
  handle('window:minimize', () => ctx.windowAction('minimize'));
  handle('window:toggle-maximize', () => ctx.windowAction('maximize'));
  handle('window:close', () => ctx.windowAction('close'));
  handle('window:maximized', () => ctx.window()?.isMaximized() ?? false);
}

/** Registra todos los canales IPC. Devuelve la limpieza, idempotente y tolerante a fallos. */
export function registerIpc(state: CodiceState, ports: CodicePorts, ctx: AppContext, hooks: CodiceHooks): () => void {
  const channels: string[] = [];
  const handle = createHandle(ports, ctx, channels);
  let cleaned = false;
  let cancelImport = (): void => {};
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    cancelImport();
    for (const channel of channels.splice(0)) {
      try {
        ports.ipcMain.removeHandler(channel);
      } catch (error) {
        console.error(`No se pudo quitar el manejador IPC «${channel}»:`, error);
      }
    }
  };
  try {
    registerSettingsIpc(state, handle);
    registerVaultIpc(state, handle, ctx, hooks);
    registerDialogIpc(state, handle, ctx, ports);
    registerServerIpc(state, handle);
    registerShellIpc(state, handle, ports);
    registerWindowIpc(handle, ctx);
    cancelImport = registerNotionIpc(handle, ctx, ports.dialog, (localId) => {
      const session = requireSession(state, localId);
      return {
        folder: state.vaultRefs.get(localId)?.folder ?? null,
        notifyLocalChange: () => session.notifyLocalChange(),
      };
    });
    registerPdfIpc(handle, ctx, ports.shell, () => {
      if (ports.pdf === undefined) throw new Error('Faltan los puertos de PDF del anfitrión.');
      return ports.pdf;
    });
  } catch (error) {
    // Un fallo a medias no debe dejar canales ocupados para el siguiente arranque.
    cleanup();
    throw error;
  }
  return cleanup;
}
