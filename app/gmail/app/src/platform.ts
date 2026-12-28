// Contrato de la interfaz IPC entre el módulo de correo (proceso principal) y su renderer.
// Solo tipos: lo implementa `gmail/desktop/src/preload.ts` como `window.gmail` y lo consume
// la interfaz de `gmail/app`.

/** Acción de la barra de título propia (ventana sin marco). */
export type WindowAction = 'minimize' | 'maximize' | 'close';

/** Órdenes del proceso principal hacia el renderer (bandeja y menú). */
export type GmailCommand =
  | 'compose'
  | 'accounts'
  /** Abre en una cuenta la redacción ya rellena de un `mailto:`. */
  | { kind: 'compose-to'; account: string; url: string }
  /** Enseña un aviso. */
  | { kind: 'notice'; text: string };

/** Tema del contenido de correo: el de Sísifo o el de Google. */
export type ContentTheme = 'sisifo' | 'google';

/** Proveedores de correo admitidos. */
export type ProviderId = 'gmail' | 'outlook' | 'office' | 'proton' | 'fastmail';

/** Datos públicos de un proveedor para el selector de cuentas. */
export interface ProviderInfo {
  id: ProviderId;
  name: string;
  description: string;
  home: string;
  compose: string | null;
}

/** Datos públicos de una cuenta configurada. */
export interface AccountInfo {
  id: string;
  provider: ProviderId;
  providerName: string;
  label: string;
  home: string;
  compose: string | null;
  partition: string;
}

/** Lista y cuenta activa que devuelven las operaciones sobre cuentas. */
export interface AccountsUpdate {
  accounts: AccountInfo[];
  activeAccount: string | null;
}

/** Aviso de no leídos de una cuenta. */
export interface UnreadEvent {
  id: string;
  count: number;
}

/** Aviso de compatibilidad del tema de una cuenta de Gmail. */
export interface ThemeHint {
  id: string;
  compatible: boolean;
}

/** Datos de arranque del renderer. */
export interface GmailInit {
  /** Cuentas configuradas, en orden. */
  accounts: AccountInfo[];
  /** Id de la cuenta activa; null si no hay cuentas. */
  activeAccount: string | null;
  /** Proveedores disponibles para añadir cuentas. */
  providers: ProviderInfo[];
  /** Tope de cuentas simultáneas. */
  maxAccounts: number;
  /** Estado actual de la ventana anfitriona. */
  maximized: boolean;
  /** Tema aplicado al contenido. */
  contentTheme: ContentTheme;
}

/** Estado de una descarga de la invitada. */
export interface DownloadEvent {
  /** Identificador opaco para `showDownload` y `openDownload`. */
  id: string;
  /** Nombre final en disco, sin ruta. */
  fileName: string;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
}

/** API del preload (`window.gmail`). Los errores llegan como `Error` con mensaje en castellano. */
export interface GmailApi {
  init(): Promise<GmailInit>;
  /** Abre en el navegador del sistema; solo http(s) y mailto (si no, rechaza). */
  openExternal(url: string): Promise<void>;
  /** Borra cookies, almacenamiento y caché de la partición de una cuenta. */
  clearSession(id: string): Promise<void>;
  /** Añade una cuenta del proveedor indicado y la deja activa. */
  addAccount(provider: ProviderId): Promise<AccountsUpdate>;
  /** Quita una cuenta, borra su sesión y ajusta la activa. */
  removeAccount(id: string): Promise<AccountsUpdate>;
  /** Cambia el nombre de una cuenta (recortado y de 40 caracteres como máximo). */
  renameAccount(id: string, label: string): Promise<AccountsUpdate>;
  /** Marca una cuenta existente como activa. */
  setActiveAccount(id: string): Promise<void>;
  /** Muestra en el Explorador una descarga terminada (id de `DownloadEvent`). */
  showDownload(id: string): Promise<void>;
  /** Abre una descarga terminada con su programa predeterminado (id de `DownloadEvent`). */
  openDownload(id: string): Promise<void>;
  /** Cambia el tema del contenido de correo. */
  setContentTheme(theme: ContentTheme): Promise<void>;
  windowControl(action: WindowAction): void;
  onCommand(cb: (command: GmailCommand) => void): () => void;
  onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  onDownload(cb: (event: DownloadEvent) => void): () => void;
  /** Aviso de si la página de una cuenta admite el tema de Sísifo. */
  onThemeHint(cb: (hint: ThemeHint) => void): () => void;
  /** Recuento de no leídos de una cuenta. */
  onUnread(cb: (event: UnreadEvent) => void): () => void;
  /** Orden de mostrar una cuenta (por ejemplo, al pulsar una notificación). */
  onShowAccount(cb: (id: string) => void): () => void;
}

declare global {
  interface Window {
    gmail: GmailApi;
  }
}
