// Factorías y `window.gmail` falso en memoria para las pruebas de @gmail/app.
import type {
  AccountInfo,
  AccountsUpdate,
  ContentTheme,
  DownloadEvent,
  GmailApi,
  GmailCommand,
  GmailInit,
  ProviderId,
  ProviderInfo,
  ThemeHint,
  UnreadEvent,
  WindowAction,
} from '../src/platform.ts';

export const PROVIDERS_INFO: ProviderInfo[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    description: 'Cuentas de Google y Google Workspace',
    home: 'https://mail.google.com/mail/u/0/',
    compose: 'https://mail.google.com/mail/u/0/#inbox?compose=new',
  },
  {
    id: 'outlook',
    name: 'Outlook',
    description: 'Outlook.com, Hotmail y Live',
    home: 'https://outlook.live.com/mail/0/',
    compose: 'https://outlook.live.com/mail/0/deeplink/compose',
  },
  {
    id: 'office',
    name: 'Microsoft 365',
    description: 'Correo de empresa o estudios',
    home: 'https://outlook.office.com/mail/',
    compose: 'https://outlook.office.com/mail/deeplink/compose',
  },
  {
    id: 'proton',
    name: 'Proton Mail',
    description: 'Correo cifrado de Proton',
    home: 'https://mail.proton.me/',
    compose: null,
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    description: 'Cuentas de Fastmail',
    home: 'https://app.fastmail.com/',
    compose: 'https://app.fastmail.com/mail/compose',
  },
];

export function account(partial: Partial<AccountInfo> = {}): AccountInfo {
  const id = partial.id ?? 'gmail';
  const provider = partial.provider ?? 'gmail';
  const providerInfo = PROVIDERS_INFO.find((info) => info.id === provider) ?? PROVIDERS_INFO[0]!;
  return {
    id,
    provider,
    providerName: providerInfo.name,
    label: '',
    home: providerInfo.home,
    compose: providerInfo.compose,
    partition: id === 'gmail' ? 'persist:gmail' : `persist:mail-${id}`,
    ...partial,
  };
}

export function init(partial: Partial<GmailInit> = {}): GmailInit {
  const accounts = partial.accounts ?? [account({ id: 'gmail', provider: 'gmail' })];
  return {
    accounts,
    activeAccount: 'activeAccount' in partial ? (partial.activeAccount ?? null) : (accounts[0]?.id ?? null),
    providers: PROVIDERS_INFO,
    maxAccounts: 6,
    maximized: false,
    contentTheme: 'sisifo',
    ...partial,
  };
}

export function download(partial: Partial<DownloadEvent> = {}): DownloadEvent {
  return { id: 'd1', fileName: 'a.pdf', state: 'completed', ...partial };
}

export interface FakeApi {
  api: GmailApi;
  initCalls: number;
  openExternalCalls: string[];
  clearSessionCalls: string[];
  addAccountCalls: ProviderId[];
  removeAccountCalls: string[];
  renameAccountCalls: Array<{ id: string; label: string }>;
  setActiveAccountCalls: string[];
  showDownloadCalls: string[];
  openDownloadCalls: string[];
  setContentThemeCalls: ContentTheme[];
  windowCalls: WindowAction[];
  unsubscribed: {
    command: number;
    maximized: number;
    download: number;
    themeHint: number;
    unread: number;
    showAccount: number;
  };
  setInit(next: GmailInit): void;
  setAccounts(accounts: AccountInfo[], activeAccount?: string | null): void;
  setInitError(message: string): void;
  setClearSessionError(message: string): void;
  setOpenExternalError(message: string): void;
  setShowDownloadError(message: string): void;
  setOpenDownloadError(message: string): void;
  setContentThemeError(message: string): void;
  setAddAccountError(message: string): void;
  holdClearSession(value: boolean): void;
  releaseClearSession(): void;
  emitCommand(command: GmailCommand): void;
  emitMaximized(maximized: boolean): void;
  emitDownload(event: DownloadEvent): void;
  emitThemeHint(hint: ThemeHint): void;
  emitUnread(event: UnreadEvent): void;
  emitShowAccount(id: string): void;
}

