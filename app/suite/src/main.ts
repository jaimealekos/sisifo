// Proceso principal de Sísifo: ventana, rail, vistas de app, cambio de app, atajos,
// tema, ciclo de vida, bandeja, arranque con Windows y cierre ordenado.

import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { app, dialog, globalShortcut, ipcMain, Menu, nativeTheme, powerMonitor, protocol, screen, shell as electronShell } from 'electron';
import type { Input, WebContents } from 'electron';
import { applyAlone, applyPendingRestore, patientRename, restoreReady } from './backup/apply.ts';
import type { ApplyResult } from './backup/apply.ts';
import { createBackupSession } from './backup/session.ts';
import type { BackupSession } from './backup/session.ts';
import { mergeAppOrder, orderedApps } from './app-order.ts';
import { APPS as ALL_APPS, enabledApps, findApp, loginItemRemoval } from './registry.ts';
import { DEMO_FLAG, DEMO_HIDDEN_APPS, demoArgs, demoRoot, resetDemo, seedDemoApps } from './demo.ts';
import type { AppEntry } from './registry.ts';
import { applyShortcuts, globalShortcutAction, normalizeAccelerator } from './global-shortcuts.ts';
import type { ShortcutStatus } from './global-shortcuts.ts';
import { createAppRuntimeManager } from './app-runtime.ts';
import type { AppRuntime } from './app-runtime.ts';
import { createFirstActivation } from './first-activation.ts';
import { ensureThemeWatch } from './theme-watch.ts';
import { neighbourAfterRemoval, nextDisabledApps, parseSetupSelection, shortcutsForEnabled } from './app-toggle.ts';
import { languageFrom, setLanguage } from '../../suite-ui/src/i18n/index.ts';
import type { Language } from '../../suite-ui/src/i18n/index.ts';
import { t } from './i18n/index.ts';
import { createSettingsStore, DEFAULT_SETTINGS, parseLanguageChoice, readLanguageChoice } from './settings.ts';
import type { LanguageChoice, SuiteSettings } from './settings.ts';
import { appViewVisible, createShell, isRailSender, parseWindowAction, shortcutAction } from './shell.ts';
import type { AppView, Shell } from './shell.ts';
import { createShutdown, instanceAction, QUIT_CAP_MS, shouldTakeOver, startApp, takeOverApp } from './lifecycle.ts';
import type { StartAppResult } from './lifecycle.ts';
import { findMissingFolders } from './folder-wait.ts';
import { migrateLegacyData, resolveDataLocation } from './portable.ts';
import { fallbackTheme, readTheme, resolveThemeUpdate, waitForThemeChange } from './theme-probe.ts';
import { placeWindow } from './window-placement.ts';
import { createSuiteTray } from './tray.ts';
import type { SuiteTrayApp } from './tray.ts';
import { IDLE_LOCK_CHOICES, SYSTEM_CLOCK } from './lock.ts';
import { createLockController } from './lock-controller.ts';
import type { LockController } from './lock-controller.ts';
import { actionArg, parseLaunch } from './launch-args.ts';
import type { LaunchAction } from './launch-args.ts';
import { MIN_QUERY_LENGTH, SEARCH_LIMIT, searchAll } from './search.ts';
import { DEFAULT_APPS_URI, syncFileAssociations } from './windows-integration.ts';
import { isErrorConsoleLevel, isRelevantLoadFailure, viewLabel } from './view-log.ts';
import type { ViewRole } from './view-log.ts';
import type { PinOutcome, RailState, RailTheme, SearchPart, SuiteOptions } from './suite-preload.ts';
import type { AppContext, AppModule, AppStatus, WindowAction } from './suite-contract.ts';

const APP_NAME = 'Sisifo';
const APP_USER_MODEL_ID = 'com.jaimealekos.sisifo';
/** Fondos iniciales de la ventana: `--bg-primary` de cada modo en suite-ui/src/theme/tokens.css. */
const BG_DARK = '#202020';
const BG_LIGHT = '#f2eee5';
/** Tope del registro de fallos antes de rotarlo. */
const LOG_MAX_BYTES = 1024 * 1024;
/** Reintento de arranque durante el take-over, en ms. */
const TAKE_OVER_INTERVAL_MS = 500;

/** Espera a que el Sísifo anterior suelte los datos antes de aplicar una restauración, en ms. */
const RESTORE_WAIT_MS = 20_000;

const DEFAULT_STATUS: AppStatus = { badge: 'none', detail: '' };

/** Sesión con datos de ejemplo: otra carpeta de datos y nada escrito en Windows. */
const demoMode = app.isPackaged && process.argv.includes(DEMO_FLAG);
const APPS = demoMode ? ALL_APPS.filter((entry) => !DEMO_HIDDEN_APPS.includes(entry.id)) : ALL_APPS;
/** Ajustes de la sesión normal: la demostración solo toma de ellos el idioma y el modo de color. */
let realSettingsFile: string | null = null;

// Sísifo empaquetado guarda todo (lo suyo y lo de cada app) en una sola carpeta: `datos\` junto
// a Sisifo.exe si es portátil, o %LOCALAPPDATA% si se instaló (ver portable.ts). Debe hacerse
// antes de fijar el nombre, del bloqueo de instancia única y de cualquier ruta.
const startupNotes: string[] = [];
/** Bloqueo de instancia única; null hasta pedirlo. */
let gotLock: boolean | null = null;
let installedByInstaller = false;
/** Resultado de la restauración pendiente al arrancar; se avisa con la ventana ya creada. */
let restoreResult: ApplyResult = { status: 'none' };
if (app.isPackaged) {
  const { root: realRoot, installed } = resolveDataLocation(process.execPath, process.env.LOCALAPPDATA);
  const dataRoot = demoMode ? demoRoot(realRoot) : realRoot;
  if (demoMode) {
    realSettingsFile = join(realRoot, APP_NAME, 'settings.json');
    // El bloqueo de instancia se toma sobre la carpeta de siempre, para que la demostración y la
    // sesión normal no convivan y `--quit` llegue a cualquiera de las dos.
    const realUserData = join(realRoot, APP_NAME);
    mkdirSync(realUserData, { recursive: true });
    app.setPath('userData', realUserData);
    gotLock = app.requestSingleInstanceLock();
  }
  installedByInstaller = installed;
  // Antes de abrir o crear nada en la carpeta de datos.
  if (!demoMode && restoreReady(dataRoot)) {
    try {
      const applied = applyAlone(dataRoot, () =>
        applyPendingRestore(dataRoot, { rename: patientRename(RESTORE_WAIT_MS) }),
      );
      // Otro Sísifo recién abierto la está aplicando: será él quien siga.
      if (applied === null) process.exit(0);
      restoreResult = applied;
    } catch (error) {
      // Los datos no están en su sitio: arrancar crearía unos vacíos. Se reanuda al volver a abrir.
      // Aún no se conoce el idioma.
      dialog.showErrorBox('Sísifo', `No se pudo terminar la restauración: ${describe(error)}\n\nCierra los programas que usen ${dataRoot} y abre Sísifo otra vez.`); // sin traducir
      process.exit(1);
    }
  }
  try {
    const names = [APP_NAME, ...APPS.map((entry) => entry.dataDirName)];
    const copied = installed || demoMode ? [] : migrateLegacyData(app.getPath('appData'), dataRoot, names).copied;
    if (copied.length > 0) {
      startupNotes.push(`Datos copiados de %APPDATA% a ${dataRoot}: ${copied.join(', ')}.`); // sin traducir
    }
  } catch (error) {
    startupNotes.push(`No se pudieron copiar los datos de %APPDATA% a ${dataRoot}: ${describe(error)}`); // sin traducir
  }
  app.setPath('appData', dataRoot);
  app.setPath('userData', join(dataRoot, APP_NAME));
}

app.setName(APP_NAME);

// El anfitrión registra de una vez los esquemas de todas las apps, antes de whenReady. Estos módulos
// solo dan sus esquemas: los que se usan se crean en `init`, con el idioma ya fijado, porque sus
// textos (entradas de bandeja) se traducen al crearlos.
protocol.registerSchemesAsPrivileged(APPS.flatMap((entry) => [...entry.create().schemes]));

