// Aplicación del renderer de correo: varias cuentas, una invitada por cuenta y barra de título.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Notice, applyTheme } from '@suite/ui';
import { isMailHostUrl } from '../../desktop/src/policy.ts';
import type {
  AccountInfo,
  AccountsUpdate,
  ContentTheme,
  DownloadEvent,
  GmailApi,
  GmailCommand,
  GmailInit,
  ProviderId,
  WindowAction,
} from './platform.ts';
import { AccountsDialog } from './AccountsDialog.tsx';
import { DownloadToast } from './DownloadToast.tsx';
import { t } from './i18n/index.ts';
import { GuestView, type GuestHandle } from './GuestView.tsx';
import { ProviderPicker } from './ProviderPicker.tsx';
import { StatusPanel } from './StatusPanel.tsx';
import { TitleBar, WindowControls, type TitleTab } from './TitleBar.tsx';
import {
  INITIAL_STATE,
  OFFLINE_RETRY_MS,
  accountDisplayName,
  headerInfo,
  reduce,
  type Phase,
  type ViewEvent,
  type ViewState,
} from './view-state.ts';

/** Fases que «Reintentar» vuelve a cargar. */
const RETRYABLE: readonly Phase[] = ['offline', 'failed', 'crashed'];

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Modo de color que fija Sísifo con `nativeTheme.themeSource` en todas las vistas. */
function prefersDark(): boolean {
  const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
  // Sin matchMedia (pruebas), oscuro: el modo por defecto de Sísifo.
  return media?.matches ?? true;
}

export function App() {
  return <GmailApp api={window.gmail} />;
}

