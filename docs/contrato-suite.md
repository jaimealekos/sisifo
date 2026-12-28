# Contrato de suite — versión 1

Frontera entre Sísifo (o el punto de entrada independiente de cada app) y el proceso principal de cada app. Lo canónico vive en `sisifo/suite/src/suite-contract.ts`; cada app (Gmail, Memento, Codice y To-do) tiene una copia **idéntica byte a byte** en `desktop/src/suite-contract.ts`. Cambiarlo: primero este documento, luego la copia canónica, luego las copias de las apps, en el mismo encargo. `suite-build` comprueba que las cuatro copias son idénticas y falla si no.

## Tipos
```ts
// suite-contract.ts — contrato de suite v1 (docs/contrato-suite.md en el repo sisifo).
// Copia idéntica en sisifo/suite/src, memento/desktop/src y codice/desktop/src.

import type { BrowserWindow, CustomScheme, Session, WebContents } from 'electron';

export const SUITE_CONTRACT_VERSION = 1;

export type WindowAction = 'minimize' | 'maximize' | 'close';

/** Insignia del rail: 'none' sin insignia; el resto, de menor a mayor gravedad. */
export type AppBadge = 'none' | 'pending' | 'conflict' | 'error';

export interface AppStatus {
  badge: AppBadge;
  /** Texto corto en castellano para el tooltip («3 cambios sin subir»); '' con badge 'none'. */
  detail: string;
}

/** Entrada de la bandeja que la app ofrece; `id` llega luego a `AppModule.command`. */
export interface TrayEntry {
  id: string;
  label: string;
}

/** Resultado de la búsqueda de la suite. */
export interface SearchResult {
  /** Lo interpreta solo la app que lo dio, en `openResult`. */
  id: string;
  title: string;
  /** Segunda línea: fecha, carpeta de la nota, lista… '' si no hay nada que decir. */
  detail: string;
}

/** Carpeta de trabajo que ha cambiado de sitio al restaurar una copia. */
export interface FolderMove {
  from: string;
  to: string;
}

/** Servicios que el anfitrión (Sísifo o el ejecutable independiente) da a la app. */
export interface AppContext {
  /** Carpeta de datos: en Sísifo, <carpeta de Sísifo>\datos\Memento, \Codice… Existe o se crea en start. */
  dataDir: string;
  /** Carpeta con los recursos de la app (icon.ico, tray-*.ico). */
  assetsDir: string;
  /** true dentro de Sísifo. */
  embedded: boolean;
  /** Sesión de la vista de la app: los protocolos propios se registran aquí. */
  session: Session;
  /** Único remitente IPC aceptado; null si la vista no existe todavía o ya se destruyó. */
  webContents(): WebContents | null;
  /** Ventana anfitriona (padre de diálogos, estado maximizado). */
  window(): BrowserWindow | null;
  /** Controles de ventana pedidos por la interfaz de la app. */
  windowAction(action: WindowAction): void;
  /** Trae esta app al frente (ventana visible y, en Sísifo, su vista activa). */
  showApp(): void;
  /** Estado para la insignia del rail. El independiente lo ignora. */
  setStatus(status: AppStatus): void;
  /** Arranque con Windows pedido por los ajustes de la app. En Sísifo no hace nada. */
  setLoginItem(openAtLogin: boolean): void;
  /**
   * true con el bloqueo por PIN puesto: los avisos de Windows no pueden enseñar contenido.
   * El anfitrión independiente no lo da.
   */
  locked?(): boolean;
}

/** Lo que exporta cada app desde desktop/src/module.ts. */
export interface AppModule {
  /** 'memento', 'codice': minúsculas, coincide con el prefijo de sus canales nuevos. */
  readonly id: string;
  /** Esquemas privilegiados que el anfitrión registra antes de app.whenReady(). */
  readonly schemes: readonly CustomScheme[];
  /** Acciones para la bandeja del anfitrión. */
  readonly trayEntries: readonly TrayEntry[];
  /**
   * Carpetas de trabajo que la app leerá al arrancar (p. ej. un vault o la carpeta de
   * tareas, que pueden estar en una unidad de red). El anfitrión espera a que estén
   * accesibles antes de llamar a `start`. Lee solo los ajustes de `dataDir`: no toma el
   * bloqueo ni registra nada. Sin carpetas o sin ajustes, `[]`.
   */
  workFolders(dataDir: string): Promise<string[]>;
  /**
   * Toma el bloqueo de datos, registra IPC y protocolos y arranca la lógica.
   * Se llama una vez por proceso con éxito. Si el bloqueo está ocupado, rechaza con un
   * `AppLockedError` (name 'AppLockedError', propiedad numérica `pid`) sin haber registrado
   * nada, y se puede volver a llamar más tarde.
   */
  start(ctx: AppContext): Promise<void>;
  /** Acción de la bandeja o atajo; ids desconocidos se ignoran con console.warn. */
  command(id: string): void;
  /** La ventana anfitriona ha recibido el foco. */
  windowFocused(): void;
  /** La ventana anfitriona se ha maximizado o restaurado. */
  maximizedChanged(maximized: boolean): void;
  /** Guardado ordenado antes de salir (la app avisa a su renderer y espera, con tope). */
  beforeQuit(): Promise<void>;
  /** Para temporizadores y sesiones y suelta el bloqueo. Idempotente. */
  stop(): Promise<void>;
  /** Busca en los datos de la app; los mejores primero, como mucho `limit`. Solo tras `start`. */
  search?(query: string, limit: number): Promise<SearchResult[]>;
  /** Enseña un resultado de `search`. El anfitrión ya ha traído la app al frente. */
  openResult?(id: string): Promise<void>;
  /** Abre un fichero (.ics, .vcf) o una dirección `mailto:` que Windows ha pasado a Sísifo. */
  openTarget?(target: string): Promise<void>;
  /** Cambia en los ajustes de `dataDir` las carpetas que se han movido. La app no está arrancada. */
  relocateFolders?(dataDir: string, moves: readonly FolderMove[]): Promise<void>;
  /** Escribe datos de ejemplo en `dataDir` (vacía) y sus carpetas dentro de ella. No está arrancada. */
  seedDemo?(dataDir: string, now: number): Promise<void>;
}
```