/** `window.gmail` falso en memoria. */
export function makeApi(initial: GmailInit = init()): FakeApi {
  let current = initial;
  let initError: string | null = null;
  let clearError: string | null = null;
  let openExternalError: string | null = null;
  let showDownloadError: string | null = null;
  let openDownloadError: string | null = null;
  let contentThemeError: string | null = null;
  let addAccountError: string | null = null;
  let holdClear = false;
  let accountCounter = 0;
  const heldClear: Array<() => void> = [];
  const commands = new Set<(command: GmailCommand) => void>();
  const maximized = new Set<(maximized: boolean) => void>();
  const downloads = new Set<(event: DownloadEvent) => void>();
  const themeHints = new Set<(hint: ThemeHint) => void>();
  const unreadListeners = new Set<(event: UnreadEvent) => void>();
  const showAccountListeners = new Set<(id: string) => void>();

  const fake: FakeApi = {
    api: null as unknown as GmailApi,
    initCalls: 0,
    openExternalCalls: [],
    clearSessionCalls: [],
    addAccountCalls: [],
    removeAccountCalls: [],
    renameAccountCalls: [],
    setActiveAccountCalls: [],
    showDownloadCalls: [],
    openDownloadCalls: [],
    setContentThemeCalls: [],
    windowCalls: [],
    unsubscribed: {
      command: 0,
      maximized: 0,
      download: 0,
      themeHint: 0,
      unread: 0,
      showAccount: 0,
    },
    setInit(next) {
      current = next;
    },
    setAccounts(accounts, activeAccount) {
      current = {
        ...current,
        accounts,
        activeAccount:
          activeAccount === undefined
            ? accounts.some((item) => item.id === current.activeAccount)
              ? current.activeAccount
              : (accounts[0]?.id ?? null)
            : activeAccount,
      };
    },
    setInitError(message) {
      initError = message;
    },
    setClearSessionError(message) {
      clearError = message;
    },
    setOpenExternalError(message) {
      openExternalError = message;
    },
    setShowDownloadError(message) {
      showDownloadError = message;
    },
    setOpenDownloadError(message) {
      openDownloadError = message;
    },
    setContentThemeError(message) {
      contentThemeError = message;
    },
    setAddAccountError(message) {
      addAccountError = message;
    },
    holdClearSession(value) {
      holdClear = value;
    },
    releaseClearSession() {
      heldClear.shift()?.();
    },
    emitCommand(command) {
      for (const listener of commands) listener(command);
    },
    emitMaximized(value) {
      for (const listener of maximized) listener(value);
    },
    emitDownload(event) {
      for (const listener of downloads) listener(event);
    },
    emitThemeHint(hint) {
      for (const listener of themeHints) listener(hint);
    },
    emitUnread(event) {
      for (const listener of unreadListeners) listener(event);
    },
    emitShowAccount(id) {
      for (const listener of showAccountListeners) listener(id);
    },
  };

  const update = (accounts: AccountInfo[], activeAccount: string | null): AccountsUpdate => {
    current = { ...current, accounts, activeAccount };
    return { accounts, activeAccount };
  };

  fake.api = {
    init: async () => {
      fake.initCalls += 1;
      if (initError !== null) {
        const message = initError;
        initError = null;
        throw new Error(message);
      }
      return current;
    },
    openExternal: async (url) => {
      fake.openExternalCalls.push(url);
      if (openExternalError !== null) {
        const message = openExternalError;
        openExternalError = null;
        throw new Error(message);
      }
    },
    clearSession: async (id) => {
      fake.clearSessionCalls.push(id);
      if (holdClear) {
        await new Promise<void>((resolve) => {
          heldClear.push(resolve);
        });
      }
      if (clearError !== null) {
        const message = clearError;
        clearError = null;
        throw new Error(message);
      }
    },
    addAccount: async (provider) => {
      fake.addAccountCalls.push(provider);
      if (addAccountError !== null) {
        const message = addAccountError;
        addAccountError = null;
        throw new Error(message);
      }
      accountCounter += 1;
      const id = `m-${String(accountCounter).padStart(8, '0')}`;
      const created = account({ id, provider });
      return update([...current.accounts, created], id);
    },
    removeAccount: async (id) => {
      fake.removeAccountCalls.push(id);
      const accounts = current.accounts.filter((item) => item.id !== id);
      const activeAccount =
        current.activeAccount === id || current.activeAccount === null
          ? (accounts[0]?.id ?? null)
          : current.activeAccount;
      return update(accounts, activeAccount);
    },
    renameAccount: async (id, label) => {
      fake.renameAccountCalls.push({ id, label });
      const clean = label.trim().slice(0, 40);
      const accounts = current.accounts.map((item) =>
        item.id === id ? { ...item, label: clean } : item,
      );
      return update(accounts, current.activeAccount);
    },
    setActiveAccount: async (id) => {
      fake.setActiveAccountCalls.push(id);
      current = { ...current, activeAccount: id };
    },
    showDownload: async (id) => {
      fake.showDownloadCalls.push(id);
      if (showDownloadError !== null) {
        const message = showDownloadError;
        showDownloadError = null;
        throw new Error(message);
      }
    },
    openDownload: async (id) => {
      fake.openDownloadCalls.push(id);
      if (openDownloadError !== null) {
        const message = openDownloadError;
        openDownloadError = null;
        throw new Error(message);
      }
    },
    setContentTheme: async (theme) => {
      fake.setContentThemeCalls.push(theme);
      if (contentThemeError !== null) {
        const message = contentThemeError;
        contentThemeError = null;
        throw new Error(message);
      }
    },
    windowControl: (action) => {
      fake.windowCalls.push(action);
    },
    onCommand: (callback) => {
      commands.add(callback);
      return () => {
        commands.delete(callback);
        fake.unsubscribed.command += 1;
      };
    },
    onMaximizedChange: (callback) => {
      maximized.add(callback);
      return () => {
        maximized.delete(callback);
        fake.unsubscribed.maximized += 1;
      };
    },
    onDownload: (callback) => {
      downloads.add(callback);
      return () => {
        downloads.delete(callback);
        fake.unsubscribed.download += 1;
      };
    },
    onThemeHint: (callback) => {
      themeHints.add(callback);
      return () => {
        themeHints.delete(callback);
        fake.unsubscribed.themeHint += 1;
      };
    },
    onUnread: (callback) => {
      unreadListeners.add(callback);
      return () => {
        unreadListeners.delete(callback);
        fake.unsubscribed.unread += 1;
      };
    },
    onShowAccount: (callback) => {
      showAccountListeners.add(callback);
      return () => {
        showAccountListeners.delete(callback);
        fake.unsubscribed.showAccount += 1;
      };
    },
  };

  return fake;
}