function GmailApp({ api }: { api: GmailApi }) {
  const [data, setData] = useState<GmailInit | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [views, setViews] = useState<Record<string, ViewState>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [maximized, setMaximized] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadEvent | null>(null);
  const [contentTheme, setContentTheme] = useState<ContentTheme>('sisifo');
  const [showThemeHint, setShowThemeHint] = useState(false);
  /** Cuentas de Gmail cuyo tema de Google no encaja con el de Sísifo. */
  const [themeMismatch, setThemeMismatch] = useState<Record<string, boolean>>({});
  const [dark, setDark] = useState(prefersDark);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [readyTick, setReadyTick] = useState(0);

  const guests = useRef<Map<string, GuestHandle>>(new Map());
  const dataRef = useRef<GmailInit | null>(null);
  const pendingCommand = useRef<GmailCommand | null>(null);
  const themeHintShown = useRef(false);
  dataRef.current = data;

  const accounts = useMemo(() => data?.accounts ?? [], [data]);
  const activeAccount =
    accounts.find((account) => account.id === data?.activeAccount) ?? accounts[0] ?? null;
  const activeId = activeAccount?.id ?? null;
  const activeView = activeId !== null ? (views[activeId] ?? INITIAL_STATE) : INITIAL_STATE;
  const activeProvider = activeAccount?.provider ?? null;

  const loadInit = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInitError(null);
    api.init().then(
      (next) => {
        if (cancelled) return;
        setData(next);
        setMaximized(next.maximized);
        setContentTheme(next.contentTheme);
        setViews(
          Object.fromEntries(next.accounts.map((account) => [account.id, INITIAL_STATE])),
        );
        setUnreadCounts({});
      },
      (cause: unknown) => {
        if (!cancelled) setInitError(messageOf(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, attempt]);

  // Sísifo cambia el modo de color en todas las vistas: aquí llega como `prefers-color-scheme`.
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (media === undefined) return;
    const listener = (event: MediaQueryListEvent): void => setDark(event.matches);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    applyTheme(document, dark ? 'dark' : 'light', null);
  }, [dark]);

  useEffect(() => api.onMaximizedChange(setMaximized), [api]);

  useEffect(
    () =>
      api.onDownload((event) => {
        // Una cancelación solo quita el aviso de su propia descarga, no el de una más nueva.
        setDownload((current) =>
          event.state !== 'cancelled' ? event : current?.id === event.id ? null : current,
        );
      }),
    [api],
  );

  useEffect(
    () =>
      api.onUnread((event) => {
        setUnreadCounts((current) => ({ ...current, [event.id]: event.count }));
      }),
    [api],
  );

  useEffect(
    () =>
      api.onShowAccount((id) => {
        setData((current) => {
          if (current === null || !current.accounts.some((account) => account.id === id)) return current;
          return current.activeAccount === id ? current : { ...current, activeAccount: id };
        });
      }),
    [api],
  );

  useEffect(
    () =>
      api.onThemeHint((hint) => {
        setThemeMismatch((current) => ({ ...current, [hint.id]: !hint.compatible }));
      }),
    [api],
  );

  // El aviso sale una vez, cuando la cuenta a la vista es la afectada, aunque el dato llegara antes.
  const themeHintDue =
    dark &&
    contentTheme === 'sisifo' &&
    activeProvider === 'gmail' &&
    activeId !== null &&
    themeMismatch[activeId] === true;
  useEffect(() => {
    if (!themeHintDue || themeHintShown.current) {
      setShowThemeHint(false);
      return;
    }
    themeHintShown.current = true;
    setShowThemeHint(true);
  }, [activeId, themeHintDue]);

  const selectAccount = useCallback(
    (id: string) => {
      const current = dataRef.current;
      if (current === null || current.activeAccount === id) return;
      if (!current.accounts.some((account) => account.id === id)) return;
      const previous = current.activeAccount;
      setData((state) => (state === null ? state : { ...state, activeAccount: id }));
      api.setActiveAccount(id).catch((cause: unknown) => {
        setNotice(messageOf(cause));
        setData((state) =>
          state !== null && state.activeAccount === id ? { ...state, activeAccount: previous } : state,
        );
      });
    },
    [api],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey !== true || event.altKey || event.key !== 'Tab') return;
      const current = dataRef.current;
      if (current === null || current.accounts.length < 2) return;
      event.preventDefault();
      const index = current.accounts.findIndex((account) => account.id === current.activeAccount);
      const base = index === -1 ? 0 : index;
      const delta = event.shiftKey ? -1 : 1;
      const next = current.accounts[(base + delta + current.accounts.length) % current.accounts.length];
      if (next !== undefined) selectAccount(next.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectAccount]);

  const applyUpdate = useCallback((update: AccountsUpdate) => {
    setData((current) =>
      current === null
        ? current
        : { ...current, accounts: update.accounts, activeAccount: update.activeAccount },
    );
    setViews((current) => {
      const next: Record<string, ViewState> = {};
      for (const account of update.accounts) next[account.id] = current[account.id] ?? INITIAL_STATE;
      return next;
    });
    setUnreadCounts((current) => {
      const next: Record<string, number> = {};
      for (const account of update.accounts) {
        const value = current[account.id];
        if (value !== undefined) next[account.id] = value;
      }
      return next;
    });
  }, []);

  const addAccount = useCallback(
    (provider: ProviderId): Promise<boolean> =>
      api.addAccount(provider).then(
        (update) => {
          applyUpdate(update);
          setNotice(null);
          return true;
        },
        (cause: unknown) => {
          setNotice(messageOf(cause));
          return false;
        },
      ),
    [api, applyUpdate],
  );

  const renameAccount = useCallback(
    (id: string, label: string) => {
      api.renameAccount(id, label).then(applyUpdate, (cause: unknown) => setNotice(messageOf(cause)));
    },
    [api, applyUpdate],
  );

  const removeAccount = useCallback(
    (id: string) => {
      api.removeAccount(id).then(applyUpdate, (cause: unknown) => setNotice(messageOf(cause)));
    },
    [api, applyUpdate],
  );

  const addFromDialog = useCallback(
    async (provider: ProviderId): Promise<boolean> => {
      const ok = await addAccount(provider);
      if (ok) setAccountsOpen(false);
      return ok;
    },
    [addAccount],
  );

  /** Cumple una orden; false si hay que esperar a los datos o a la invitada. */
  const runCommand = useCallback((command: GmailCommand): boolean => {
    const current = dataRef.current;
    if (current === null) return false;
    if (command === 'accounts') {
      setAccountsOpen(true);
      return true;
    }
    if (command !== 'compose' && command.kind === 'notice') {
      setNotice(command.text);
      return true;
    }
    const id = command === 'compose' ? current.activeAccount : command.account;
    const account = current.accounts.find((candidate) => candidate.id === id);
    const url = command === 'compose' ? account?.compose : command.url;
    // Cuenta quitada mientras tanto, o proveedor sin redacción: no hay nada que abrir.
    if (account === undefined || url === undefined || url === null) return true;
    const handle = guests.current.get(account.id);
    if (handle === undefined) return false;
    handle.load(url);
    return true;
  }, []);

  // Órdenes de la bandeja, del menú y de Windows: las que llegan antes de tiempo quedan pendientes.
  useEffect(
    () =>
      api.onCommand((command) => {
        pendingCommand.current = runCommand(command) ? null : command;
      }),
    [api, runCommand],
  );

  useEffect(() => {
    const pending = pendingCommand.current;
    if (pending !== null && runCommand(pending)) pendingCommand.current = null;
  }, [data, readyTick, runCommand]);

  useEffect(() => {
    const onFocus = (): void => {
      if (activeView.phase === 'ready' && activeId !== null) guests.current.get(activeId)?.focus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [activeView.phase, activeId]);

  const onGuestEvent = useCallback((id: string, event: ViewEvent) => {
    setViews((current) => ({
      ...current,
      [id]: reduce(current[id] ?? INITIAL_STATE, event),
    }));
  }, []);

  const onGuestReady = useCallback((id: string, handle: GuestHandle | null) => {
    if (handle === null) guests.current.delete(id);
    else guests.current.set(id, handle);
    setReadyTick((value) => value + 1);
  }, []);

  const reloadIn = useCallback((phases: readonly Phase[]) => {
    const updates: Record<string, ViewState> = {};
    for (const account of accounts) {
      const view = views[account.id] ?? INITIAL_STATE;
      if (!phases.includes(view.phase)) continue;
      updates[account.id] = reduce(view, { type: 'retry' });
      guests.current.get(account.id)?.load(view.url || account.home);
    }
    if (Object.keys(updates).length > 0) setViews((current) => ({ ...current, ...updates }));
  }, [accounts, views]);
  const retry = useCallback(() => reloadIn(RETRYABLE), [reloadIn]);

  // Sin conexión se reintenta solo, también en las cuentas que no están a la vista.
  const reloadRef = useRef(reloadIn);
  reloadRef.current = reloadIn;
  const anyOffline = accounts.some((account) => views[account.id]?.phase === 'offline');
  useEffect(() => {
    if (!anyOffline) return;
    const retryOffline = (): void => reloadRef.current(['offline']);
    window.addEventListener('online', retryOffline);
    const timer = setInterval(retryOffline, OFFLINE_RETRY_MS);
    return () => {
      window.removeEventListener('online', retryOffline);
      clearInterval(timer);
    };
  }, [anyOffline]);

  const clearSession = useCallback(() => {
    if (activeAccount === null) return;
    api.clearSession(activeAccount.id).then(
      () => guests.current.get(activeAccount.id)?.load(activeAccount.home),
      (cause: unknown) => setNotice(messageOf(cause)),
    );
  }, [api, activeAccount]);

  const openExternal = useCallback(() => {
    if (activeAccount === null) return;
    const current = guests.current.get(activeAccount.id)?.currentUrl() ?? activeAccount.home;
    const target = isMailHostUrl(current, activeAccount.provider) ? current : activeAccount.home;
    api.openExternal(target).catch((cause: unknown) => setNotice(messageOf(cause)));
  }, [api, activeAccount]);

  const compose = useCallback(() => {
    if (activeAccount === null || activeAccount.compose === null) return;
    guests.current.get(activeAccount.id)?.load(activeAccount.compose);
  }, [activeAccount]);

  const changeContentTheme = useCallback(
    (theme: ContentTheme) => {
      api.setContentTheme(theme).then(
        () => setContentTheme(theme),
        (cause: unknown) => setNotice(messageOf(cause)),
      );
    },
    [api],
  );

  const showDownload = useCallback(
    (id: string) => {
      api.showDownload(id).catch((cause: unknown) => setNotice(messageOf(cause)));
    },
    [api],
  );

  const openDownload = useCallback(
    (id: string) => {
      api.openDownload(id).catch((cause: unknown) => setNotice(messageOf(cause)));
    },
    [api],
  );

  const closeDownload = useCallback(() => setDownload(null), []);
  const windowControl = useCallback((action: WindowAction) => api.windowControl(action), [api]);

  const info = activeAccount !== null
    ? headerInfo(activeView, activeAccount.provider, activeAccount.providerName)
    : { title: t('Correo'), account: null };
  const activeDisplayName =
    activeAccount !== null
      ? accountDisplayName(activeAccount.label, activeAccount.providerName, activeView.title)
      : '';
  const tabs: TitleTab[] = accounts.map((account) => ({
    id: account.id,
    name: accountDisplayName(
      account.label,
      account.providerName,
      views[account.id]?.title ?? '',
    ),
    unread: unreadCounts[account.id] ?? 0,
    active: account.id === activeId,
  }));
  const failedInit = data === null && initError !== null;
  const noticeInOverlay = data !== null && (accountsOpen || accounts.length === 0);

  return (
    <div className="gmail-app">
      {data !== null && activeAccount !== null ? (
        <TitleBar
          title={info.title}
          account={info.account}
          unread={unreadCounts[activeAccount.id] ?? 0}
          tabs={tabs}
          activeDisplayName={activeDisplayName}
          canGoBack={activeView.canGoBack}
          canGoForward={activeView.canGoForward}
          maximized={maximized}
          dark={dark}
          contentTheme={contentTheme}
          showCompose={activeAccount.compose !== null}
          showThemes={activeAccount.provider === 'gmail'}
          onSelectAccount={selectAccount}
          onBack={() => guests.current.get(activeAccount.id)?.back()}
          onForward={() => guests.current.get(activeAccount.id)?.forward()}
          onReload={() => guests.current.get(activeAccount.id)?.reload()}
          onCompose={compose}
          onOpenExternal={openExternal}
          onOpenAccounts={() => setAccountsOpen(true)}
          onContentTheme={changeContentTheme}
          onClearSession={clearSession}
          onWindowControl={windowControl}
        />
      ) : (
        <header className="gmail-header gmail-header-bare">
          <span className="gmail-header-gap" />
          <span className="gmail-header-spacer" onDoubleClick={() => windowControl('maximize')} />
          <WindowControls maximized={maximized} onAction={windowControl} />
        </header>
      )}
      {notice !== null && !noticeInOverlay ? (
        <div className="gmail-notice">
          <Notice kind="error" message={notice} onDismiss={() => setNotice(null)} />
        </div>
      ) : null}
      {showThemeHint ? (
        <div className="gmail-notice">
          <Notice
            kind="info"
            message={t(
              'El tema de Sísifo necesita el tema oscuro de Google: en Gmail, Configuración → Temas → Oscuro.',
            )}
            onDismiss={() => setShowThemeHint(false)}
          />
        </div>
      ) : null}
      {data === null ? (
        <div className="gmail-body">
          <div className="gmail-backdrop" />
          {failedInit ? (
            <StatusPanel
              phase="failed"
              error={initError}
              providerName={t('el correo')}
              onRetry={loadInit}
            />
          ) : null}
        </div>
      ) : accounts.length === 0 ? (
        <div className="gmail-picker-wrap">
          <ProviderPicker
            providers={data.providers}
            error={notice}
            onDismissError={() => setNotice(null)}
            onSelect={(provider) => addAccount(provider)}
          />
        </div>
      ) : (
        <>
          <div className="gmail-progress" aria-hidden={!activeView.loading} data-visible={activeView.loading} />
          <div className="gmail-body">
            <div className="gmail-guests">
              {accounts.map((account: AccountInfo) => (
                <GuestView
                  key={account.id}
                  account={account}
                  active={account.id === activeId}
                  onEvent={(event) => onGuestEvent(account.id, event)}
                  onReady={(handle) => onGuestReady(account.id, handle)}
                />
              ))}
            </div>
            <StatusPanel
              phase={activeView.phase}
              error={activeView.error}
              providerName={activeAccount?.providerName ?? ''}
              onRetry={retry}
            />
            {download !== null ? (
              <DownloadToast
                event={download}
                onOpen={openDownload}
                onShow={showDownload}
                onClose={closeDownload}
              />
            ) : null}
          </div>
        </>
      )}
      {accountsOpen && data !== null ? (
        <AccountsDialog
          accounts={data.accounts}
          providers={data.providers}
          maxAccounts={data.maxAccounts}
          error={notice}
          onDismissError={() => setNotice(null)}
          onClose={() => setAccountsOpen(false)}
          onRename={renameAccount}
          onRemove={removeAccount}
          onAdd={addFromDialog}
        />
      ) : null}
    </div>
  );
}
