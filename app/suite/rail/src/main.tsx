// Monta el rail y conecta con `window.sisifo` (preload de suite-main). Carga las hojas en el
// orden del diseño §1.1: fuentes, tokens, estilos del rail y, en línea, el tema del proceso.

import './language.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RailAppState, RailState, RailTheme, SuiteOptions } from '../../src/suite-preload.ts';
import type { WindowAction } from '../../src/suite-contract.ts';
import { AboutDialog, parseBuild, type BuildInfo } from './AboutDialog.tsx';
import { LockedScreen } from './LockedScreen.tsx';
import { Notice } from './Notice.tsx';
import { OptionsDialog, type OptionsBridge } from './OptionsDialog.tsx';
import { PinScreen } from './PinScreen.tsx';
import { Rail } from './Rail.tsx';
import { SearchPalette } from './SearchPalette.tsx';
import { nextTakeOver, type TakeOverState } from './take-over.ts';
import { applyRailTheme } from './theme.ts';
import { WaitingScreen } from './WaitingScreen.tsx';
import { WelcomeGate } from './WelcomeGate.tsx';
import { connectRail } from './rail-session.ts';
import { applyOptionsPatch } from './options-patch.ts';
import { t } from './i18n/index.ts';
import './fonts.css';
import './tokens.css';
import './suite.css';

interface AboutState {
  version: string;
  build: BuildInfo | null;
}

interface NoticeState {
  id: number;
  message: string;
}