/** Módulos vigentes: solo las apps puestas; al volver a poner una se crea de nuevo. */
const modules = new Map<string, AppModule>();

const settingsFile = join(app.getPath('appData'), 'Sisifo', 'settings.json');
const settingsStore = createSettingsStore(settingsFile, (message) => logLine(message));

/** Idioma en uso; el de Opciones se aplica en el siguiente arranque. */
let runningLanguage: Language = 'es';
const launchLanguage = readLanguageChoice(realSettingsFile ?? settingsFile);
// Con `--lang`, `navigator.language` vale lo mismo en todas las vistas: de ahí lo toman las apps.
if (launchLanguage !== 'system') app.commandLine.appendSwitch('lang', launchLanguage === 'es' ? 'es' : 'en-GB');

/** Con `system`, el primer idioma de Windows. Solo tras `app.whenReady()`. */
function resolveLanguage(choice: LanguageChoice): Language {
  return choice === 'system' ? languageFrom(app.getPreferredSystemLanguages()[0]) : choice;
}

let settings: SuiteSettings = structuredClone(DEFAULT_SETTINGS);
let suiteShell: Shell | null = null;
let mainWindow: Shell['window'] | null = null;
let activeApp: string | null = null;
/** Estado del último registro de atajos globales; se guarda en memoria, no en disco. */
let shortcutStatus: Record<string, ShortcutStatus> = {};
/** true mientras Opciones captura una combinación: Alt+N no cambia de app (debe llegar al cuadro). */
let capturingShortcut = false;
let quitting = false;
/** Las apps ya se pararon para colocar una copia restaurada: al salir no se paran otra vez. */
let appsStopped = false;
const runtimes = new Map<string, AppRuntime>();
let suiteTray: ReturnType<typeof createSuiteTray> | null = null;
const pendingSetup = new Set<string>();
/** Órdenes, ficheros y enlaces de Windows que esperan a que su app esté lista, por orden. */
const pendingLaunches = new Map<string, LaunchAction[]>();
/** Líneas de órdenes de otras instancias llegadas durante el arranque; null cuando ya se atienden al momento. */
let earlyLaunches: string[][] | null = [];
/** Bloqueo con PIN; se crea en `init`, con los ajustes ya leídos y antes de la ventana. */
let lock: LockController | null = null;
const firstActivation = createFirstActivation();
/** Copias de seguridad; se crea en `init`. */
let backup: BackupSession | null = null;
let finishingSetup = false;
/** Vistas ya enganchadas a `did-finish-load`: al volver a poner no se duplican oyentes. */
const loadedWired = new WeakSet<object>();
/** Instante del arranque de Sísifo: referencia de los reintentos de carpetas. */
let launchedAt = Date.now();
/** Apps con un take-over en curso: impide lanzar dos a la vez. */
const takeOverInProgress = new Set<string>();

const orchestrator = createAppRuntimeManager({
  runtimes,
  modules,
  findEntry: findApp,
  log: logLine,
  now: () => Date.now(),
  retryReference: () => launchedAt,
  isQuitting: () => quitting,
  startApp: (runtime) => startRuntimeApp(runtime),
  stopModule: async (module) => {
    await createShutdown([module], { log: logLine }).shutdown();
  },
  shutdownModules: (current, capMs) => createShutdown([...current], { capMs, log: logLine }).shutdown(),
  clearView: (id) => clearAppView(id),
  missingWorkFolders: (runtime) => missingWorkFolders(runtime),
  notify: () => sendState(),
  isActive: (id) => activeApp === id,
  activate: (id) => activateApp(id),
  afterLaunch: (id) => afterLaunch(id),
  onReady: (runtime) => onRuntimeReady(runtime),
  onAppAdded: () => refreshMenus(),
  onAppRemoved: () => refreshMenus(),
});

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// --- Registro de fallos ------------------------------------------------------

function logLine(message: string): void {
  const file = join(app.getPath('appData'), 'Sisifo', 'sisifo.log');
  try {
    if (existsSync(file) && statSync(file).size > LOG_MAX_BYTES) {
      const rotated = `${file}.1`;
      rmSync(rotated, { force: true });
      renameSync(file, rotated);
    }
    appendFileSync(file, `${new Date().toISOString()} ${message}\n`, 'utf8');
  } catch (error) {
    console.error('No se pudo escribir el registro de Sísifo:', error);
  }
}

/**
 * Deja en sisifo.log los fallos de una vista (rail o app): caída del proceso de render,
 * carga fallida, falta de respuesta y errores de consola. Robustez permanente: si una
 * vista se rompe con la ventana oculta, queda constancia aunque nadie la mire.
 */
function watchViewFailures(role: ViewRole, id: string, view: WebContents): void {
  const label = viewLabel(role, id);
  view.on('render-process-gone', (_event, details) => {
    logLine(`${label}: el proceso de render se cayó (${details.reason}, código ${details.exitCode}).`);
  });
  view.on('unresponsive', () => {
    logLine(`${label}: no responde.`);
  });
  view.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isRelevantLoadFailure(errorCode, isMainFrame)) return;
    logLine(`${label}: fallo al cargar «${validatedURL}» (${errorCode} ${errorDescription}).`);
  });
  view.on('console-message', (details) => {
    if (!isErrorConsoleLevel(details.level)) return;
    logLine(`${label}: consola de error: ${details.message} (${details.sourceId}:${details.lineNumber}).`);
  });
}

// --- Estado hacia el rail ----------------------------------------------------

/** Todas las apps del registro, en el orden elegido por el usuario. */
function allApps(): AppEntry[] {
  return orderedApps(APPS, settings.appOrder);
}

function currentEnabled(): AppEntry[] {
  return enabledApps(allApps(), settings.disabledApps);
}

/** Guarda el orden pedido por la barra; siempre responde con el estado vigente. */
function reorderApps(visible: unknown): void {
  const next = mergeAppOrder(
    allApps().map((entry) => entry.id),
    currentEnabled().map((entry) => entry.id),
    visible,
  );
  if (next === null) {
    logLine('Se rechazó un orden de apps que no corresponde a las apps puestas.');
  } else {
    settings.appOrder = next;
    settingsStore.scheduleSave(settings);
    refreshMenus();
  }
  sendState();
}

function buildState(): RailState {
  return {
    onboarded: settings.onboarded,
    apps: currentEnabled().map((entry) => {
      const runtime = runtimes.get(entry.id);
      return {
        id: entry.id,
        name: t(entry.name),
        icon: entry.icon,
        titlebarHeight: entry.titlebarHeight,
        status: runtime?.status ?? DEFAULT_STATUS,
        locked: runtime?.state === 'locked',
        starting: runtime === undefined || runtime.state === 'starting',
        ...(runtime?.lockedPid !== undefined ? { lockedPid: runtime.lockedPid } : {}),
        ...(runtime?.error !== undefined ? { error: runtime.error } : {}),
        ...(runtime?.state === 'waiting'
          ? {
              waiting: {
                folders: runtime.missingFolders ?? [],
                retryAt: runtime.retryAt ?? null,
                checking: runtime.checking === true,
              },
            }
          : {}),
      };
    }),
    active: activeApp,
    pinLocked: lock?.locked === true ? { retryAt: lock.retryAt() } : null,
    demo: demoMode,
  };
}

/** Aviso breve en la barra, ya traducido. */
function sendNotice(message: string): void {
  suiteShell?.rail.webContents.send('sisifo:notice', message);
}

function sendState(): void {
  suiteShell?.rail.webContents.send('sisifo:state', buildState());
}

function pushTheme(id: string, force = false): void {
  if (suiteShell === null) return;
  const runtime = runtimes.get(id);
  const view = suiteShell.views.get(id);
  const fallback = fallbackTheme(settings.lastThemeByApp[id] ?? settings.lastTheme, settings.colorScheme);
  const read = runtime?.state === 'ready' && view !== undefined ? readTheme(view.webContents) : Promise.resolve(null);
  void read.then((theme) => {
    const update = resolveThemeUpdate(id, activeApp, theme, fallback, settings.lastThemeByApp[id], force);
    if (update.action !== 'send') return;
    if (update.persist !== null) {
      settings.lastTheme = update.persist;
      settings.lastThemeByApp[id] = update.persist;
      settingsStore.scheduleSave(settings);
    }
    const message: RailTheme = { mode: update.message.mode, vars: update.message.vars };
    suiteShell?.rail.webContents.send('sisifo:theme', message);
  });
}

