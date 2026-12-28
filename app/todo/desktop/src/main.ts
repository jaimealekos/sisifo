// Anfitrión independiente de To-do: ciclo de vida de Electron, ventana sin marco, bandeja,
// instancia única, arranque con Windows, enlaces externos y registro de fallos. La lógica de
// la app vive en `module.ts` (`AppModule`); este fichero la conecta con Electron.
// Compilado a CJS por Vite (`vite.main.config.ts`).

import { appendFileSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  screen,
  session,
  shell,
} from 'electron';
import type { WindowAction } from '@todo/app/platform';
import { t } from './i18n/index.ts';
import { AppLockedError } from './app-lock.ts';
import type { AppContext } from './suite-contract.ts';
import { createTodoHost } from './module.ts';
import { createTray } from './tray.ts';
import type { TrayActions, TrayHandle } from './tray.ts';
import { SettingsStore } from './host/settings-store.ts';
import type { TodoData } from './host/settings-store.ts';
import { fitWindow, MIN_HEIGHT, MIN_WIDTH } from './window-state.ts';

const APP_NAME = 'To-do';
const APP_USER_MODEL_ID = 'com.jaimealekos.todo';
const BG_DARK = '#202020';
const BG_LIGHT = '#ffffff';
/** Agrupación de cambios de tamaño/posición antes de guardar, en ms. */
const WINDOW_SAVE_DEBOUNCE_MS = 400;
/** Tope del registro de fallos antes de rotarlo. */
const LOG_MAX_BYTES = 1024 * 1024;

// El nombre decide `app.getPath('userData')`: %APPDATA%\To-do. Debe fijarse antes de la
// primera llamada a getPath.
app.setName(APP_NAME);

const todo = createTodoHost();

let mainWindow: BrowserWindow | null = null;
let tray: TrayHandle | null = null;
let windowCreated = false;
let quitting = false;
let windowMaximized = false;
let windowSaveTimer: ReturnType<typeof setTimeout> | null = null;
/** Promesa de `init`, para que el cierre con `--quit` espere al arranque en curso. */
let initPromise: Promise<void> | null = null;

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json');
}

/** Fondo primario del modo del sistema. */
function resolveBackground(): string {
  return nativeTheme.shouldUseDarkColors ? BG_DARK : BG_LIGHT;
}

function scheduleWindowSave(win: BrowserWindow): void {
  if (windowSaveTimer !== null) clearTimeout(windowSaveTimer);
  windowSaveTimer = setTimeout(() => {
    windowSaveTimer = null;
    void todo.saveWindowState(win);
  }, WINDOW_SAVE_DEBOUNCE_MS);
}

function showWindow(): void {
  if (mainWindow === null) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (windowMaximized && !mainWindow.isMaximized()) mainWindow.maximize();
  mainWindow.show();
  mainWindow.focus();
}

function applyWindowAction(action: WindowAction): void {
  if (mainWindow === null) return;
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else {
    mainWindow.close();
  }
}

function toggleWindow(): void {
  if (mainWindow === null) return;
  if (mainWindow.isFocused()) mainWindow.hide();
  else showWindow();
}

async function quitApp(): Promise<void> {
  if (quitting) return;
  quitting = true;
  if (windowSaveTimer !== null) {
    clearTimeout(windowSaveTimer);
    windowSaveTimer = null;
  }
  try {
    // Si el cierre llega durante el arranque, espera a que `init` termine antes de parar.
    if (initPromise !== null) await initPromise.catch((error: unknown) => logCrash(error));
    await todo.beforeQuit();
    await todo.stop();
  } catch (error) {
    logCrash(error);
  } finally {
    tray?.destroy();
    app.quit();
  }
}

// --- AppContext ------------------------------------------------------------

function createAppContext(): AppContext {
  return {
    dataDir: app.getPath('userData'),
    assetsDir: join(app.getAppPath(), 'build'),
    embedded: false,
    session: session.defaultSession,
    webContents: () => mainWindow?.webContents ?? null,
    window: () => mainWindow,
    windowAction: applyWindowAction,
    showApp: showWindow,
    setStatus: () => {
      tray?.refresh();
    },
    setLoginItem: (openAtLogin) => {
      app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] });
    },
  };
}

// --- Ventana ---------------------------------------------------------------

async function createWindow(data: TodoData): Promise<void> {
  const displays = screen.getAllDisplays().map((display) => display.workArea);
  const primary = screen.getPrimaryDisplay().workArea;
  const state = fitWindow(data.window, displays, primary);

  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: resolveBackground(),
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(__dirname, 'preload.cjs'),
    },
  });
  mainWindow = win;
  windowCreated = true;
  windowMaximized = state.maximized;

  const startHidden = process.argv.includes('--hidden');
  win.once('ready-to-show', () => {
    if (startHidden) return;
    if (windowMaximized) win.maximize();
    win.show();
  });
  win.on('focus', () => todo.windowFocused());
  win.on('resize', () => scheduleWindowSave(win));
  win.on('move', () => scheduleWindowSave(win));
  win.on('maximize', () => {
    windowMaximized = true;
    todo.maximizedChanged(true);
    scheduleWindowSave(win);
  });
  win.on('unmaximize', () => {
    windowMaximized = false;
    todo.maximizedChanged(false);
    scheduleWindowSave(win);
  });
  win.on('close', (event) => {
    // Cerrar oculta: la app sigue en la bandeja hasta «Salir».
    if (quitting) return;
    event.preventDefault();
    win.hide();
  });
  win.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env['TODO_RENDERER_URL'];
  if (devUrl !== undefined && devUrl !== '') await win.loadURL(devUrl);
  else await win.loadFile(join(__dirname, '..', 'renderer', 'index.html'));
}

