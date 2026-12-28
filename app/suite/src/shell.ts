// Ventana y vistas de Sísifo: una WebContentsView para el rail y una por app, con su
// partición y su preload. La activación y los atajos son lógica pura, probada sin Electron.

import type { BrowserWindow, Session, WebContents, WebContentsView } from 'electron';
import type { SuiteWindowState } from './settings.ts';
import type { WindowAction } from './suite-contract.ts';

/** Ancho del rail (diseño §1.2). */
export const RAIL_WIDTH = 56;
/** Tamaño mínimo de la ventana (diseño §8). */
export const MIN_WIDTH = 824;
export const MIN_HEIGHT = 560;

/** Lo mínimo que necesita la activación; las vistas reales y las falsas lo cumplen. */
export interface ViewHandle {
  setVisible(visible: boolean): void;
  focus(): void;
}

/**
 * Activa una app: muestra su vista, oculta el resto y le da el foco.
 * Devuelve false si el id no está en el mapa (y no cambia nada).
 */
export function activateView(views: ReadonlyMap<string, ViewHandle>, id: string): boolean {
  const target = views.get(id);
  if (target === undefined) return false;
  for (const [viewId, view] of views) view.setVisible(viewId === id);
  target.focus();
  return true;
}

/**
 * Solo la app «ready» enseña su vista; en cualquier otro estado (arrancando,
 * bloqueada o con error) se ocultan todas y manda lo que pinta la suite.
 */
export function appViewVisible(state: string): boolean {
  return state === 'ready';
}

/** Acción de ventana válida pedida por el rail; cualquier otro valor, null. */
export function parseWindowAction(value: unknown): WindowAction | null {
  if (value === 'minimize' || value === 'maximize' || value === 'close') return value;
  return null;
}

/**
 * true solo si el mensaje IPC procede del frame principal de la vista del rail:
 * ni otro remitente ni un subframe pueden pedir acciones de ventana.
 */
export function isRailSender(
  sender: unknown,
  senderFrame: unknown,
  rail: { webContents: unknown; mainFrame: unknown },
): boolean {
  return sender === rail.webContents && senderFrame === rail.mainFrame;
}

export interface KeyInput {
  type: string;
  key: string;
  alt: boolean;
  control: boolean;
  shift?: boolean;
}

export type ShortcutAction = { kind: 'activate'; id: string } | { kind: 'focus-rail' } | { kind: 'search' };

/**
 * Atajos de la suite: Alt+0 busca en todas las apps, Alt+1…9 cambia de app (fuera de rango no hace nada), Ctrl+↓ y Ctrl+↑
 * pasan a la siguiente y a la anterior del rail (dando la vuelta en los extremos) y Ctrl+F6
 * lleva el foco al rail. Cualquier otra combinación devuelve null.
 */
export function shortcutAction(
  input: KeyInput,
  appIds: readonly string[],
  activeId: string | null = null,
): ShortcutAction | null {
  if (input.type !== 'keyDown') return null;
  if (input.alt && !input.control) {
    if (input.key === '0') return { kind: 'search' };
    if (!/^[1-9]$/.test(input.key)) return null;
    const id = appIds[Number(input.key) - 1];
    return id === undefined ? null : { kind: 'activate', id };
  }
  if (input.control && !input.alt && input.key === 'F6') return { kind: 'focus-rail' };
  // Con Mayús no: es la selección por párrafos de los editores.
  if (input.control && !input.alt && input.shift !== true && (input.key === 'ArrowDown' || input.key === 'ArrowUp')) {
    return neighbourAction(appIds, activeId, input.key === 'ArrowDown' ? 1 : -1);
  }
  return null;
}

/** App vecina de la activa en el rail; sin app activa, la primera o la última. */
function neighbourAction(appIds: readonly string[], activeId: string | null, step: 1 | -1): ShortcutAction | null {
  const current = activeId === null ? -1 : appIds.indexOf(activeId);
  const next = current === -1 ? (step === 1 ? 0 : appIds.length - 1) : (current + step + appIds.length) % appIds.length;
  const id = appIds[next];
  return id === undefined ? null : { kind: 'activate', id };
}

/** App tal y como la necesita el shell: rutas absolutas y alto de barra. */
export interface ShellAppSpec {
  id: string;
  rendererIndex: string;
  preload: string;
  /** true: la vista de esta app puede alojar una invitada `<webview>` (solo Gmail). */
  webviewTag: boolean;
}