// --- Ventana ----------------------------------------------------------------

function showWindow(): void {
  if (suiteShell === null) return;
  if (mainWindow?.isMinimized()) mainWindow.restore();
  if (settings.window.maximized && mainWindow !== null && !mainWindow.isMaximized()) mainWindow.maximize();
  suiteShell.show();
}

function applyWindowAction(action: WindowAction): void {
  if (mainWindow === null) return;
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else {
    // Cerrar oculta la ventana: Sísifo sigue en la bandeja hasta «Salir».
    mainWindow.hide();
  }
}

function captureWindowState(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getNormalBounds();
  settings.window = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, maximized: mainWindow.isMaximized() };
  settingsStore.scheduleSave(settings);
}

// --- Contexto por app -------------------------------------------------------

function rendererIndex(entry: AppEntry): string {
  return join(process.resourcesPath, 'apps', entry.id, entry.rendererDir, 'index.html');
}

function buildContext(runtime: AppRuntime, view: AppView): AppContext {
  const { entry } = runtime;
  return {
    dataDir: join(app.getPath('appData'), entry.dataDirName),
    assetsDir: join(process.resourcesPath, 'apps', entry.id, 'assets'),
    embedded: true,
    session: view.session,
    webContents: () => (view.webContents.isDestroyed() ? null : view.webContents),
    window: () => (mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null),
    windowAction: applyWindowAction,
    showApp: () => {
      showWindow();
      activateApp(entry.id);
    },
    setStatus: (status) => {
      runtime.status = status;
      sendState();
    },
    // El arranque con Windows es un ajuste de Sísifo (menú → Opciones); las apps no lo tocan.
    setLoginItem: () => {},
    locked: () => lock?.locked === true,
  };
}

// --- Cambio de app y atajos --------------------------------------------------

function activateApp(id: string): void {
  if (suiteShell === null) return;
  if (!currentEnabled().some((entry) => entry.id === id)) return;
  // Puesta pero aún sin runtime: su parada anterior no ha acabado; se activará sola al arrancar.
  const runtime = runtimes.get(id);
  // Con el PIN puesto solo se apunta cuál es: la enseña `onUnlock`.
  if (lock?.locked !== true && runtime !== undefined && appViewVisible(runtime.state)) {
    if (!suiteShell.activate(id)) return;
  } else {
    // Sin runtime, arrancando, bloqueada o con error: manda lo que pinta la suite (pantalla 3 o error).
    suiteShell.hideApps();
  }
  firstActivation.clear();
  activeApp = id;
  settings.activeApp = id;
  settingsStore.scheduleSave(settings);
  sendState();
  pushTheme(id, true);
}

/** Atajo global de una app: la trae al frente, o oculta Sísifo a la bandeja si ya la muestra delante. */
function bringToFront(id: string): void {
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    const snapshot = {
      visible: mainWindow.isVisible(),
      minimized: mainWindow.isMinimized(),
      focused: mainWindow.isFocused(),
      activeApp,
    };
    if (globalShortcutAction(snapshot, id) === 'hide') {
      suiteShell?.hide();
      return;
    }
  }
  showWindow();
  if (mainWindow !== null) {
    mainWindow.focus();
    if (!mainWindow.isFocused()) app.focus({ steal: true });
  }
  activateApp(id);
}

function applyGlobalShortcuts(): void {
  if (demoMode) return;
  shortcutStatus = applyShortcuts(
    globalShortcut,
    shortcutsForEnabled(APPS, settings.disabledApps, settings.globalShortcuts),
    bringToFront,
  );
}

/** Completa las apps activas sin atajo guardado con Ctrl+Alt+Shift+n, según su orden en el rail. */
function fillDefaultShortcuts(): boolean {
  let added = false;
  currentEnabled().forEach((entry, index) => {
    if (settings.globalShortcuts[entry.id] === undefined) {
      settings.globalShortcuts[entry.id] = `Ctrl+Alt+Shift+${index + 1}`;
      added = true;
    }
  });
  return added;
}

/** Oculta las apps y deja solo la pantalla del PIN, a toda la ventana. */
function showLockScreen(): void {
  if (suiteShell === null) return;
  suiteShell.hideApps();
  suiteShell.setOverlay(true);
  suiteShell.focusRail();
  // Opciones se desmonta y su «fin de captura» ya no se atiende: se da por terminada aquí.
  if (capturingShortcut) {
    capturingShortcut = false;
    applyGlobalShortcuts();
  }
  sendState();
}

function leaveLockScreen(): void {
  suiteShell?.setOverlay(false);
  if (activeApp !== null) activateApp(activeApp);
  else sendState();
}

/** Abre el cuadro de búsqueda en la vista de la suite, con el foco en ella. */
function openSearch(): void {
  if (suiteShell === null || !settings.onboarded) return;
  suiteShell.focusRail();
  suiteShell.rail.webContents.send('sisifo:open-search');
}

function onBeforeInput(event: { preventDefault(): void }, input: Input, fromRailView: boolean): void {
  if (lock?.locked === true || (capturingShortcut && fromRailView)) return;
  const action = shortcutAction(input, currentEnabled().map((entry) => entry.id), activeApp);
  if (action === null) return;
  if (action.kind === 'focus-rail' && fromRailView) {
    // Ctrl+F6 ya en el rail: lo resuelve el renderer devolviendo el foco a la app (§7.3).
    return;
  }
  event.preventDefault();
  if (action.kind === 'activate') activateApp(action.id);
  else if (action.kind === 'search') openSearch();
  else {
    // Foco a la vista del rail y aviso al renderer para que enfoque la app activa (§7.3).
    suiteShell?.focusRail();
    suiteShell?.rail.webContents.send('sisifo:focus-rail');
  }
}

// --- Tema -------------------------------------------------------------------

const themeWatchDeps = {
  waitForChange: (view: AppView) => waitForThemeChange(view.webContents),
  isDestroyed: (view: AppView) => view.webContents.isDestroyed(),
  isCurrent: (runtime: { entry: { id: string } }) => {
    const current = runtimes.get(runtime.entry.id);
    return !quitting && current !== undefined && current === runtime;
  },
  isActive: (id: string) => activeApp === id,
  onThemeChanged: (id: string) => pushTheme(id),
  log: logLine,
};

function wireAppView(runtime: AppRuntime, view: AppView): void {
  if (runtime.wired) return;
  runtime.wired = true;
  if (!loadedWired.has(view.webContents)) {
    loadedWired.add(view.webContents);
    view.webContents.on('did-finish-load', () => {
      const current = runtimes.get(view.id);
      if (current === undefined) return;
      if (activeApp === view.id) pushTheme(view.id, true);
      // Si el observador se cayó (recarga de la vista), se reinstala.
      ensureThemeWatch(current, view, themeWatchDeps);
    });
  }
  ensureThemeWatch(runtime, view, themeWatchDeps);
}

// --- Arranque con Windows ---------------------------------------------------

function applyLoginItem(): void {
  if (demoMode) return;
  try {
    app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, args: ['--hidden'] });
    // Quita el arranque de las apps independientes que lo declaren (Memento).
    for (const entry of APPS) {
      const removal = loginItemRemoval(entry);
      if (removal !== null) {
        app.setLoginItemSettings({ openAtLogin: false, path: removal.path, name: removal.name });
      }
    }
  } catch (error) {
    logLine(`No se pudo ajustar el arranque con Windows: ${describe(error)}`);
  }
}

// --- Acceso en el menú Inicio -------------------------------------------------

/**
 * Escribe (o reescribe) el acceso «Sísifo» del menú Inicio del usuario apuntando a este
 * ejecutable. Se hace en cada arranque, como el arranque con Windows: tras formatear basta
 * abrir Sísifo una vez desde su carpeta para que vuelva a aparecer.
 */
