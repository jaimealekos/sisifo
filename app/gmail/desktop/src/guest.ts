// Todo lo que ocurre dentro de una invitada `<webview>` de correo: ventanas nuevas, navegación,
// título → no leídos, inicio de sesión, notificaciones, menú contextual, teclas y zoom.
// No importa Electron en tiempo de ejecución: recibe la invitada y los servicios del módulo.

import type { BrowserWindow, MenuItemConstructorOptions } from 'electron';
import { contextMenuTemplate } from './context-menu.ts';
import type { ContextMenuParams } from './context-menu.ts';
import { NOTIFICATION_CLICK_MARKER, NOTIFICATION_HOOK } from './notification-hook.ts';
import { UNREAD_HOOK, parseUnreadMessage } from './unread-hook.ts';
import { THEME_CSS, THEME_PROBE_SCRIPT, THEME_SCRIPT } from './content-theme.ts';
import type { ContentTheme } from './content-theme.ts';
import { isMailHostUrl } from './policy.ts';
import {
  ZOOM_STEP,
  clampZoom,
  classifyNavigation,
  isLoginUrl,
  unreadFromTitle,
} from './policy.ts';
import type { ProviderId } from './providers.ts';

export type GuestShortcut =
  | 'reload'
  | 'hard-reload'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'back'
  | 'forward'
  | 'next-account'
  | 'previous-account';

export interface GuestShortcutInput {
  type: string;
  key: string;
  control: boolean;
  alt: boolean;
  shift?: boolean;
}

/** Atajo de la invitada que el módulo debe ejecutar, o null si no es ninguno. */
export function guestShortcut(input: GuestShortcutInput): GuestShortcut | null {
  if (input.type !== 'keyDown') return null;
  const key = input.key;

  if (input.control === true && input.alt !== true && key === 'Tab') {
    return input.shift === true ? 'previous-account' : 'next-account';
  }
  if (key === 'F5') return input.control === true ? 'hard-reload' : 'reload';
  if (input.control === true && input.alt !== true) {
    const lower = key.toLowerCase();
    if (lower === 'r') return input.shift === true ? 'hard-reload' : 'reload';
    if (key === '=' || key === '+') return 'zoom-in';
    if (key === '-') return 'zoom-out';
    if (key === '0') return 'zoom-reset';
  }
  if (input.alt === true && input.control !== true) {
    if (key === 'ArrowLeft') return 'back';
    if (key === 'ArrowRight') return 'forward';
  }
  return null;
}

/** Trozo de la invitada que usa el módulo; permite doblarla en las pruebas. */
export interface GuestLike {
  /** Sesión de la invitada: identifica a su cuenta en `did-attach-webview`. */
  session: unknown;
  on(event: string, listener: (...args: any[]) => void): unknown;
  removeListener(event: string, listener: (...args: any[]) => void): unknown;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
  setZoomLevel(level: number): void;
  getURL(): string;
  insertCSS(css: string): Promise<string>;
  removeInsertedCSS(key: string): Promise<void>;
  executeJavaScript(code: string): Promise<unknown>;
  canGoBack(): boolean;
  reload(): void;
  reloadIgnoringCache(): void;
  goBack(): void;
  goForward(): void;
  replaceMisspelling(word: string): void;
  addToDictionary(word: string): void;
  copyImageAt(x: number, y: number): void;
  downloadURL(url: string): void;
  undo(): void;
  redo(): void;
  cut(): void;
  copy(): void;
  paste(): void;
  selectAll(): void;
}

/** Piezas del tema que comparte el módulo con la invitada. */
export interface GuestThemeDeps {
  getContentTheme(): ContentTheme;
  getThemeCssKey(): string | null;
  setThemeCssKey(key: string | null): void;
  sendThemeHint(hint: { compatible: boolean }): void;
}