export interface ShellOptions {
  backgroundColor: string;
  window: SuiteWindowState;
  railIndex: string;
  railPreload: string;
  apps: readonly ShellAppSpec[];
}

export interface AppView {
  id: string;
  view: WebContentsView;
  webContents: WebContents;
  session: Session;
}

export interface Shell {
  readonly window: BrowserWindow;
  readonly rail: WebContentsView;
  readonly views: ReadonlyMap<string, AppView>;
  /** Muestra la vista de la app y oculta el resto; false si no existe. */
  activate(id: string): boolean;
  /** Oculta todas las vistas de app (pantalla 3: app bloqueada). */
  hideApps(): void;
  /** Ensancha el rail a toda la ventana (menú o diálogo abierto) o lo devuelve a 56px. */
  setOverlay(on: boolean): void;
  /** Recoloca las vistas al tamaño actual de la ventana. */
  layout(): void;
  focusRail(): void;
  show(): void;
  hide(): void;
}

/** Crea la ventana sin marco, el rail y una vista por app (sin cargar sus renderers). */
export async function createShell(options: ShellOptions): Promise<Shell> {
  const { BrowserWindow, WebContentsView } = await import('electron');

  const win = new BrowserWindow({
    width: options.window.width,
    height: options.window.height,
    x: options.window.x,
    y: options.window.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: options.backgroundColor,
    show: false,
  });

  const rail = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: options.railPreload,
      // El rail no se oculta de verdad: sigue visible tras hide/show de la ventana.
      backgroundThrottling: false,
    },
  });
  // El rail mide siempre 56px: el zoom de la suite queda fijo a 1 (diseño §8).
  rail.webContents.setZoomFactor(1);
  // La vista de la suite ocupa toda la ventana con fondo transparente; el rail solo
  // pinta su franja izquierda (diseño §1, restricción 1).
  rail.setBackgroundColor('#00000000');

  const views = new Map<string, AppView>();
  for (const app of options.apps) {
    const view = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        preload: app.preload,
        partition: `persist:${app.id}`,
        webviewTag: app.webviewTag,
      },
    });
    // Las vistas de app nacen ocultas: solo se enseña la de la app «ready».
    view.setVisible(false);
    views.set(app.id, { id: app.id, view, webContents: view.webContents, session: view.webContents.session });
  }

  // El rail va siempre encima de las apps y nunca se reordena: reordenar una vista
  // transparente en Windows la dejaba sin pintar (iconos en blanco al abrir el menú).
  for (const app of views.values()) win.contentView.addChildView(app.view);
  win.contentView.addChildView(rail);

  let overlay = false;
  const layout = (): void => {
    const size = win.getContentSize();
    const width = size[0] ?? 0;
    const height = size[1] ?? 0;
    // El rail mide 56px; con menú o diálogo abierto ocupa toda la ventana, encima de la
    // app. El cambio de tamaño obliga al compositor a repintarlo entero.
    rail.setBounds({ x: 0, y: 0, width: overlay ? width : RAIL_WIDTH, height });
    for (const app of views.values()) {
      app.view.setBounds({ x: RAIL_WIDTH, y: 0, width: Math.max(0, width - RAIL_WIDTH), height });
    }
  };
  win.on('resize', layout);

  // Tras hide/show el compositor puede dejar en blanco la vista transparente del rail:
  // al volver a mostrarse se recolocan las vistas y se fuerza su repintado.
  const refreshViews = (): void => {
    layout();
    rail.webContents.invalidate();
    for (const app of views.values()) app.webContents.invalidate();
  };
  win.on('show', refreshViews);
  win.on('restore', refreshViews);

  const handles = new Map<string, ViewHandle>();
  for (const [id, app] of views) {
    handles.set(id, {
      setVisible: (visible) => app.view.setVisible(visible),
      focus: () => app.webContents.focus(),
    });
  }

  const hideApps = (): void => {
    for (const app of views.values()) app.view.setVisible(false);
  };

  layout();
  await rail.webContents.loadFile(options.railIndex);

  return {
    window: win,
    rail,
    views,
    activate: (id) => activateView(handles, id),
    hideApps,
    setOverlay: (on) => {
      overlay = on;
      layout();
    },
    layout,
    focusRail: () => rail.webContents.focus(),
    show: () => {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    },
    hide: () => win.hide(),
  };
}