function applyStartMenuShortcut(): void {
  // app.getPath('appData') apunta a la carpeta portátil: el menú Inicio está en el %APPDATA% real.
  const roaming = process.env.APPDATA;
  // Con instalador, el acceso lo pone y lo quita él.
  if (!app.isPackaged || demoMode || installedByInstaller || roaming === undefined) return;
  const link = join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Sísifo.lnk'); // sin traducir
  try {
    const written = electronShell.writeShortcutLink(link, 'create', {
      target: process.execPath,
      cwd: join(process.execPath, '..'),
      description: t('Sísifo: correo, agenda, notas y tareas'),
      icon: process.execPath,
      iconIndex: 0,
    });
    if (!written) logLine(`No se pudo crear el acceso del menú Inicio en ${link}.`);
  } catch (error) {
    logLine(`No se pudo crear el acceso del menú Inicio: ${describe(error)}`);
  }
}

// --- Lo que llega de Windows ---------------------------------------------------

/** Apps puestas con sus acciones, para la bandeja y la barra de tareas. */
function menuApps(): SuiteTrayApp[] {
  if (!settings.onboarded) return [];
  return currentEnabled().map((entry) => ({
    id: entry.id,
    name: t(entry.name),
    trayEntries: modules.get(entry.id)?.trayEntries ?? [],
  }));
}

/** Rehace el menú de la bandeja y las tareas del clic derecho en la barra de Windows. */
function refreshMenus(): void {
  suiteTray?.setMenu();
  if (!app.isPackaged || demoMode) return;
  app.setUserTasks(
    menuApps().flatMap((entry) =>
      entry.trayEntries.map((item) => ({
        program: process.execPath,
        arguments: actionArg(entry.id, item.id),
        title: item.label,
        description: `${entry.name}: ${item.label}`,
        iconPath: process.execPath,
        iconIndex: 0,
      })),
    ),
  );
}

/** Atiende lo que pide una línea de órdenes; false si no pide nada. */
function handleLaunch(argv: readonly string[]): boolean {
  if (demoMode || !settings.onboarded) return false;
  const action = parseLaunch(argv.slice(1), { apps: menuApps(), exists: existsSync });
  if (action === null) return false;
  showWindow();
  lock?.whenUnlocked(() => dispatchLaunch(action));
  return true;
}

function dispatchLaunch(action: LaunchAction): void {
  const { appId } = action;
  if (!currentEnabled().some((entry) => entry.id === appId)) {
    const name = t(findApp(appId)?.name ?? appId);
    sendNotice(t('Para abrirlo, pon antes {app} en Opciones.', { app: name }));
    return;
  }
  activateApp(appId);
  pendingLaunches.set(appId, [...(pendingLaunches.get(appId) ?? []), action]);
  const runtime = runtimes.get(appId);
  if (runtime?.state === 'ready') deliverLaunches(runtime);
}

function deliverLaunches(runtime: AppRuntime): void {
  const { id } = runtime.entry;
  const actions = pendingLaunches.get(id) ?? [];
  pendingLaunches.delete(id);
  for (const action of actions) {
    if (action.kind === 'command') runtime.module.command(action.entryId);
    else void openTarget(runtime, action.target);
  }
}

async function openTarget(runtime: AppRuntime, target: string): Promise<void> {
  try {
    if (runtime.module.openTarget === undefined) throw new Error(t('Esta app no abre ficheros.'));
    await runtime.module.openTarget(target);
  } catch (error) {
    logLine(`«${runtime.entry.id}» no pudo abrir lo que pidió Windows: ${describe(error)}`);
    sendNotice(describe(error));
  }
}

/** Ejecuta reg.exe sin ventana y con los argumentos en lista; devuelve su código de salida. */
function runReg(args: readonly string[]): Promise<number> {
  const reg = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  return new Promise((resolve, reject) => {
    execFile(reg, [...args], { windowsHide: true }, (error) => {
      if (error === null) resolve(0);
      else if (typeof error.code === 'number') resolve(error.code);
      else reject(error);
    });
  });
}

/** Los cambios del registro van de uno en uno: encender y apagar deprisa no se cruzan. */
let associationQueue: Promise<void> = Promise.resolve();

function applyFileAssociations(): void {
  if (!app.isPackaged || demoMode) return;
  associationQueue = associationQueue.then(async () => {
    try {
      await syncFileAssociations(settings.openWith, process.execPath, runReg);
    } catch (error) {
      logLine(`No se pudo cambiar «Abrir desde otros programas»: ${describe(error)}`);
      sendNotice(t('Windows no ha dejado cambiar los programas con los que se abren los ficheros.'));
    }
  });
}

// --- Buscar en todo -----------------------------------------------------------

/** Lanza la consulta y devuelve a qué apps ha preguntado; las respuestas van por `sisifo:search-part`. */
function runSearch(raw: unknown): string[] {
  if (raw === null || typeof raw !== 'object') return [];
  const { seq, query } = raw as { seq?: unknown; query?: unknown };
  if (typeof seq !== 'number' || typeof query !== 'string') return [];
  const sources = currentEnabled().flatMap((entry) => {
    const runtime = runtimes.get(entry.id);
    if (runtime?.state !== 'ready' || runtime.module.search === undefined) return [];
    const { module } = runtime;
    return [{ id: entry.id, name: t(entry.name), ready: true, search: (text: string, limit: number) => module.search!(text, limit) }];
  });
  // También con una consulta corta: así se descartan las respuestas pendientes de la anterior.
  void searchAll(sources, query, SEARCH_LIMIT, ({ appId, results, error, cause }) => {
    if (cause !== undefined) logLine(`«${appId}» no pudo buscar: ${cause}`);
    const part: SearchPart = { seq, appId, results, failed: error !== undefined };
    suiteShell?.rail.webContents.send('sisifo:search-part', part);
  });
  return query.trim().length < MIN_QUERY_LENGTH ? [] : sources.map(({ id }) => id);
}

async function openSearchResult(raw: unknown): Promise<void> {
  if (raw === null || typeof raw !== 'object') return;
  const { appId, id } = raw as { appId?: unknown; id?: unknown };
  if (typeof appId !== 'string' || typeof id !== 'string') return;
  const runtime = runtimes.get(appId);
  if (runtime?.state !== 'ready' || runtime.module.openResult === undefined) return;
  activateApp(appId);
  try {
    await runtime.module.openResult(id);
  } catch (error) {
    logLine(`«${appId}» no pudo abrir un resultado de la búsqueda: ${describe(error)}`);
    sendNotice(describe(error));
  }
}

// --- Arranque de cada app y espera de carpetas -------------------------------

/** Arranca el módulo y carga su renderer: primitiva que usa el orquestador. */
function startRuntimeApp(runtime: AppRuntime): Promise<StartAppResult> {
  const view = suiteShell?.views.get(runtime.entry.id);
  if (view === undefined) {
    return Promise.resolve({ state: 'error', error: t('La vista de la app no está disponible.') });
  }
  return startApp({
    module: runtime.module,
    context: buildContext(runtime, view),
    loadRenderer: () => view.webContents.loadFile(rendererIndex(runtime.entry)),
  });
}

/** Deja la vista de una app quitada en blanco. */
async function clearAppView(id: string): Promise<void> {
  const view = suiteShell?.views.get(id);
  if (view === undefined) return;
  try {
    await view.webContents.loadURL('about:blank');
  } catch (error) {
    logLine(`No se pudo limpiar la vista de «${id}»: ${describe(error)}`);
  }
}

/** App lista: engancha su vista y entrega la orden de configuración pendiente. */
function onRuntimeReady(runtime: AppRuntime): void {
  const view = suiteShell?.views.get(runtime.entry.id);
  if (view === undefined) return;
  wireAppView(runtime, view);
  deliverPendingSetup(runtime);
  deliverLaunches(runtime);
}