export interface GuestDeps extends GuestThemeDeps {
  provider: ProviderId;
  onUnread(count: number | null): void;
  onNotificationClick(): void;
  onCycleAccount(direction: 1 | -1): void;
  openExternal(url: string): Promise<void>;
  writeClipboardText(text: string): void;
  popupMenu(template: MenuItemConstructorOptions[], window: BrowserWindow | null): void;
  getWindow(): BrowserWindow | null;
  getZoomLevel(): number;
  saveZoomLevel(level: number): void;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** true solo para el marco principal de una página (WebFrameMain.parent === null). */
function isMainFrame(frame: unknown): boolean {
  if (frame === null || typeof frame !== 'object') return false;
  return (frame as { parent?: unknown }).parent === null;
}

/** true solo para una página de correo del proveedor (la pantalla de login no lleva tema). */
export function isMailUrl(url: string, provider: ProviderId = 'gmail'): boolean {
  return isMailHostUrl(url, provider);
}

/** Inserta la hoja del tema (una sola vez) y lo aplica con el guion; la clave se guarda para poder quitarla. */
export function applySisifoTheme(guest: GuestLike, deps: GuestThemeDeps): void {
  if (deps.getThemeCssKey() === null) {
    guest.insertCSS(THEME_CSS).then(
      (key) => deps.setThemeCssKey(key),
      (error: unknown) => console.warn(`Gmail: no se pudo insertar la hoja del tema: ${describe(error)}`),
    );
  }
  guest.executeJavaScript(THEME_SCRIPT).catch((error: unknown) => {
    console.warn(`Gmail: no se pudo aplicar el tema de Sísifo: ${describe(error)}`);
  });
}

/** Quita la hoja del tema insertada (los cambios del guion solo se deshacen al recargar). */
export function removeSisifoTheme(guest: GuestLike, key: string | null, deps: GuestThemeDeps): void {
  if (key !== null) {
    guest.removeInsertedCSS(key).catch((error: unknown) => {
      console.warn(`Gmail: no se pudo quitar la hoja del tema: ${describe(error)}`);
    });
  }
  deps.setThemeCssKey(null);
}

/** Conecta todos los eventos de la invitada; devuelve la función que los quita. */
export function wireGuest(guest: GuestLike, deps: GuestDeps): () => void {
  let count: number | null = null;
  let lastReported: number | null | undefined = undefined;
  let hookValue = false;
  const cleanups: Array<() => void> = [];

  /** Engancha un evento y apunta cómo desengancharlo. */
  function on(event: string, listener: (...args: any[]) => void): void {
    guest.on(event, listener);
    cleanups.push(() => guest.removeListener(event, listener));
  }

  function report(next: number | null): void {
    count = next;
    if (next === lastReported) return;
    lastReported = next;
    deps.onUnread(next);
  }

  function openExternal(url: string): void {
    void deps.openExternal(url).catch((error: unknown) => {
      console.warn(`No se pudo abrir el enlace: ${describe(error)}`);
    });
  }

  function applyZoom(level: number): void {
    const next = clampZoom(level);
    guest.setZoomLevel(next);
    deps.saveZoomLevel(next);
  }

  function changeZoom(delta: number): void {
    applyZoom(deps.getZoomLevel() + delta);
  }

  guest.setWindowOpenHandler(({ url }) => {
    const decision = classifyNavigation(url, deps.provider, guest.getURL());
    if (decision.kind === 'external') openExternal(decision.url);
    else if (decision.kind === 'in-app') openExternal(url);
    return { action: 'deny' };
  });

  on('will-navigate', (event: { preventDefault(): void }, url: string) => {
    const decision = classifyNavigation(url, deps.provider, guest.getURL());
    if (decision.kind === 'in-app') return;
    event.preventDefault();
    if (decision.kind === 'external') openExternal(decision.url);
  });

  on('page-title-updated', (_event: unknown, title: string) => {
    if (hookValue) return;
    report(unreadFromTitle(title, count, deps.provider));
  });

  on('did-navigate', (_event: unknown, url: string) => {
    hookValue = false;
    if (isLoginUrl(url, deps.provider)) report(null);
    guest.setZoomLevel(clampZoom(deps.getZoomLevel()));
  });

  on('dom-ready', () => {
    guest
      .executeJavaScript(NOTIFICATION_HOOK)
      .catch((error: unknown) => console.warn(`Gmail: no se pudo inyectar el aviso de notificaciones: ${describe(error)}`));
    if (deps.provider === 'gmail' && isMailUrl(guest.getURL(), deps.provider)) {
      guest
        .executeJavaScript(UNREAD_HOOK)
        .catch((error: unknown) => console.warn(`Gmail: no se pudo inyectar el aviso de no leídos: ${describe(error)}`));
      if (deps.getContentTheme() === 'sisifo') applySisifoTheme(guest, deps);
    }
    guest.setZoomLevel(clampZoom(deps.getZoomLevel()));
  });

  on('did-stop-loading', () => {
    if (deps.provider !== 'gmail' || !isMailUrl(guest.getURL(), deps.provider)) return;
    guest.executeJavaScript(THEME_PROBE_SCRIPT).then(
      (compatible) => deps.sendThemeHint({ compatible: compatible === true }),
      (error: unknown) => console.warn(`Gmail: no se pudo comprobar el tema de Google: ${describe(error)}`),
    );
  });

  on('console-message', (details: { message?: string; frame?: unknown }) => {
    const message = details.message ?? '';
    if (message === NOTIFICATION_CLICK_MARKER) {
      deps.onNotificationClick();
      return;
    }
    const unread = parseUnreadMessage(message);
    if (unread === null) return;
    if (deps.provider !== 'gmail' || !isMailUrl(guest.getURL(), deps.provider)) return;
    if (!isMainFrame(details.frame)) return;
    hookValue = true;
    report(unread);
  });

  on('context-menu', (_event: unknown, params: ContextMenuParams) => {
    const template = contextMenuTemplate(params, {
      replaceMisspelling: (word) => guest.replaceMisspelling(word),
      addToDictionary: (word) => guest.addToDictionary(word),
      openExternal,
      copyText: (text) => deps.writeClipboardText(text),
      copyImageAt: (x, y) => guest.copyImageAt(x, y),
      downloadURL: (url) => guest.downloadURL(url),
      undo: () => guest.undo(),
      redo: () => guest.redo(),
      cut: () => guest.cut(),
      copy: () => guest.copy(),
      paste: () => guest.paste(),
      selectAll: () => guest.selectAll(),
    });
    if (template.length > 0) deps.popupMenu(template, deps.getWindow());
  });

  on('before-input-event', (event: { preventDefault(): void }, input: GuestShortcutInput) => {
    const action = guestShortcut(input);
    if (action === null) return;
    event.preventDefault();
    if (action === 'reload') guest.reload();
    else if (action === 'hard-reload') guest.reloadIgnoringCache();
    else if (action === 'zoom-in') changeZoom(ZOOM_STEP);
    else if (action === 'zoom-out') changeZoom(-ZOOM_STEP);
    else if (action === 'zoom-reset') applyZoom(0);
    else if (action === 'back') {
      if (guest.canGoBack()) guest.goBack();
    } else if (action === 'forward') guest.goForward();
    else if (action === 'next-account') deps.onCycleAccount(1);
    else if (action === 'previous-account') deps.onCycleAccount(-1);
  });

  on('zoom-changed', (_event: unknown, direction: string) => {
    if (direction === 'in') changeZoom(ZOOM_STEP);
    else if (direction === 'out') changeZoom(-ZOOM_STEP);
  });

  on('render-process-gone', (_event: unknown, details: { reason: string }) => {
    console.error(`Gmail: el proceso de render de la invitada se cayó (${details.reason}).`);
  });

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
}
