// Anfitrión independiente de Codice: ciclo de vida, ventana, esquema privilegiado,
// enlaces externos e instancia única. La lógica de la app vive en module.ts.
// Compilado a CJS por Vite (vite.main.config.ts).

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Menu, protocol, session, shell } from 'electron';
import { AppLockedError } from './app-lock.ts';
import { storeFor } from './host/settings-store.ts';
import { isExternalUrl, isOwnOrigin } from './ipc-validate.ts';
import { createCodiceModule } from './module.ts';
import type { AppContext, WindowAction } from './suite-contract.ts';
import { t } from './i18n/index.ts';

const BG_PRIMARY = '#202020';
const MIN_WIDTH = 768;
const MIN_HEIGHT = 520;
const DEFAULT_WINDOW_WIDTH = 1120;
const DEFAULT_WINDOW_HEIGHT = 760;
/** Agrupación de cambios de tamaño/posición antes de guardar, en ms. */
const WINDOW_SAVE_DEBOUNCE_MS = 400;
const QUIT_ARG = '--quit';

/** Módulo de Codice: declara el esquema y expone el ciclo de vida de la app. */
const module = createCodiceModule();

// El nombre de la app decide `app.getPath('userData')`: %APPDATA%\Codice y no
// %APPDATA%\@codice\desktop (que sale del `name` del package.json). Debe fijarse
// antes de la primera llamada a getPath.
app.setName('Codice');

protocol.registerSchemesAsPrivileged([...module.schemes]);

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json');
}

const windowStore = storeFor(settingsFile());

let mainWindow: BrowserWindow | null = null;
let quitting = false;
let windowSaveTimer: ReturnType<typeof setTimeout> | null = null;

/** Lee el campo extra `window` de settings.json (fuera de DeviceSettings). */
async function readWindowState(): Promise<Partial<WindowState>> {
  try {
    const value: unknown = JSON.parse(await readFile(settingsFile(), 'utf8'));
    if (value === null || typeof value !== 'object') return {};
    const window = (value as Record<string, unknown>).window;
    return window !== null && typeof window === 'object' ? (window as Partial<WindowState>) : {};
  } catch {
    return {};
  }
}

/** Guarda el campo `window` a través de SettingsStore (escritura atómica y serializada). */
async function writeWindowState(state: WindowState): Promise<void> {
  try {
    await windowStore.saveWindow(state);
  } catch (error) {
    console.error('No se pudo guardar el estado de la ventana:', error);
  }
}

function currentWindowState(win: BrowserWindow): WindowState {
  const bounds = win.getNormalBounds();
  return { width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, maximized: win.isMaximized() };
}

function scheduleWindowStateSave(win: BrowserWindow): void {
  if (windowSaveTimer !== null) clearTimeout(windowSaveTimer);
  windowSaveTimer = setTimeout(() => {
    windowSaveTimer = null;
    if (!win.isDestroyed()) void writeWindowState(currentWindowState(win));
  }, WINDOW_SAVE_DEBOUNCE_MS);
}

function showWindow(): void {
  if (mainWindow === null) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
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

async function createWindow(): Promise<BrowserWindow> {
  const restored = await readWindowState();
  const win = new BrowserWindow({
    width: restored.width ?? DEFAULT_WINDOW_WIDTH,
    height: restored.height ?? DEFAULT_WINDOW_HEIGHT,
    x: restored.x,
    y: restored.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: BG_PRIMARY,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(__dirname, 'preload.cjs'),
    },
  });
  mainWindow = win;
  if (restored.maximized === true) win.maximize();

  win.once('ready-to-show', () => win.show());
  win.on('focus', () => module.windowFocused());
  win.on('resize', () => scheduleWindowStateSave(win));
  win.on('move', () => scheduleWindowStateSave(win));
  win.on('maximize', () => {
    module.maximizedChanged(true);
    scheduleWindowStateSave(win);
  });
  win.on('unmaximize', () => {
    module.maximizedChanged(false);
    scheduleWindowStateSave(win);
  });
  win.on('close', (event) => {
    // Interceptamos: el renderer guarda y las sesiones se cierran antes de destruir.
    event.preventDefault();
    if (!quitting) void shutdownAndQuit();
  });
  win.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env.CODICE_RENDERER_URL;
  if (devUrl !== undefined && devUrl !== '') {
    await win.loadURL(devUrl);
  } else {
    await win.loadFile(join(__dirname, '..', 'renderer', 'index.html'));
  }
  return win;
}

function openExternalLogged(url: string): void {
  void shell.openExternal(url).catch((error: unknown) => console.error('No se pudo abrir el enlace externo:', error));
}

function registerExternalLinks(): void {
  app.on('web-contents-created', (_event, contents) => {
    // Ninguna web puede abrir una ventana nueva: las externas van al navegador del sistema.
    contents.setWindowOpenHandler(({ url }) => {
      if (isExternalUrl(url)) openExternalLogged(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (isOwnOrigin(url, contents.getURL())) return;
      event.preventDefault();
      if (isExternalUrl(url)) openExternalLogged(url);
    });
  });
}

function buildContext(): AppContext {
  return {
    dataDir: app.getPath('userData'),
    assetsDir: join(app.getAppPath(), 'build'),
    embedded: false,
    session: session.defaultSession,
    webContents: () => (mainWindow === null || mainWindow.isDestroyed() ? null : mainWindow.webContents),
    window: () => (mainWindow === null || mainWindow.isDestroyed() ? null : mainWindow),
    windowAction: applyWindowAction,
    showApp: showWindow,
    setStatus: () => {},
    setLoginItem: () => {},
  };
}

async function shutdownAndQuit(): Promise<void> {
  if (quitting) return;
  quitting = true;
  if (windowSaveTimer !== null) {
    clearTimeout(windowSaveTimer);
    windowSaveTimer = null;
  }
  await module.beforeQuit();
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    await writeWindowState(currentWindowState(mainWindow));
  }
  await module.stop();
  if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.destroy();
  app.quit();
}

function reportLocked(error: AppLockedError): void {
  dialog.showErrorBox(
    'Codice',
    t('Codice ya está abierto dentro de Sísifo (PID {pid}). Ciérralo allí o usa Sísifo.', { pid: error.pid }),
  );
}

async function init(): Promise<void> {
  Menu.setApplicationMenu(null);
  registerExternalLinks();
  try {
    await module.start(buildContext());
  } catch (error) {
    if (error instanceof AppLockedError) {
      reportLocked(error);
      app.quit();
      return;
    }
    throw error;
  }
  await createWindow();
}

app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  void shutdownAndQuit();
});

app.on('window-all-closed', () => {
  app.quit();
});

const quitRequested = process.argv.includes(QUIT_ARG);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock || quitRequested) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (commandLine.includes(QUIT_ARG)) {
      void shutdownAndQuit();
      return;
    }
    if (mainWindow === null) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  void app.whenReady().then(init);
}