/** Carpetas de trabajo de la app que no responden; si no se pueden leer sus ajustes, ninguna. */
async function missingWorkFolders(runtime: AppRuntime): Promise<string[]> {
  let folders: string[];
  try {
    folders = await runtime.module.workFolders(join(app.getPath('appData'), runtime.entry.dataDirName));
  } catch (error) {
    logLine(`No se pudieron leer las carpetas de trabajo de «${runtime.entry.id}»: ${describe(error)}`);
    return [];
  }
  return findMissingFolders(folders);
}

/** Tras un lanzamiento: avisa al rail y activa la app si es la activa o la primera elegida. */
function afterLaunch(id: string): void {
  const runtime = runtimes.get(id);
  if (activeApp === id) {
    activateApp(id);
    return;
  }
  if (runtime !== undefined) {
    const first = firstActivation.afterLaunch(id, runtime.state, activeApp);
    if (first !== null) {
      activateApp(first);
      return;
    }
  }
  sendState();
}

// --- Quitar y poner apps en caliente ------------------------------------------

/** Aplica `enabledApps: {id: boolean}`: rechaza dejar la suite sin apps. */
function applyEnabledPatch(raw: unknown): void {
  if (!settings.onboarded) return;
  if (raw === null || typeof raw !== 'object') return;
  const patch = raw as Record<string, unknown>;
  const valid = Object.entries(patch).some(
    ([id, value]) => typeof value === 'boolean' && APPS.some((entry) => entry.id === id),
  );
  if (!valid) return;
  const next = nextDisabledApps(APPS, settings.disabledApps, patch);
  if (next === null) return;
  const beforeEnabled = new Set(currentEnabled().map((entry) => entry.id));
  const enabledEntries = enabledApps(allApps(), next);
  const enabledIds = new Set(enabledEntries.map((entry) => entry.id));
  const changed = APPS.filter((entry) => beforeEnabled.has(entry.id) !== enabledIds.has(entry.id)).map(
    (entry) => entry.id,
  );
  if (changed.length === 0) return;

  settings.disabledApps = next;
  settingsStore.scheduleSave(settings);
  for (const id of changed) {
    if (enabledIds.has(id)) continue;
    const runtime = runtimes.get(id);
    if (runtime?.retryTimer !== undefined) {
      clearTimeout(runtime.retryTimer);
      runtime.retryTimer = undefined;
    }
    pendingSetup.delete(id);
    pendingLaunches.delete(id);
  }
  if (activeApp !== null && !enabledIds.has(activeApp)) {
    const neighbour = neighbourAfterRemoval(allApps(), enabledEntries, activeApp);
    if (neighbour !== undefined) activateApp(neighbour.id);
  }
  sendState();
  if (!capturingShortcut) applyGlobalShortcuts();
  for (const id of changed) orchestrator.requestEnabled(id, enabledIds.has(id));
  refreshMenus();
}

// --- Opciones de Sísifo -------------------------------------------------------

function currentOptions(): SuiteOptions {
  const enabledIds = new Set(currentEnabled().map((entry) => entry.id));
  return {
    startWithWindows: settings.startWithWindows,
    colorScheme: settings.colorScheme,
    language: settings.language,
    restartNeeded: resolveLanguage(settings.language) !== runningLanguage,
    globalShortcuts: { ...settings.globalShortcuts },
    shortcutStatus: { ...shortcutStatus },
    apps: allApps().map((entry) => ({
      id: entry.id,
      name: t(entry.name),
      icon: entry.icon,
      role: t(entry.role),
      enabled: enabledIds.has(entry.id),
      setupLabel: entry.setup === undefined ? null : t(entry.setup.label),
    })),
    pin: { enabled: settings.pin !== null, idleMinutes: settings.pinIdleMinutes },
    openWith: settings.openWith,
  };
}

/** Aplica un parche de atajos (solo las apps activas) y dice si cambió algo. */
function updateShortcuts(patch: unknown): boolean {
  if (patch === null || typeof patch !== 'object') return false;
  const raw = (patch as Record<string, unknown>).globalShortcuts;
  if (raw === null || typeof raw !== 'object') return false;
  const enabledIds = new Set(currentEnabled().map((entry) => entry.id));
  let changed = false;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'string' || !enabledIds.has(id)) continue;
    const next = value === '' ? '' : (normalizeAccelerator(value) ?? value);
    if (settings.globalShortcuts[id] === next) continue;
    settings.globalShortcuts[id] = next;
    changed = true;
  }
  return changed;
}

function updateOptions(patch: unknown): SuiteOptions {
  if (patch !== null && typeof patch === 'object') {
    const record = patch as Record<string, unknown>;
    applyEnabledPatch(record.enabledApps);
    const value = record.startWithWindows;
    if (typeof value === 'boolean' && value !== settings.startWithWindows) {
      settings.startWithWindows = value;
      if (settings.onboarded) applyLoginItem();
      settingsStore.scheduleSave(settings);
    }
    const colorScheme = record.colorScheme;
    if ((colorScheme === 'dark' || colorScheme === 'light') && colorScheme !== settings.colorScheme) {
      settings.colorScheme = colorScheme;
      nativeTheme.themeSource = colorScheme;
      settingsStore.scheduleSave(settings);
      // El rail solo cambia con pushTheme: sin app activa lista, recibe el modo nuevo sin variables.
      if (activeApp !== null) pushTheme(activeApp, true);
      else suiteShell?.rail.webContents.send('sisifo:theme', fallbackTheme(null, colorScheme));
    }
    if (record.language !== undefined) {
      const language = parseLanguageChoice(record.language);
      if (language !== settings.language) {
        settings.language = language;
        settingsStore.scheduleSave(settings);
      }
    }
    const idleMinutes = (record.pin as { idleMinutes?: unknown } | null | undefined)?.idleMinutes;
    const choice = IDLE_LOCK_CHOICES.find((minutes) => minutes === idleMinutes);
    if (choice !== undefined && choice !== settings.pinIdleMinutes) void lock?.setIdleMinutes(choice);
    if (typeof record.openWith === 'boolean' && record.openWith !== settings.openWith) {
      settings.openWith = record.openWith;
      settingsStore.scheduleSave(settings);
      applyFileAssociations();
    }
    if (updateShortcuts(patch)) {
      applyGlobalShortcuts();
      settingsStore.scheduleSave(settings);
    }
  }
  return currentOptions();
}

// --- Configuración inicial de apps y bienvenida -------------------------------

function deliverPendingSetup(runtime: AppRuntime): void {
  if (runtime.state !== 'ready') return;
  const id = runtime.entry.id;
  if (!pendingSetup.delete(id)) return;
  const setup = runtime.entry.setup;
  if (setup === undefined) return;
  try {
    runtime.module.command(setup.command);
  } catch (error) {
    logLine(`La orden de configuración de «${id}» falló: ${describe(error)}`);
  }
}

/** Manda `app-setup` a una app lista o la guarda hasta que termine de arrancar. */
function requestAppSetup(id: string): void {
  const entry = findApp(id);
  if (entry === undefined || entry.setup === undefined) return;
  if (!currentEnabled().some((candidate) => candidate.id === id)) return;
  const runtime = runtimes.get(id);
  if (runtime !== undefined && runtime.state === 'ready') {
    try {
      runtime.module.command(entry.setup.command);
    } catch (error) {
      logLine(`La orden de configuración de «${id}» falló: ${describe(error)}`);
    }
    return;
  }
  pendingSetup.add(id);
}

async function finishSetup(raw: unknown): Promise<void> {
  if (settings.onboarded || finishingSetup) return;
  const selection = parseSetupSelection(raw, APPS.map((entry) => entry.id));
  if (selection === null) throw new Error(t('La elección de la bienvenida no es válida.'));
  finishingSetup = true;
  try {
    const chosen = new Set(selection.apps);
    settings.onboarded = true;
    settings.disabledApps = APPS.filter((entry) => !chosen.has(entry.id)).map((entry) => entry.id);
    settings.startWithWindows = selection.startWithWindows;
    await settingsStore.save(settings);
    applyLoginItem();
    applyGlobalShortcuts();
    refreshMenus();
    launchedAt = Date.now();
    const first = APPS.find((entry) => chosen.has(entry.id));
    if (first !== undefined) firstActivation.request(first.id);
    for (const entry of APPS) {
      if (chosen.has(entry.id)) orchestrator.requestEnabled(entry.id, true);
    }
    sendState();
  } finally {
    finishingSetup = false;
  }
}

