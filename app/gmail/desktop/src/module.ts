// Módulo de correo: lógica del proceso principal según `AppModule` (docs/contrato-suite.md).
// Toma el bloqueo, prepara una sesión por cuenta, gobierna sus invitadas `<webview>`, atiende
// el IPC `gmail:*` y resume los no leídos en la insignia del rail. No crea ventanas ni vistas.

import { existsSync } from 'node:fs';
import { rm, rmdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type {
  AccountInfo,
  ContentTheme,
  DownloadEvent,
  GmailCommand,
  GmailInit,
  ProviderInfo,
  WindowAction,
} from '@gmail/app/platform';
import { AccountRuntime } from './account-runtime.ts';
import type { GuestDownloadItem } from './account-runtime.ts';
import {
  MAX_ACCOUNTS,
  createAccount,
  legacyAccount,
  normalizeActiveAccount,
  normalizeLabel,
} from './accounts.ts';
import type { MailAccount } from './accounts.ts';
import { acquireAppLock } from './app-lock.ts';
import type { AppLock } from './app-lock.ts';
import { composeUrl, parseMailto } from './mailto.ts';
import { DownloadRegistry, uniqueDownloadPath } from './downloads.ts';
import {
  applySisifoTheme,
  isMailUrl,
  removeSisifoTheme,
  wireGuest,
} from './guest.ts';
import type { GuestLike, GuestThemeDeps } from './guest.ts';
import { loadElectronRuntime } from './module-electron.ts';
import type { GmailRuntime } from './module-electron.ts';
import { registerGmailIpc } from './module-ipc.ts';
import { isAllowedWebviewSrc, unreadStatus } from './policy.ts';
import { t } from './i18n/index.ts';
import { PROVIDERS, providerById } from './providers.ts';
import type { ProviderId } from './providers.ts';
import { SettingsStore, defaultSettings } from './settings.ts';
import type { GmailSettings, SettingsStoreOptions } from './settings.ts';
import type { AppContext, AppModule } from './suite-contract.ts';

const APP_NAME = 'Gmail';
const NO_STATUS = { badge: 'none', detail: '' } as const;

/** Mensaje de error de los enlaces que no se pueden abrir. */
function onlyWebLinks(): string {
  return t('Solo se abren enlaces http, https o mailto.');
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isWebLink(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:';
  } catch {
    return false;
  }
}

interface AppContentsLike {
  on(event: string, listener: (...args: any[]) => void): unknown;
  removeListener(event: string, listener: (...args: any[]) => void): unknown;
}

/** Construye el módulo con una carga de Electron inyectable (pruebas sin Electron). */
export function createGmailModuleWith(
  loadRuntime: () => Promise<GmailRuntime>,
  settingsOptions?: SettingsStoreOptions,
): AppModule {
  let ctx: AppContext | null = null;
  let lock: AppLock | null = null;
  let settingsStore: SettingsStore | null = null;
  let settings: GmailSettings = defaultSettings();
  let downloads = new DownloadRegistry();
  let nextDownloadId = 0;
  let detachIpc: (() => void) | null = null;
  let detachWeb: (() => void) | null = null;
  let detachTheme: (() => void) | null = null;
  let currentRuntime: GmailRuntime | null = null;
  let runtimes = new Map<string, AccountRuntime>();
  let lastEffectiveTheme: ContentTheme = 'google';
  let pendingCommand: GmailCommand | null = null;
  let rendererReady = false;
  let accountQueue: Promise<void> = Promise.resolve();

  function accountsList(): MailAccount[] {
    return settings.accounts ?? [];
  }

  /** Trae la app al frente y da la orden a su interfaz, o la guarda hasta que esté lista. */
  function order(command: GmailCommand): void {
    ctx?.showApp();
    if (!rendererReady) pendingCommand = command;
    else sendEvent('gmail:command', command);
  }

  /** Redacta en la cuenta activa; si su proveedor no lo permite, deja la dirección copiada. */
  function openMailto(target: string): void {
    const draft = parseMailto(target);
    if (draft === null) throw new Error(t('El enlace de correo no es válido.'));
    if (currentRuntime === null) throw new Error(t('El correo todavía no ha arrancado.'));
    const accounts = accountsList();
    const account = accounts.find(({ id }) => id === settings.activeAccount) ?? accounts[0];
    const url = account === undefined ? null : composeUrl(account.provider, draft);
    if (account !== undefined && url !== null) {
      order({ kind: 'compose-to', account: account.id, url });
      return;
    }
    if (draft.to === '') {
      order({ kind: 'notice', text: t('Este correo no admite enlaces para redactar: escribe el mensaje a mano.') });
      return;
    }
    currentRuntime.writeClipboardText(draft.to);
    order({ kind: 'notice', text: t('Dirección copiada: {address}. Pégala en un correo nuevo.', { address: draft.to }) });
  }

  /** Serializa las mutaciones de cuentas para que siempre partan de los ajustes vigentes. */
  function enqueueAccountOp<T>(operation: () => Promise<T>): Promise<T> {
    const run = accountQueue.then(operation, operation);
    accountQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function detachAll(): void {
    detachIpc?.();
    detachIpc = null;
    detachWeb?.();
    detachWeb = null;
    detachTheme?.();
    detachTheme = null;
    for (const rt of runtimes.values()) rt.dispose();
    runtimes = new Map();
    currentRuntime = null;
  }

  function sendEvent(channel: string, payload: unknown): void {
    ctx?.webContents()?.send(channel, payload);
  }

  /** Tema que se aplica de verdad: en modo claro, Gmail usa siempre el de Google. */
  function effectiveContentTheme(): ContentTheme {
    return currentRuntime?.isDarkMode() === true ? settings.contentTheme : 'google';
  }

  function themeDeps(rt: AccountRuntime): GuestThemeDeps {
    return {
      getContentTheme: effectiveContentTheme,
      getThemeCssKey: () => rt.themeCssKey,
      setThemeCssKey: (key) => {
        rt.themeCssKey = key;
      },
      sendThemeHint: (hint) => sendEvent('gmail:themeHint', { id: rt.account.id, compatible: hint.compatible }),
    };
  }

  /** Aplica la transición del tema efectivo a las invitadas de Gmail (solo si cambia). */
  function syncEffectiveTheme(): void {
    const next = effectiveContentTheme();
    const previous = lastEffectiveTheme;
    lastEffectiveTheme = next;
    if (previous === next) return;
    for (const rt of runtimes.values()) {
      if (rt.account.provider !== 'gmail') continue;
      const guest = rt.guest;
      if (guest === null) continue;
      if (next === 'sisifo') {
        if (isMailUrl(guest.getURL(), 'gmail')) applySisifoTheme(guest, themeDeps(rt));
      } else {
        removeSisifoTheme(guest, rt.themeCssKey, themeDeps(rt));
        guest.reload();
      }
    }
  }

  function accountInfo(account: MailAccount): AccountInfo {
    const provider = providerById(account.provider);
    return {
      id: account.id,
      provider: account.provider,
      providerName: provider.name,
      label: account.label,
      home: provider.home,
      compose: provider.compose,
      partition: account.partition,
    };
  }

  function accountInfos(): AccountInfo[] {
    return accountsList().map(accountInfo);
  }

  function providerInfos(): ProviderInfo[] {
    return PROVIDERS.map((provider) => ({
      id: provider.id,
      name: provider.name,
      description: t(provider.description),
      home: provider.home,
      compose: provider.compose,
    }));
  }

  function updateRailStatus(): void {
    let total = 0;
    for (const rt of runtimes.values()) total += Math.max(0, rt.unread ?? 0);
    ctx?.setStatus(total > 0 ? unreadStatus(total) : NO_STATUS);
  }

  function reportUnread(rt: AccountRuntime, count: number | null): void {
    rt.unread = count;
    sendEvent('gmail:unread', { id: rt.account.id, count: count ?? 0 });
    updateRailStatus();
  }

  function applyWillAttachWebview(
    event: { preventDefault(): void },
    webPreferences: Record<string, unknown>,
    params: { src?: string; partition?: string },
  ): void {
    const partition = params.partition ?? '';
    const account = accountsList().find((candidate) => candidate.partition === partition);
    if (account === undefined || !isAllowedWebviewSrc(params.src ?? '', account.provider)) {
      event.preventDefault();
      console.warn(`Gmail: se rechazó una invitada no permitida (${params.src ?? 'sin src'}).`);
      return;
    }
    delete webPreferences['preload'];
    delete webPreferences['preloadURL'];
    webPreferences['nodeIntegration'] = false;
    webPreferences['nodeIntegrationInSubFrames'] = false;
    webPreferences['contextIsolation'] = true;
    webPreferences['sandbox'] = true;
    webPreferences['webSecurity'] = true;
    // Sin freno en segundo plano: con la ventana oculta o en la bandeja, Chromium espaciaba
    // los temporizadores de Gmail (uno cada ~6 s) y su sincronización se quedaba atrás.
    webPreferences['backgroundThrottling'] = false;
  }

  function onDownload(runtime: GmailRuntime, item: GuestDownloadItem): void {
    const savePath = uniqueDownloadPath(runtime.downloadsDir, item.getFilename(), runtime.fileExists);
    item.setSavePath(savePath);
    const id = String(nextDownloadId);
    nextDownloadId += 1;
    const fileName = basename(savePath);
    sendEvent('gmail:download', { id, fileName, state: 'progressing' } satisfies DownloadEvent);
    item.on('done', (_event, state) => {
      if (state === 'completed') downloads.add(id, savePath);
      const download: DownloadEvent = {
        id,
        fileName,
        state: state as DownloadEvent['state'],
      };
      sendEvent('gmail:download', download);
    });
  }

  function prepareAccountRuntime(rt: AccountRuntime, runtime: GmailRuntime): void {
    const accountHost = {
      sessionFor: (partition: string) => runtime.sessionFor(partition),
      locked: () => ctx?.locked?.() === true,
    };
    rt.prepareSession(accountHost, (item) => onDownload(runtime, item));
  }

  function attachGuest(rt: AccountRuntime, guest: GuestLike): void {
    const runtime = currentRuntime;
    if (runtime === null) return;
    rt.clearGuest();
    const detachWire = wireGuest(guest, {
      provider: rt.account.provider,
      onUnread: (count) => reportUnread(rt, count),
      onNotificationClick: () => activateFromNotification(rt.account.id),
      onCycleAccount: (direction) => cycleActiveAccount(direction),
      openExternal: (url) => runtime.openExternal(url),
      writeClipboardText: (text) => runtime.writeClipboardText(text),
      popupMenu: (template, window) => runtime.popupMenu(template, window),
      getWindow: () => ctx?.window() ?? null,
      getZoomLevel: () => settings.zoomLevel,
      saveZoomLevel: (level) => {
        settings = { ...settings, zoomLevel: level };
        settingsStore?.scheduleSave(settings);
      },
      ...themeDeps(rt),
    });
    const onDestroyed = (): void => {
      if (rt.guest !== guest) return;
      rt.clearGuest();
    };
    guest.on('destroyed', onDestroyed);
    rt.attachGuest(guest, () => {
      guest.removeListener('destroyed', onDestroyed);
      detachWire();
    });
  }

  function handleDidAttach(guest: unknown): void {
    const attached = guest as GuestLike;
    let matched: AccountRuntime | null = null;
    for (const rt of runtimes.values()) {
      if (rt.session !== null && rt.session === attached.session) {
        matched = rt;
        break;
      }
    }
    if (matched === null) {
      console.warn(
        `Gmail: se registró una invitada de una sesión desconocida (${String(attached.session)}); no se engancha.`,
      );
      return;
    }
    attachGuest(matched, attached);
  }

  function activateFromNotification(id: string): void {
    if (!accountsList().some((account) => account.id === id)) return;
    ctx?.showApp();
    if (settings.activeAccount !== id) {
      settings = { ...settings, activeAccount: id };
      settingsStore?.scheduleSave(settings);
    }
    sendEvent('gmail:showAccount', id);
  }

  function cycleActiveAccount(direction: 1 | -1): void {
    const list = accountsList();
    if (list.length < 2) return;
    const currentIndex = list.findIndex((account) => account.id === settings.activeAccount);
    const next =
      currentIndex === -1
        ? list[direction > 0 ? 0 : list.length - 1]!
        : list[(currentIndex + direction + list.length) % list.length]!;
    if (next.id === settings.activeAccount) return;
    settings = { ...settings, activeAccount: next.id };
    settingsStore?.scheduleSave(settings);
    sendEvent('gmail:showAccount', next.id);
  }

  async function saveAndFlush(): Promise<void> {
    settingsStore?.scheduleSave(settings);
    await settingsStore?.flush();
  }

  /** Deshace un cambio de cuentas que no se pudo guardar, sin tocar los demás ajustes. */
  function restoreAccounts(accounts: MailAccount[], activeAccount: string | null): void {
    settings = { ...settings, accounts, activeAccount };
    settingsStore?.scheduleSave(settings);
  }

  /** Quita la carpeta de una instalación nueva fallida: si quedara, parecería una heredada. */
  async function discardNewDataDir(dir: string): Promise<void> {
    if (existsSync(join(dir, 'settings.json'))) return;
    try {
      await rm(join(dir, 'settings.json.tmp'), { force: true });
      await rmdir(dir);
    } catch (error) {
      console.warn(`Gmail: no se pudo quitar «${dir}» tras fallar la instalación: ${describe(error)}`);
    }
  }

  async function start(context: AppContext): Promise<void> {
    if (ctx !== null) return;
    // Antes de tomar el bloqueo (que crea la carpeta) se recuerda si los datos ya existían.
    const dataExisted = existsSync(context.dataDir);
    const acquired = await acquireAppLock(context.dataDir, context.embedded ? 'Sisifo' : APP_NAME);
    lock = acquired;
    try {
      ctx = context;
      settingsStore = new SettingsStore(join(context.dataDir, 'settings.json'), settingsOptions);
      if (!dataExisted) {
        // Instalación nueva: deja `accounts: []` explícito antes de cargar el runtime para que un
        // fallo posterior no se confunda con una instalación heredada en el siguiente arranque.
        settings = { ...defaultSettings(), accounts: [], activeAccount: null };
        settingsStore.scheduleSave(settings);
        await settingsStore.flush();
      } else {
        settings = await settingsStore.load();
        let list = settings.accounts;
        if (list === null) list = [legacyAccount()];
        const migrated = settings.accounts === null;
        const active = normalizeActiveAccount(settings.activeAccount, list);
        settings = { ...settings, accounts: list, activeAccount: active };
        if (migrated) {
          // Deja la lista explícita para no migrar de nuevo. Si falla, el correo arranca igual:
          // el siguiente arranque repetirá la misma migración.
          await saveAndFlush().catch((error: unknown) => {
            console.warn(`Gmail: no se pudo guardar la lista de cuentas al arrancar: ${describe(error)}`);
          });
        }
      }

      const activeRuntime = await loadRuntime();
      currentRuntime = activeRuntime;
      lastEffectiveTheme = effectiveContentTheme();
      detachTheme = activeRuntime.onThemeUpdated(syncEffectiveTheme);
      downloads = new DownloadRegistry();
      nextDownloadId = 0;
      runtimes = new Map();
      pendingCommand = null;
      rendererReady = false;
      accountQueue = Promise.resolve();
      for (const account of accountsList()) {
        const rt = new AccountRuntime(account);
        runtimes.set(account.id, rt);
        prepareAccountRuntime(rt, activeRuntime);
      }

      const contents = context.webContents() as unknown as AppContentsLike | null;
      if (contents !== null) {
        const willAttach = (
          event: { preventDefault(): void },
          webPreferences: Record<string, unknown>,
          params: { src?: string; partition?: string },
        ): void => applyWillAttachWebview(event, webPreferences, params);
        const didAttach = (_event: unknown, guest: unknown): void => handleDidAttach(guest);
        contents.on('will-attach-webview', willAttach);
        contents.on('did-attach-webview', didAttach);
        detachWeb = () => {
          contents.removeListener('will-attach-webview', willAttach);
          contents.removeListener('did-attach-webview', didAttach);
        };
      }

      detachIpc = registerGmailIpc({
        ipcMain: activeRuntime.ipcMain,
        api: {
          init: async (): Promise<GmailInit> => {
            rendererReady = true;
            const pending = pendingCommand;
            pendingCommand = null;
            if (pending !== null) sendEvent('gmail:command', pending);
            return {
              accounts: accountInfos(),
              activeAccount: settings.activeAccount,
              providers: providerInfos(),
              maxAccounts: MAX_ACCOUNTS,
              maximized: context.window()?.isMaximized() ?? false,
              contentTheme: settings.contentTheme,
            };
          },
          openExternal: async (url: string): Promise<void> => {
            if (!isWebLink(url)) throw new Error(onlyWebLinks());
            try {
              await activeRuntime.openExternal(url);
            } catch (error) {
              throw new Error(t('No se pudo abrir el enlace: {reason}', { reason: describe(error) }));
            }
          },
          clearSession: async (id: string): Promise<void> => {
            const rt = runtimes.get(id);
            if (rt === undefined) throw new Error(t('No existe la cuenta «{id}».', { id }));
            const session = rt.session ?? activeRuntime.sessionFor(rt.account.partition);
            await session.clearStorageData();
            await session.clearCache();
            rt.unread = null;
            sendEvent('gmail:unread', { id, count: 0 });
            updateRailStatus();
          },
          showDownload: async (id: string): Promise<void> => {
            const path = downloads.get(id);
            if (path === null) throw new Error(t('La descarga ya no está disponible.'));
            activeRuntime.showItemInFolder(path);
          },
          openDownload: async (id: string): Promise<void> => {
            const path = downloads.get(id);
            if (path === null) throw new Error(t('La descarga ya no está disponible.'));
            const reason = await activeRuntime.openPath(path);
            if (reason !== '') {
              throw new Error(t('No se pudo abrir «{name}»: {reason}', { name: basename(path), reason }));
            }
          },
          setContentTheme: async (theme: ContentTheme): Promise<void> => {
            settings = { ...settings, contentTheme: theme };
            settingsStore?.scheduleSave(settings);
            syncEffectiveTheme();
          },
          addAccount: async (provider: ProviderId) =>
            enqueueAccountOp(async () => {
              const existing = accountsList();
              if (existing.length >= MAX_ACCOUNTS) {
                throw new Error(t('No se pueden añadir más de {count} cuentas.', { count: MAX_ACCOUNTS }));
              }
              const account = createAccount(provider, existing);
              const rt = new AccountRuntime(account);
              try {
                prepareAccountRuntime(rt, activeRuntime);
              } catch (error) {
                rt.dispose();
                throw error;
              }
              const previousActive = settings.activeAccount;
              runtimes.set(account.id, rt);
              settings = {
                ...settings,
                accounts: [...existing, account],
                activeAccount: account.id,
              };
              try {
                await saveAndFlush();
              } catch (error) {
                // Solo se deshace el alta: el tema o el zoom pueden haber cambiado mientras tanto.
                restoreAccounts(
                  existing,
                  settings.activeAccount === account.id ? previousActive : settings.activeAccount,
                );
                runtimes.delete(account.id);
                rt.dispose();
                throw error;
              }
              return { accounts: accountInfos(), activeAccount: settings.activeAccount };
            }),
          removeAccount: async (id: string) =>
            enqueueAccountOp(async () => {
              const account = accountsList().find((candidate) => candidate.id === id);
              if (account === undefined) throw new Error(t('No existe la cuenta «{id}».', { id }));
              const rt = runtimes.get(id);
              const session = rt?.session ?? activeRuntime.sessionFor(account.partition);
              // Si borrar falla, la invitada sigue enganchada y la cuenta sigue en la lista.
              await session.clearStorageData();
              await session.clearCache();
              const previousAccounts = accountsList();
              const previousActive = settings.activeAccount;
              const previousGuest = rt?.guest ?? null;
              rt?.clearGuest();
              rt?.dispose();
              runtimes.delete(id);
              const remaining = accountsList().filter((candidate) => candidate.id !== id);
              let active = settings.activeAccount;
              if (active === id || active === null || !remaining.some((candidate) => candidate.id === active)) {
                active = remaining[0]?.id ?? null;
              }
              settings = { ...settings, accounts: remaining, activeAccount: active };
              updateRailStatus();
              try {
                await saveAndFlush();
              } catch (error) {
                restoreAccounts(
                  previousAccounts,
                  settings.activeAccount === active ? previousActive : settings.activeAccount,
                );
                if (rt !== undefined) {
                  prepareAccountRuntime(rt, activeRuntime);
                  runtimes.set(id, rt);
                  if (previousGuest !== null) attachGuest(rt, previousGuest);
                }
                updateRailStatus();
                throw error;
              }
              return { accounts: accountInfos(), activeAccount: settings.activeAccount };
            }),
          renameAccount: async (id: string, label: string) =>
            enqueueAccountOp(async () => {
              const existing = accountsList();
              const account = existing.find((candidate) => candidate.id === id);
              if (account === undefined) throw new Error(t('No existe la cuenta «{id}».', { id }));
              const renamed: MailAccount = { ...account, label: normalizeLabel(label) };
              const rt = runtimes.get(id);
              settings = {
                ...settings,
                accounts: existing.map((candidate) => (candidate.id === id ? renamed : candidate)),
              };
              if (rt !== undefined) rt.account = renamed;
              try {
                await saveAndFlush();
              } catch (error) {
                restoreAccounts(existing, settings.activeAccount);
                if (rt !== undefined) rt.account = account;
                throw error;
              }
              return { accounts: accountInfos(), activeAccount: settings.activeAccount };
            }),
          // Fuera de la cola: cambiar de pestaña no espera a un alta o una baja lentas.
          setActiveAccount: async (id: string): Promise<void> => {
            if (!accountsList().some((account) => account.id === id)) {
              throw new Error(t('No existe la cuenta «{id}».', { id }));
            }
            settings = { ...settings, activeAccount: id };
            settingsStore?.scheduleSave(settings);
          },
        },
        allowedSender: () => context.webContents(),
        windowAction: (action: WindowAction) => context.windowAction(action),
      });

      updateRailStatus();
    } catch (error) {
      detachAll();
      settingsStore = null;
      settings = defaultSettings();
      ctx = null;
      lock = null;
      pendingCommand = null;
      rendererReady = false;
      accountQueue = Promise.resolve();
      await acquired.release().catch((releaseError: unknown) => {
        console.error('No se pudo soltar el bloqueo tras fallar el arranque de Gmail:', releaseError);
      });
      if (!dataExisted) await discardNewDataDir(context.dataDir);
      throw error;
    }
  }

  return {
    id: 'gmail',
    schemes: [],
    trayEntries: [{ id: 'compose', label: t('Redactar correo') }],

    async workFolders(): Promise<string[]> {
      return [];
    },

    start,

    command(id: string): void {
      if (id === 'compose' || id === 'accounts') {
        order(id);
      } else {
        console.warn(`Gmail: acción desconocida «${id}».`);
      }
    },

    async openTarget(target: string): Promise<void> {
      openMailto(target);
    },

    windowFocused(): void {},

    maximizedChanged(maximized: boolean): void {
      sendEvent('gmail:maximized', maximized);
    },

    async beforeQuit(): Promise<void> {
      await settingsStore?.flush();
    },

    async flush(): Promise<void> {
      await settingsStore?.flush();
    },

    async stop(): Promise<void> {
      detachAll();
      pendingCommand = null;
      rendererReady = false;
      accountQueue = Promise.resolve();
      const store = settingsStore;
      settingsStore = null;
      if (store !== null) {
        await store.flush().catch((error: unknown) => {
          console.warn(`Gmail: no se pudieron guardar los ajustes al parar: ${describe(error)}`);
        });
      }
      settings = defaultSettings();
      const heldLock = lock;
      lock = null;
      ctx = null;
      if (heldLock !== null) {
        await heldLock.release().catch((error: unknown) => {
          console.error('No se pudo soltar el bloqueo de Gmail:', error);
        });
      }
    },
  };
}

/** Módulo según el contrato de suite (lo importa Sísifo). */
export function createGmailModule(): AppModule {
  return createGmailModuleWith(() => loadElectronRuntime());
}
