// Registro de apps de la suite. Añadir una app = añadir una entrada aquí (y su import).
// El orden de `APPS` es el del rail y los atajos: Gmail, Memento, Codice, To-do y Contactos (Alt+1…5).

import { createGmailModule } from '../../gmail/desktop/src/module.ts';
import { createMementoModule } from '../../memento/desktop/src/module.ts';
import { createCodiceModule } from '../../codice/desktop/src/module.ts';
import { createTodoModule } from '../../todo/desktop/src/module.ts';
import { createContactosModule } from '../../contactos/desktop/src/module.ts';
import type { AppModule } from './suite-contract.ts';
import type { AppIconName } from './suite-preload.ts';
import { msg } from './i18n/index.ts';

/** Máximo de apps que caben en el rail (Alt+1…9). */
export const MAX_APPS = 9;

/** Un id válido: minúsculas, empieza por letra; guiones y dígitos detrás. */
const ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export interface AppEntry {
  id: string; // igual que AppModule.id
  name: string; // 'Memento', 'Codice' (rail, «Acerca de», mensajes)
  icon: AppIconName; // dibujo propio de `rail/src/AppIcon.tsx`
  /** Papel de la app en una frase corta (Opciones y bienvenida). */
  role: string;
  titlebarHeight: number; // alto de la barra de título de la app: Memento 48, Codice 44
  dataDirName: string; // carpeta en datos\ (antes %APPDATA%): 'Memento', 'Codice'
  standaloneExe?: string; // ruta del ejecutable independiente, para «--quit»; sin él no hay
  repo: string; // nombre de carpeta del repo junto a sisifo: 'memento', 'codice'
  rendererDir: string; // carpeta del renderer compilado dentro de resources/apps/<id>/ (index.html)
  preload: string; // ruta del preload compilado dentro de resources/apps/<id>/
  /** true: la vista de la app puede alojar una invitada `<webview>`. */
  webviewTag?: boolean;
  /**
   * AUMID de la app independiente, solo si hay que quitar su arranque con Windows
   * (`app.setLoginItemSettings({ openAtLogin: false, name })`). Sin él no se toca nada.
   */
  loginItemName?: string;
  /** Acción de configuración inicial que ofrece Opciones (p. ej. cuentas o calendarios). */
  setup?: { command: string; label: string };
  create(): AppModule; // createMementoModule / createCodiceModule
}

/**
 * Ajustes para quitar el arranque con Windows de la app independiente, o null si la
 * entrada no declara `loginItemName` (entonces no hay nada que quitar).
 */
export function loginItemRemoval(entry: AppEntry): { path: string; name: string } | null {
  if (entry.loginItemName === undefined || entry.standaloneExe === undefined) return null;
  return { path: entry.standaloneExe, name: entry.loginItemName };
}

/** Comprueba las invariantes del registro; lanza con un mensaje explícito si falla. */
export function validateApps(entries: readonly AppEntry[]): void {
  if (entries.length > MAX_APPS) {
    throw new Error(`El registro tiene ${entries.length} apps; el máximo es ${MAX_APPS} (Alt+1…9).`);
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!ID_PATTERN.test(entry.id)) {
      throw new Error(`El id «${entry.id}» no es válido: minúsculas, empieza por letra.`);
    }
    if (seen.has(entry.id)) {
      throw new Error(`El id «${entry.id}» está repetido en el registro.`);
    }
    seen.add(entry.id);
  }
}

export const APPS: readonly AppEntry[] = [
  {
    id: 'gmail',
    name: msg('Correo'),
    icon: 'mail',
    role: msg('Correo web, una o varias cuentas'),
    titlebarHeight: 48,
    dataDirName: 'Gmail',
    repo: 'gmail',
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    webviewTag: true,
    setup: { command: 'accounts', label: msg('Cuentas…') },
    create: createGmailModule,
  },
  {
    id: 'memento',
    name: 'Memento',
    icon: 'calendar',
    role: msg('Agenda'),
    titlebarHeight: 48,
    dataDirName: 'Memento',
    repo: 'memento',
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    setup: { command: 'add-calendar', label: msg('Añadir calendario…') },
    create: createMementoModule,
  },
  {
    id: 'codice',
    name: 'Codice',
    icon: 'notes',
    role: msg('Notas'),
    titlebarHeight: 44,
    dataDirName: 'Codice',
    repo: 'codice',
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    create: createCodiceModule,
  },
  {
    id: 'todo',
    name: 'To-do',
    icon: 'tasks',
    role: msg('Lista de tareas'),
    titlebarHeight: 48,
    dataDirName: 'To-do',
    repo: 'todo',
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    create: createTodoModule,
  },
  {
    id: 'contactos',
    name: msg('Contactos'),
    icon: 'people',
    role: msg('Contactos de todas tus cuentas'),
    titlebarHeight: 48,
    dataDirName: 'Contactos',
    repo: 'contactos',
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    setup: { command: 'add-account', label: msg('Añadir cuenta…') },
    create: createContactosModule,
  },
];

validateApps(APPS);

export function findApp(id: string): AppEntry | undefined {
  return APPS.find((entry) => entry.id === id);
}

/**
 * Lista de apps activas: conserva el orden de `entries`, ignora los ids desconocidos y,
 * si no queda ninguna, devuelve todas (nunca se deja la suite sin apps).
 */
export function enabledApps(entries: readonly AppEntry[], disabled: readonly string[]): AppEntry[] {
  const off = new Set(disabled);
  const active = entries.filter((entry) => !off.has(entry.id));
  return active.length > 0 ? active : [...entries];
}