// --- Take-over --------------------------------------------------------------

async function takeOver(id: string): Promise<void> {
  if (suiteShell === null) return;
  const runtime = runtimes.get(id);
  if (runtime === undefined || !orchestrator.isCurrent(runtime)) return;
  if (!shouldTakeOver(runtime.state, takeOverInProgress.has(id))) return;
  takeOverInProgress.add(id);
  // Repone el estado antes de empezar: el error del intento anterior no debe sobrevivir.
  runtime.state = 'starting';
  runtime.status = DEFAULT_STATUS;
  runtime.error = undefined;
  sendState();
  try {
    await takeOverApp({
      quitStandalone: () => {
        const exe = runtime.entry.standaloneExe;
        if (exe === undefined) return Promise.resolve();
        return new Promise<void>((resolve, reject) => {
          const child = spawn(exe, ['--quit'], { detached: true, stdio: 'ignore' });
          child.once(
            'error',
            (error) =>
              reject(
                new Error(t('No se pudo cerrar «{name}»: {error}', { name: id, error: describe(error) })),
              ),
          );
          child.once('spawn', () => {
            child.unref();
            resolve();
          });
        });
      },
      tryStart: async () => {
        await orchestrator.runExclusive(id, async () => {
          if (!orchestrator.isRunnable(runtime)) {
            throw new Error(t('La app se ha quitado durante el take-over.'));
          }
          runtime.state = 'starting';
          sendState();
          const result = await startRuntimeApp(runtime);
          if (!orchestrator.isRunnable(runtime)) {
            throw new Error(t('La app se ha quitado durante el take-over.'));
          }
          if (result.state !== 'ready') {
            throw new Error(
              result.state === 'locked' ? t('La app independiente sigue abierta.') : result.error,
            );
          }
          runtime.state = 'ready';
          runtime.lockedPid = undefined;
          runtime.error = undefined;
          onRuntimeReady(runtime);
        });
      },
      timeoutMs: settings.independentCloseTimeoutMs,
      intervalMs: TAKE_OVER_INTERVAL_MS,
      now: () => Date.now(),
      sleep: async (ms) => {
        if (!orchestrator.isRunnable(runtime)) {
          throw new Error(t('La app se ha quitado durante el take-over.'));
        }
        await new Promise((resolve) => setTimeout(resolve, ms));
        if (!orchestrator.isRunnable(runtime)) {
          throw new Error(t('La app se ha quitado durante el take-over.'));
        }
      },
    });
    if (!orchestrator.isRunnable(runtime)) return;
    activateApp(id);
  } catch (error) {
    if (!orchestrator.isRunnable(runtime)) return;
    runtime.state = 'error';
    runtime.error = describe(error);
    runtime.status = { badge: 'error', detail: runtime.error };
    logLine(`No se pudo tomar el control de «${id}»: ${runtime.error}`);
    sendState();
  } finally {
    takeOverInProgress.delete(id);
  }
}

// --- IPC de la suite --------------------------------------------------------

/** Petición de la barra que no puede atenderse con el PIN puesto: casi todas. */
function fromRail(event: { sender: unknown; senderFrame: unknown }): boolean {
  return lock?.locked !== true && fromRailEvenLocked(event);
}

/** Petición de la barra que también vale con el PIN puesto. */
function fromRailEvenLocked(event: { sender: unknown; senderFrame: unknown }): boolean {
  if (suiteShell === null) return false;
  return isRailSender(event.sender, event.senderFrame, {
    webContents: suiteShell.rail.webContents,
    mainFrame: suiteShell.rail.webContents.mainFrame,
  });
}

function readVersions(): { version: string; versions: unknown } {
  let versions: unknown = null;
  try {
    versions = JSON.parse(readFileSync(join(process.resourcesPath, 'versions.json'), 'utf8'));
  } catch {
    versions = null;
  }
  return { version: app.getVersion(), versions };
}

function registerIpc(): void {
  ipcMain.on('sisifo:activate', (event, id: unknown) => {
    if (fromRail(event) && typeof id === 'string') activateApp(id);
  });
  ipcMain.on('sisifo:reorder-apps', (event, ids: unknown) => {
    if (fromRail(event)) reorderApps(ids);
  });
  ipcMain.on('sisifo:overlay', (event, on: unknown) => {
    // Con el PIN puesto, la barra tapa toda la ventana pida lo que pida.
    if (fromRail(event)) suiteShell?.setOverlay(on === true);
  });
  ipcMain.on('sisifo:quit', (event) => {
    if (fromRailEvenLocked(event)) void quitSuite();
  });
  ipcMain.on('sisifo:restart', (event) => {
    if (fromRail(event)) void restartSuite();
  });
  ipcMain.on('sisifo:set-demo', (event, on: unknown) => {
    if (fromRail(event)) void restartSuite(on === true);
  });
  ipcMain.on('sisifo:take-over', (event, id: unknown) => {
    if (fromRail(event) && typeof id === 'string') void takeOver(id);
  });
  ipcMain.on('sisifo:retry-folders', (event, id: unknown) => {
    if (fromRail(event) && typeof id === 'string') void orchestrator.retry(id);
  });
  ipcMain.on('sisifo:start-anyway', (event, id: unknown) => {
    if (fromRail(event) && typeof id === 'string') void orchestrator.startAnyway(id);
  });
  ipcMain.handle('sisifo:search', (event, payload: unknown) => {
    if (!fromRail(event)) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return runSearch(payload);
  });
  ipcMain.on('sisifo:open-result', (event, payload: unknown) => {
    if (fromRail(event)) void openSearchResult(payload);
  });
  ipcMain.handle('sisifo:unlock', (event, pin: unknown): Promise<PinOutcome> => {
    if (!fromRailEvenLocked(event) || lock === null) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return lock.unlock(typeof pin === 'string' ? pin : '');
  });
  ipcMain.handle('sisifo:set-pin', (event, payload: unknown): Promise<PinOutcome> => {
    if (!fromRail(event) || lock === null) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    const { current, next } = (payload ?? {}) as { current?: unknown; next?: unknown };
    // Solo un null expreso quita el PIN: un dato que falta o es de otro tipo no puede hacerlo.
    if (next !== null && typeof next !== 'string') throw new Error('Petición IPC rechazada: el PIN nuevo no es válido.');
    return lock.setPin(typeof current === 'string' ? current : null, next);
  });
  ipcMain.handle('sisifo:create-backup', (event, includeSecrets: unknown) => {
    if (!fromRail(event) || backup === null) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return backup.create(includeSecrets === true);
  });
  ipcMain.on('sisifo:cancel-backup', (event) => {
    if (fromRail(event)) backup?.cancel();
  });
  ipcMain.handle('sisifo:choose-restore', (event) => {
    if (!fromRail(event) || backup === null) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return backup.choose();
  });
  ipcMain.handle('sisifo:restore', (event) => {
    if (!fromRail(event) || backup === null) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return backup.restore();
  });
  ipcMain.on('sisifo:open-default-apps', (event) => {
    if (fromRail(event)) openExternal(DEFAULT_APPS_URI);
  });
  ipcMain.handle('sisifo:get-state', (event) => {
    if (!fromRailEvenLocked(event)) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return buildState();
  });
  ipcMain.on('sisifo:app-setup', (event, id: unknown) => {
    if (fromRail(event) && typeof id === 'string') requestAppSetup(id);
  });
  ipcMain.handle('sisifo:finish-setup', async (event, payload: unknown) => {
    if (!fromRail(event)) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    await finishSetup(payload);
  });
  ipcMain.handle('sisifo:get-options', (event) => {
    if (!fromRail(event)) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return currentOptions();
  });
  ipcMain.handle('sisifo:set-options', (event, patch: unknown) => {
    if (!fromRail(event)) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return updateOptions(patch);
  });
  ipcMain.on('sisifo:shortcut-capture', (event, on: unknown) => {
    if (!fromRail(event)) return;
    capturingShortcut = on === true;
    if (capturingShortcut) globalShortcut.unregisterAll();
    else applyGlobalShortcuts();
  });
  ipcMain.on('sisifo:window', (event, action: unknown) => {
    if (!fromRailEvenLocked(event)) return;
    const parsed = parseWindowAction(action);
    if (parsed !== null) applyWindowAction(parsed);
  });
  ipcMain.handle('sisifo:about', (event) => {
    if (!fromRail(event)) throw new Error('Petición IPC rechazada: no procede de la vista de la suite.');
    return readVersions();
  });
}