// --- Bandeja ---------------------------------------------------------------

const trayActions: TrayActions = {
  showWindow,
  toggleWindow,
  command: (id) => todo.command(id),
  quit: () => {
    void quitApp();
  },
};

/** Glifo blanco con barra de tareas oscura y gris oscuro con la clara. */
function trayIconPath(): string {
  const dark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI;
  return join(app.getAppPath(), 'build', dark ? 'tray-dark.ico' : 'tray-light.ico');
}

async function createAppTray(): Promise<TrayHandle> {
  return createTray({
    entries: todo.trayEntries,
    iconPath: trayIconPath,
    fallbackIconPath: join(app.getAppPath(), 'build', 'icon.ico'),
    tooltip: () => todo.trayTooltip(),
    actions: trayActions,
  });
}

// --- Enlaces externos ------------------------------------------------------

function openExternalLogged(url: string): void {
  void shell.openExternal(url).catch((error: unknown) => {
    console.error('No se pudo abrir el enlace externo:', error);
  });
}

function registerExternalLinks(): void {
  app.on('web-contents-created', (_event, contents) => {
    // Ninguna web abre ventanas: las externas van al navegador del sistema.
    contents.setWindowOpenHandler(({ url }) => {
      if (isExternalUrl(url)) openExternalLogged(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      // La ventana nunca navega; si el destino es externo, se abre en el navegador.
      event.preventDefault();
      if (isExternalUrl(url)) openExternalLogged(url);
    });
  });
}

/** Solo https y mailto salen al navegador; el resto se ignora. */
function isExternalUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'https:' || protocol === 'mailto:';
  } catch {
    return false;
  }
}

// --- Acceso directo y registro de fallos -----------------------------------

function logCrash(error: unknown): void {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  const file = join(app.getPath('userData'), 'todo.log');
  try {
    if (existsSync(file) && statSync(file).size > LOG_MAX_BYTES) {
      const rotated = `${file}.1`;
      rmSync(rotated, { force: true });
      renameSync(file, rotated);
    }
    appendFileSync(file, `${new Date().toISOString()} ${message}\n\n`, 'utf8');
  } catch (writeError) {
    console.error('No se pudo escribir el registro de fallos:', writeError);
  }
}

process.on('uncaughtException', (error) => {
  logCrash(error);
  if (!windowCreated) {
    dialog.showErrorBox(
      APP_NAME,
      t('Se produjo un error al arrancar To-do:\n{message}', { message: error.message }),
    );
  }
});

/** Crea o actualiza el acceso directo del menú Inicio (Windows lo necesita para notificar). */
function ensureShortcut(): void {
  if (!app.isPackaged) return;
  const link = join(
    app.getPath('appData'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'To-do.lnk',
  );
  const target = process.execPath;
  const exists = existsSync(link);
  if (exists) {
    try {
      if (shell.readShortcutLink(link).target === target) return;
    } catch (error) {
      console.error('No se pudo leer el acceso directo de To-do:', error);
    }
  }
  try {
    shell.writeShortcutLink(link, exists ? 'update' : 'create', {
      target,
      appUserModelId: APP_USER_MODEL_ID,
      description: APP_NAME,
    });
  } catch (error) {
    console.error('No se pudo escribir el acceso directo de To-do:', error);
  }
}

// --- Arranque --------------------------------------------------------------

async function init(): Promise<void> {
  Menu.setApplicationMenu(null);
  app.setAppUserModelId(APP_USER_MODEL_ID);
  registerExternalLinks();

  try {
    await todo.start(createAppContext());
  } catch (error) {
    if (error instanceof AppLockedError) {
      await dialog.showMessageBox({
        type: 'warning',
        title: APP_NAME,
        message: t('To-do ya está abierto dentro de Sísifo (PID {pid}). Ciérralo allí o usa Sísifo.', {
          pid: error.pid,
        }),
      });
    } else {
      logCrash(error);
    }
    app.quit();
    return;
  }

  const data = await new SettingsStore(settingsFile()).load();
  await createWindow(data);
  tray = await createAppTray();
  nativeTheme.on('updated', () => tray?.updateIcon());
  ensureShortcut();
}

// Apagar o cerrar sesión en Windows también pasa por aquí: que el cierre de la ventana no lo impida.
app.on('before-quit', () => {
  quitting = true;
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // Sísifo cierra la app independiente con `--quit` para abrirla en la suite.
    if (argv.includes('--quit')) {
      void quitApp();
      return;
    }
    showWindow();
  });
  if (process.argv.includes('--quit')) {
    // Primera instancia lanzada solo para cerrar: no abre nada.
    app.quit();
  } else {
    initPromise = app.whenReady().then(init).catch((error: unknown) => {
      logCrash(error);
      app.quit();
    });
    void initPromise;
  }
}