function Suite() {
  const bridge = window.sisifo;
  const [state, setState] = useState<RailState>({
    apps: [],
    active: null,
    onboarded: true,
    pinLocked: null,
    demo: false,
  });
  const [about, setAbout] = useState<AboutState | null>(null);
  const [options, setOptions] = useState<SuiteOptions | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [takeOver, setTakeOver] = useState<TakeOverState | null>(null);
  const [focusRailRequest, setFocusRailRequest] = useState(0);
  const [maximized, setMaximized] = useState(false);
  const noticeId = useRef(0);
  const overlayCount = useRef(0);
  const pinLockedRef = useRef(false);
  const welcomeRef = useRef(false);
  const dialogOpenRef = useRef(false);
  const activeRef = useRef<string | null>(null);
  /** La búsqueda se abrió desde la app, no desde el rail: al cerrarla, el foco vuelve a ella. */
  const searchFromApp = useRef(false);

  const pinLocked = state.pinLocked !== null;
  pinLockedRef.current = pinLocked;
  welcomeRef.current = state.onboarded === false;
  dialogOpenRef.current = options !== null || about !== null;
  activeRef.current = state.active;

  const showNotice = useCallback((message: string) => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, message });
  }, []);

  useEffect(() => {
    return connectRail(bridge, {
      onState: (next) => setState(next),
      onTheme: (theme) => applyRailTheme(document, theme),
      onFocusRail: () => setFocusRailRequest((n) => n + 1),
      onMaximized: (value) => setMaximized(value),
    });
  }, [bridge]);

  useEffect(() => {
    const offNotice = bridge.onNotice(showNotice);
    const offSearch = bridge.onOpenSearch(() => {
      if (pinLockedRef.current || welcomeRef.current || dialogOpenRef.current) return;
      searchFromApp.current = true;
      setSearchOpen(true);
    });
    return () => {
      offNotice();
      offSearch();
    };
  }, [bridge, showNotice]);

  // Cambiar de app con un atajo cierra la búsqueda, que la taparía.
  useEffect(() => setSearchOpen(false), [state.active]);

  // Al bloquear se cierran los diálogos, la búsqueda y los avisos.
  useEffect(() => {
    if (!pinLocked) return;
    setOptions(null);
    setAbout(null);
    setSearchOpen(false);
    setNotice(null);
  }, [pinLocked]);

  const clearNotice = useCallback(() => setNotice(null), []);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    if (searchFromApp.current && activeRef.current !== null) bridge.activate(activeRef.current);
  }, [bridge]);
  const openSearch = useCallback(() => {
    searchFromApp.current = false;
    setSearchOpen(true);
  }, []);

  const onOverlay = useCallback(
    (on: boolean) => {
      const before = overlayCount.current;
      if (on) {
        overlayCount.current += 1;
        if (before === 0) bridge.overlay(true);
      } else {
        const next = Math.max(0, before - 1);
        overlayCount.current = next;
        if (before > 0 && next === 0 && !pinLockedRef.current) bridge.overlay(false);
      }
    },
    [bridge],
  );
  const onActivate = useCallback((id: string) => bridge.activate(id), [bridge]);
  const onReorder = useCallback((ids: string[]) => bridge.reorderApps(ids), [bridge]);
  const onRestart = useCallback(() => bridge.restart(), [bridge]);
  const onQuit = useCallback(() => bridge.quit(), [bridge]);
  const onExitDemo = useCallback(() => bridge.setDemo(false), [bridge]);
  const onWindowAction = useCallback((action: WindowAction) => bridge.windowAction(action), [bridge]);
  const onFocusApp = useCallback(() => {
    if (state.active !== null) bridge.activate(state.active);
  }, [bridge, state.active]);

  const onAbout = useCallback(() => {
    void bridge
      .about()
      .then((raw) => {
        const result = (typeof raw === 'object' && raw !== null ? raw : {}) as { version?: unknown; versions?: unknown };
        setAbout({
          version: typeof result.version === 'string' ? result.version : '',
          build: parseBuild(result.versions),
        });
      })
      .catch(() => {
        // Sin datos del proceso principal: se avisa en el diálogo en vez de inventar la versión.
        setAbout({ version: '', build: null });
      });
  }, [bridge]);

  const onOptions = useCallback(() => {
    void bridge
      .getOptions()
      .then((current) => setOptions(current))
      .catch((error: unknown) => {
        console.error('No se pudieron leer las opciones:', error);
        showNotice(t('No se pudieron abrir las opciones.'));
      });
  }, [bridge, showNotice]);

  const onChangeOptions = useCallback(
    (patch: Partial<SuiteOptions>) => {
      // Se pinta al momento y se corrige con lo que confirme el proceso principal.
      setOptions((current) =>
        current === null ? current : applyOptionsPatch(current, patch),
      );
      void bridge
        .setOptions(patch)
        .then((confirmed) => setOptions((current) => (current === null ? current : confirmed)))
        .catch(async (error: unknown) => {
          console.error('No se pudieron guardar las opciones:', error);
          showNotice(t('No se pudo guardar el cambio.'));
          const current = await bridge.getOptions();
          setOptions((open) => (open === null ? open : current));
        })
        .catch((error: unknown) => console.error('No se pudieron volver a leer las opciones:', error));
    },
    [bridge, showNotice],
  );

  const optionsBridge = useMemo<OptionsBridge>(
    () => ({
      setPin: async (current, next) => {
        const outcome = await bridge.setPin(current, next);
        if (outcome.ok) {
          void bridge
            .getOptions()
            .then((fresh) => setOptions((open) => (open === null ? open : fresh)))
            .catch((error: unknown) => console.error('No se pudieron volver a leer las opciones:', error));
        }
        return outcome;
      },
      createBackup: (includeSecrets) => bridge.createBackup(includeSecrets),
      cancelBackup: () => bridge.cancelBackup(),
      onBackupProgress: (callback) => bridge.onBackupProgress(callback),
      chooseRestore: () => bridge.chooseRestore(),
      restore: () => bridge.restore(),
      openDefaultApps: () => bridge.openDefaultApps(),
      setDemo: (on) => bridge.setDemo(on),
    }),
    [bridge],
  );

  const onCaptureShortcuts = useCallback(
    (on: boolean) => {
      bridge.captureShortcuts(on);
      // Al terminar la captura, main vuelve a registrar los atajos: se recoge su estado nuevo.
      if (!on) void bridge.getOptions().then((current) => setOptions((open) => (open === null ? open : current)));
    },
    [bridge],
  );

  const onRetryFolders = useCallback((id: string) => bridge.retryFolders(id), [bridge]);
  const onStartAnyway = useCallback((id: string) => bridge.startAnyway(id), [bridge]);
  const onSetupApp = useCallback(
    (id: string) => {
      bridge.activate(id);
      bridge.appSetup(id);
    },
    [bridge],
  );

  const onTakeOver = useCallback(
    (id: string) => {
      setTakeOver({ id, status: 'closing', error: null });
      bridge.takeOver(id);
    },
    [bridge],
  );

  // La pantalla 3 sigue al take-over: «closing» local, «opening» con el estado «starting»
  // del proceso principal y error con el mensaje real (diseño §3.3).
  useEffect(() => {
    if (takeOver === null) return;
    const app = state.apps.find((candidate) => candidate.id === takeOver.id);
    const next = nextTakeOver(takeOver, app);
    if (next !== takeOver) setTakeOver(next);
  }, [state, takeOver]);

  if (state.pinLocked !== null) {
    return (
      <PinScreen
        retryAt={state.pinLocked.retryAt}
        onUnlock={(pin) => bridge.unlock(pin)}
        onQuit={onQuit}
        onWindowAction={onWindowAction}
        maximized={maximized}
        onOverlay={onOverlay}
      />
    );
  }

  const showWelcome = state.onboarded === false;

  const activeApp: RailAppState | undefined = state.apps.find((app) => app.id === state.active);
  const showLocked = activeApp !== undefined && (activeApp.locked || takeOver?.id === activeApp.id);

  if (showWelcome) {
    return (
      <WelcomeGate
        bridge={bridge}
        onWindowAction={onWindowAction}
        maximized={maximized}
        onOverlay={onOverlay}
      />
    );
  }

  return (
    <>
      <Rail
        apps={state.apps}
        active={state.active}
        onActivate={onActivate}
        onReorder={onReorder}
        onSearch={openSearch}
        onOptions={onOptions}
        onAbout={onAbout}
        onQuit={onQuit}
        onOverlay={onOverlay}
        focusRailRequest={focusRailRequest}
        onFocusApp={onFocusApp}
        demo={state.demo}
        onExitDemo={onExitDemo}
      />
      {showLocked && activeApp !== undefined ? (
        <LockedScreen
          app={activeApp}
          status={takeOver?.id === activeApp.id ? takeOver.status : 'idle'}
          error={takeOver?.id === activeApp.id ? takeOver.error : null}
          onTakeOver={onTakeOver}
          onWindowAction={onWindowAction}
          maximized={maximized}
        />
      ) : null}
      {!showLocked && activeApp?.waiting !== undefined ? (
        <WaitingScreen
          app={activeApp}
          waiting={activeApp.waiting}
          onRetry={onRetryFolders}
          onStartAnyway={onStartAnyway}
          onWindowAction={onWindowAction}
          maximized={maximized}
        />
      ) : null}
      {options !== null ? (
        <OptionsDialog
          options={options}
          onChange={onChangeOptions}
          onOverlay={onOverlay}
          onCaptureShortcuts={onCaptureShortcuts}
          onSetup={onSetupApp}
          onRestart={onRestart}
          onClose={() => setOptions(null)}
          bridge={optionsBridge}
          demo={state.demo}
        />
      ) : null}
      {about !== null ? (
        <AboutDialog version={about.version} build={about.build} onOverlay={onOverlay} onClose={() => setAbout(null)} />
      ) : null}
      {searchOpen ? (
        <SearchPalette
          apps={state.apps}
          bridge={bridge}
          onActivate={onActivate}
          onClose={closeSearch}
          onOverlay={onOverlay}
        />
      ) : null}
      <Notice
        key={notice?.id ?? 'none'}
        message={notice?.message ?? null}
        onOverlay={onOverlay}
        onDone={clearNotice}
      />
    </>
  );
}

const container = document.getElementById('root');
if (container === null) throw new Error('No existe el contenedor #root en index.html.');

createRoot(container).render(<Suite />);