// --- Copia de seguridad -----------------------------------------------------

/** Carpetas de trabajo de todas las apps, también las quitadas: sus datos siguen ahí. */
async function allWorkFolders(): Promise<{ app: string; path: string }[]> {
  const lists = await Promise.all(
    APPS.map(async (entry) => {
      const module = modules.get(entry.id) ?? entry.create();
      const dataDir = join(app.getPath('appData'), entry.dataDirName);
      const folders = await (module.backupFolders?.(dataDir) ?? module.workFolders(dataDir));
      return folders.map((path) => ({ app: entry.dataDirName, path }));
    }),
  );
  return lists.flat();
}

function createBackups(window: Shell['window']): BackupSession {
  const filters = [{ name: 'ZIP', extensions: ['zip'] }];
  return createBackupSession({
    available: app.isPackaged && !demoMode,
    dataRoot: app.getPath('appData'),
    documentsDir: app.getPath('documents'),
    suiteVersion: app.getVersion(),
    now: () => Date.now(),
    freeSpace: async (path) => {
      const { bavail, bsize } = await statfs(path);
      return bavail * bsize;
    },
    workFolders: allWorkFolders,
    flush: async () => {
      const silent: string[] = [];
      await Promise.all(
        [...modules].map(async ([id, module]) => {
          try {
            await module.flush?.();
          } catch (error) {
            logLine(`Copia de seguridad: ${id} no guardó lo pendiente: ${describe(error)}`);
            silent.push(t(APPS.find((entry) => entry.id === id)?.name ?? id));
          }
        }),
      );
      await settingsStore.flush();
      return silent;
    },
    relocate: async (dataDirName, appDataDir, moves) => {
      await APPS.find((entry) => entry.dataDirName === dataDirName)?.create().relocateFolders?.(appDataDir, moves);
    },
    askTarget: async (name) => {
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        defaultPath: join(app.getPath('documents'), name),
        filters,
      });
      return canceled || filePath === '' ? null : filePath;
    },
    askSource: async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters });
      return canceled ? null : (filePaths[0] ?? null);
    },
    onProgress: (progress) => suiteShell?.rail.webContents.send('sisifo:backup-progress', progress),
    stopApps: async () => {
      appsStopped = true;
      if (!(await orchestrator.shutdown(QUIT_CAP_MS))) {
        throw new Error(t('Alguna app no se cerró a tiempo.'));
      }
    },
    showFailure: async (message) => {
      await dialog.showMessageBox(window, { type: 'warning', message, detail: t('Sísifo se va a reiniciar con los datos de antes.') });
    },
    restart: () => restartSuite(),
    log: logLine,
  });
}

/** Descarta una extracción a medias; con el bloqueo de instancia única tomado, nadie la está usando. */
function discardUnfinishedRestore(): void {
  if (!app.isPackaged || demoMode || restoreResult.status !== 'none') return;
  try {
    const result = applyPendingRestore(app.getPath('appData'));
    if (result.status === 'discarded') {
      logLine('Se borró una restauración a medias; siguen los datos de antes.');
      if (result.leftFolders.length + result.usedFolders.length > 0) {
        restoreResult = { ...result, status: 'rolled-back', error: 'restauración a medias', keptDir: null }; // sin traducir
      }
    }
  } catch (error) {
    logLine(`No se pudo borrar una restauración a medias: ${describe(error)}`);
  }
}

/** Cuenta en el registro y en pantalla cómo acabó la restauración aplicada en este arranque. */
function reportRestore(window: Shell['window']): void {
  if (restoreResult.status === 'restored') {
    for (const warning of restoreResult.warnings) logLine(`Restauración: ${warning}`);
    logLine(`Copia restaurada; los datos anteriores están en ${restoreResult.previousDir}.`);
    sendNotice(t('Copia restaurada.'));
  } else if (restoreResult.status === 'rolled-back') {
    logLine(`No se pudo restaurar la copia: ${restoreResult.error}`);
    void dialog.showMessageBox(window, {
      type: 'warning',
      message: t('No se pudo restaurar la copia. Siguen los datos de antes.'),
      detail: [
        restoreResult.error,
        ...(restoreResult.keptDir === null
          ? []
          : [t('Si echas algo en falta, los datos anteriores están en {folder}.', { folder: restoreResult.keptDir })]),
        ...(restoreResult.leftFolders.length === 0
          ? []
          : [t('Estas carpetas sí se restauraron y no se usan:'), ...restoreResult.leftFolders]),
        ...(restoreResult.usedFolders.length === 0
          ? []
          : [t('Estas carpetas se restauraron en su sitio y se usan, no las borres:'), ...restoreResult.usedFolders]),
      ].join('\n'),
    });
  }
}

// --- Enlaces externos -------------------------------------------------------

function isExternalUrl(url: string): boolean {
  try {
    const protocolName = new URL(url).protocol;
    return protocolName === 'https:' || protocolName === 'mailto:';
  } catch {
    return false;
  }
}

/** true si `url` comparte origen y protocolo con la página actual (en `file:` solo la misma página). */
function isOwnOrigin(url: string, current: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(current);
    if (target.origin !== base.origin || target.protocol !== base.protocol) return false;
    return target.protocol !== 'file:' || target.pathname === base.pathname;
  } catch {
    return false;
  }
}

function openExternal(url: string): void {
  void electronShell
    .openExternal(url)
    .catch((error: unknown) => logLine(`No se pudo abrir el enlace externo: ${describe(error)}`));
}

function registerExternalLinks(): void {
  app.on('web-contents-created', (_event, contents) => {
    // Las invitadas `<webview>` las gobierna el módulo de su app, no la política de la suite.
    if (contents.getType() === 'webview') return;
    // Ninguna vista abre ventanas: las externas van al navegador del sistema.
    contents.setWindowOpenHandler(({ url }) => {
      if (isExternalUrl(url)) openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      // Las vistas no navegan fuera de su propio origen; los enlaces externos van al navegador.
      if (isOwnOrigin(url, contents.getURL())) return;
      event.preventDefault();
      if (isExternalUrl(url)) openExternal(url);
    });
  });
}

// --- Cierre -----------------------------------------------------------------

/** Cierre ordenado y arranque nuevo con la ventana a la vista, en la sesión normal o en la de ejemplo. */
async function restartSuite(demo = demoMode): Promise<void> {
  if (quitting) return;
  app.relaunch({ args: demoArgs(process.argv.slice(1), demo) });
  await quitSuite();
}

async function quitSuite(): Promise<void> {
  if (quitting) return;
  quitting = true;
  captureWindowState();
  backup?.cancel();
  suiteTray?.destroy();
  suiteTray = null;
  if (!appsStopped) await orchestrator.shutdown(QUIT_CAP_MS);
  await settingsStore.flush();
  app.exit(0);
}

// --- Arranque ---------------------------------------------------------------

/** Vacía y siembra la carpeta de ejemplo, y escribe unos ajustes sin bienvenida. */
async function prepareDemo(): Promise<void> {
  const root = app.getPath('appData');
  resetDemo(root, APP_NAME);
  const real = realSettingsFile === null ? DEFAULT_SETTINGS : await createSettingsStore(realSettingsFile).load();
  await settingsStore.save({
    ...structuredClone(DEFAULT_SETTINGS),
    window: real.window,
    colorScheme: real.colorScheme,
    language: real.language,
    onboarded: true,
  });
  const seeds = APPS.map((entry) => ({ id: entry.id, dataDir: join(root, entry.dataDirName), module: entry.create() }));
  await seedDemoApps(seeds, Date.now(), logLine);
}