## Reglas para el módulo de una app
1. Un módulo no llama nunca a: `app.setName`, `app.requestSingleInstanceLock`, `app.setAppUserModelId`, `app.setLoginItemSettings` (usa `ctx.setLoginItem`), `Menu.setApplicationMenu`, `protocol.registerSchemesAsPrivileged` (declara `schemes`), `app.on('web-contents-created')`, `app.quit`; no crea ventanas, vistas ni bandejas. Todo eso es del anfitrión.
2. Rutas de datos solo desde `ctx.dataDir`; nunca `app.getPath('userData')`.
3. Cada manejador `ipcMain` rechaza la llamada si `event.sender !== ctx.webContents()`.
4. Eventos hacia la interfaz: `ctx.webContents()?.send(...)`; si es null, se descartan.
5. Diálogos con padre: `dialog.showOpenDialog(ctx.window() ?? undefined, …)`.
6. Protocolos propios con `ctx.session.protocol.handle`.
7. Canales IPC: los existentes se conservan; los de apps nuevas llevan prefijo `<id>:`.
8. Lo primero de `start` es el bloqueo (`desktop/src/app-lock.ts`); si falla, nada más se ejecuta.

## Reglas para el anfitrión
1. Registra en un solo `protocol.registerSchemesAsPrivileged` los `schemes` de todas las apps, antes de `app.whenReady()`.
2. Llama a `start` antes de cargar el renderer de la app en su vista.
3. Al salir: `beforeQuit()` de todas las apps en paralelo, luego `stop()` de todas, con tope total de 15 s.
4. Reenvía foco (`windowFocused`) y maximizado (`maximizedChanged`) a todas las apps iniciadas.
5. Antes de `start` comprueba que las `workFolders` son accesibles. Si alguna no lo es (unidad de red aún sin montar al arrancar Windows), no arranca la app: muestra en su área una cuenta atrás y reintenta al minuto y a los 3 minutos del arranque; si sigue sin acceso, ofrece «Reintentar» y «Abrir igualmente».
6. El arranque con Windows es un ajuste de la suite (menú de Sísifo → Opciones); `ctx.setLoginItem` no hace nada.
7. Vistas invitadas (`<webview>`): solo en apps con `webviewTag` en el registro. La política de enlaces de la suite no se aplica a invitadas (la gobierna el módulo de la app); los atajos de la suite sí.

## Miembros opcionales
Todos los que llevan `?` son ampliaciones compatibles: una app sin ellos sigue siendo válida y el anfitrión lo comprueba antes de llamar. `search`, `openResult` y `openTarget` solo se usan con la app arrancada; `relocateFolders` y `seedDemo`, solo con la app parada.
