// Estado por cuenta de correo: sesión preparada y su limpieza, invitada enganchada,
// clave CSS del tema y último recuento de no leídos. Sin Electron en tiempo de ejecución.

import type { Session } from 'electron';
import type { MailAccount } from './accounts.ts';
import type { GuestLike } from './guest.ts';
import { chromeUserAgent, isAllowedPermission } from './policy.ts';

/** Descarga de la invitada que el módulo guarda y anuncia; permite doblarla en pruebas. */
export interface GuestDownloadItem {
  getFilename(): string;
  setSavePath(path: string): void;
  on(event: 'done', listener: (event: unknown, state: string) => void): void;
}

/** Trozo de runtime de Electron que hace falta para preparar la sesión de una cuenta. */
export interface AccountRuntimeHost {
  sessionFor(partition: string): Session;
  /** Sísifo está bloqueado con PIN. */
  locked(): boolean;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class AccountRuntime {
  account: MailAccount;
  session: Session | null = null;
  guest: GuestLike | null = null;
  themeCssKey: string | null = null;
  unread: number | null = null;
  private detachSession: (() => void) | null = null;
  private detachGuestFn: (() => void) | null = null;

  constructor(account: MailAccount) {
    this.account = account;
  }

  /** Prepara la sesión de la cuenta una sola vez (UA, permisos, corrector y descargas). */
  prepareSession(
    host: AccountRuntimeHost,
    onDownload: (item: GuestDownloadItem) => void,
  ): Session {
    if (this.session !== null) return this.session;
    const session = host.sessionFor(this.account.partition);
    const provider = this.account.provider;
    this.session = session;
    session.setUserAgent(chromeUserAgent(session.getUserAgent()));
    session.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      callback(isAllowedPermission(permission, details.requestingUrl, provider));
    });
    session.setPermissionCheckHandler((_webContents, permission, origin) => {
      // Con el PIN puesto, los avisos del correo no salen: enseñarían remitente y asunto.
      if (permission === 'notifications' && host.locked()) return false;
      return isAllowedPermission(permission, origin, provider);
    });
    try {
      session.setSpellCheckerLanguages(['es-ES', 'en-US']);
    } catch (error) {
      console.warn(`Gmail: no se pudieron fijar los idiomas del corrector: ${describe(error)}`);
    }
    const willDownload = (_event: unknown, item: GuestDownloadItem): void => onDownload(item);
    session.on('will-download', willDownload);
    this.detachSession = () => {
      session.removeListener('will-download', willDownload);
      session.setPermissionRequestHandler(null);
      session.setPermissionCheckHandler(null);
    };
    return session;
  }

  /** Engancha la invitada de la cuenta y guarda cómo desengancharla. */
  attachGuest(guest: GuestLike, detach: () => void): void {
    this.clearGuest();
    this.guest = guest;
    this.detachGuestFn = detach;
  }

  /** Quita los listeners de la invitada actual y olvida su estado visual. */
  clearGuest(): void {
    const detach = this.detachGuestFn;
    this.detachGuestFn = null;
    this.guest = null;
    this.themeCssKey = null;
    detach?.();
  }

  /** Deshace la preparación de la sesión (probadores de permisos, descargas y corrector). */
  disposeSession(): void {
    const detach = this.detachSession;
    this.detachSession = null;
    this.session = null;
    detach?.();
  }

  /** Suelta invitada y sesión; se puede volver a preparar en otro arranque. */
  dispose(): void {
    this.clearGuest();
    this.disposeSession();
  }
}