async function init(): Promise<void> {
  runningLanguage = resolveLanguage(launchLanguage);
  setLanguage(runningLanguage);
  Menu.setApplicationMenu(null);
  app.setAppUserModelId(APP_USER_MODEL_ID);
  registerExternalLinks();
  registerIpc();

  for (const note of startupNotes) logLine(note);
  discardUnfinishedRestore();
  if (demoMode) await prepareDemo();
  settings = await settingsStore.load();
  if (fillDefaultShortcuts()) settingsStore.scheduleSave(settings);
  nativeTheme.themeSource = settings.colorScheme;
  lock = createLockController({
    clock: SYSTEM_CLOCK,
    read: () => settings,
    save: async (patch) => {
      Object.assign(settings, patch);
      await settingsStore.save(settings);
    },
    onLock: showLockScreen,
    onUnlock: leaveLockScreen,
    log: logLine,
  });
  // Antes de crear la ventana: ninguna app llega a enseñarse sin el PIN.
  lock.trigger('startup');

  const enabledList = settings.onboarded ? currentEnabled() : [];
  const enabledIds = new Set(enabledList.map((entry) => entry.id));
  for (const entry of enabledList) {
    const module = entry.create();
    modules.set(entry.id, module);
  }
  for (const entry of APPS) orchestrator.seed(entry.id, enabledIds.has(entry.id));

  const baseBackground = settings.colorScheme === 'dark' ? BG_DARK : BG_LIGHT;
  const backgroundColor = fallbackTheme(settings.lastTheme, settings.colorScheme).vars['--bg-primary'] ?? baseBackground;
  const windowState = settings.onboarded
    ? settings.window
    : { width: 1180, height: 780, maximized: settings.window.maximized };
  suiteShell = await createShell({
    backgroundColor,
    window: placeWindow(
      windowState,
      screen.getAllDisplays().map((display) => display.workArea),
      screen.getPrimaryDisplay().workArea,
    ),
    railIndex: join(process.resourcesPath, 'rail', 'index.html'),
    railPreload: join(process.resourcesPath, 'rail', 'suite-preload.cjs'),
    apps: APPS.map((entry) => ({
      id: entry.id,
      rendererIndex: rendererIndex(entry),
      preload: join(process.resourcesPath, 'apps', entry.id, entry.preload),
      webviewTag: entry.webviewTag === true,
    })),
  });
  mainWindow = suiteShell.window;
  backup = createBackups(mainWindow);
  if (lock.locked) showLockScreen();
  if (settings.onboarded) applyGlobalShortcuts();

  // Fallos de todas las vistas al registro, desde el primer momento.
  watchViewFailures('rail', 'rail', suiteShell.rail.webContents);
  for (const [id, view] of suiteShell.views) watchViewFailures('app', id, view.webContents);

  // Tema guardado antes de que arranque ninguna app.
  const initialTheme: RailTheme = fallbackTheme(settings.lastTheme, settings.colorScheme);
  suiteShell.rail.webContents.send('sisifo:theme', initialTheme);

  // Atajos en todas las vistas; el rail se distingue para que Ctrl+F6 devuelva el foco (§7.3).
  suiteShell.rail.webContents.on('before-input-event', (event, input) => onBeforeInput(event, input, true));
  suiteShell.rail.webContents.on('input-event', () => lock?.activity());
  for (const view of suiteShell.views.values()) {
    view.view.webContents.on('before-input-event', (event, input) => onBeforeInput(event, input, false));
    view.view.webContents.on('input-event', () => lock?.activity());
    // Los atajos de la suite también valen con el foco dentro de la invitada; sus fallos de
    // consola no van al registro (los gobierna el módulo de la app), solo la caída del render.
    view.view.webContents.on('did-attach-webview', (_event, guest) => {
      guest.on('before-input-event', (event, input) => onBeforeInput(event, input, false));
      guest.on('input-event', () => lock?.activity());
      guest.on('render-process-gone', (_event, details) => {
        logLine(`${view.id} (invitada): proceso de render caído (${details.reason}).`);
      });
    });
  }

  mainWindow.on('resize', captureWindowState);
  mainWindow.on('move', captureWindowState);
  mainWindow.on('hide', () => lock?.trigger('hide'));
  powerMonitor.on('suspend', () => lock?.trigger('suspend'));
  powerMonitor.on('lock-screen', () => lock?.trigger('lock-screen'));
  mainWindow.on('focus', () => {
    for (const runtime of runtimes.values()) if (runtime.state === 'ready') runtime.module.windowFocused();
  });
  mainWindow.on('maximize', () => {
    settings.window.maximized = true;
    settingsStore.scheduleSave(settings);
    suiteShell?.rail.webContents.send('sisifo:maximized', true);
    for (const runtime of runtimes.values()) if (runtime.state === 'ready') runtime.module.maximizedChanged(true);
  });
  mainWindow.on('unmaximize', () => {
    settings.window.maximized = false;
    settingsStore.scheduleSave(settings);
    suiteShell?.rail.webContents.send('sisifo:maximized', false);
    for (const runtime of runtimes.values()) if (runtime.state === 'ready') runtime.module.maximizedChanged(false);
  });
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow?.hide();
  });

  if (settings.onboarded) {
    // Las apps cuyas carpetas de trabajo no responden (unidades de red aún sin montar al
    // arrancar Windows) quedan en espera con reintentos; las demás arrancan a la vez.
    launchedAt = Date.now();
    const pending: AppRuntime[] = [];
    for (const entry of enabledList) {
      const module = modules.get(entry.id);
      const view = suiteShell.views.get(entry.id);
      if (module === undefined || view === undefined) continue;
      const runtime: AppRuntime = { entry, module, state: 'starting', status: DEFAULT_STATUS, wired: false, watching: false };
      runtimes.set(entry.id, runtime);
      pending.push(runtime);
    }
    await Promise.all(pending.map((runtime) => orchestrator.prepare(runtime.entry.id)));

    const savedActive = settings.activeApp;
    const initial =
      savedActive !== null && enabledIds.has(savedActive) && runtimes.get(savedActive)?.state !== 'error'
        ? savedActive
        : enabledList.find((entry) => runtimes.get(entry.id)?.state !== 'error')?.id;
    if (initial !== undefined) activateApp(initial);
    else sendState();

    applyLoginItem();
  } else {
    sendState();
  }
  applyStartMenuShortcut();

  suiteTray = createSuiteTray({
    get apps() {
      return menuApps();
    },
    iconPath: join(process.resourcesPath, 'sisifo.ico'),
    toggleWindow: () => {
      if (mainWindow?.isFocused()) suiteShell?.hide();
      else showWindow();
    },
    activate: (id) => {
      showWindow();
      activateApp(id);
    },
    command: (appId, entryId) => {
      if (lock?.locked === true) showWindow();
      lock?.whenUnlocked(() => modules.get(appId)?.command(entryId));
    },
    quit: () => void quitSuite(),
  });

  refreshMenus();
  reportRestore(mainWindow);
  // Se repasa en cada arranque: la carpeta portátil puede haberse movido.
  if (settings.openWith) applyFileAssociations();

  const launched = handleLaunch(process.argv);
  const early = earlyLaunches ?? [];
  earlyLaunches = null;
  for (const argv of early) if (!handleLaunch(argv)) showWindow();
  if (!launched && (!settings.onboarded || !process.argv.includes('--hidden'))) showWindow();
}

// --- Ciclo de vida de Electron ----------------------------------------------

app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  void quitSuite();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  // Sísifo vive en la bandeja: cerrar la ventana no sale.
});

gotLock ??= app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // Sísifo abierto con `--quit` (despliegue, take-over): cierre ordenado en vez de mostrar.
    if (instanceAction(argv, true) === 'quit') {
      void quitSuite();
      return;
    }
    if (earlyLaunches !== null) earlyLaunches.push(argv);
    else if (!handleLaunch(argv)) showWindow();
  });
  if (instanceAction(process.argv, false) === 'quit') {
    // Primera instancia lanzada solo para cerrar: sale sin abrir nada.
    app.quit();
  } else {
    void app.whenReady().then(init).catch((error: unknown) => {
      logLine(`Fallo al arrancar Sísifo: ${describe(error)}`);
      app.quit();
    });
  }
}
