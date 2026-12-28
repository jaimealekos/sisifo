// Ajustes de Sísifo en datos\Sisifo\settings.json (junto a Sisifo.exe), con valores por defecto
// documentados, lectura tolerante a ficheros corruptos y escritura con antirrebote.

import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { clearLockout, DEFAULT_IDLE_LOCK_MINUTES, parseIdleLockMinutes, parseLockoutState, parseStoredPin } from './lock.ts';
import type { IdleLockMinutes, LockoutState, StoredPin } from './lock.ts';

/** Antirrebote de escritura de los ajustes, en ms. */
export const SETTINGS_SAVE_DEBOUNCE_MS = 400;

/** Tema resuelto de la app activa (modo + tokens de la lista blanca). */
export interface SuiteTheme {
  mode: 'dark' | 'light';
  vars: Record<string, string>;
}

/** Estado persistido de la ventana. Sin x/y, Windows coloca la ventana. */
export interface SuiteWindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

/** Idioma elegido en Opciones; `system` sigue al de Windows. */
export type LanguageChoice = 'system' | 'es' | 'en';

export function parseLanguageChoice(value: unknown): LanguageChoice {
  return value === 'es' || value === 'en' ? value : 'system';
}

export interface SuiteSettings {
  window: SuiteWindowState;
  activeApp: string | null;
  startWithWindows: boolean;
  /** Modo de color de todas las vistas, fijado con `nativeTheme.themeSource`. */
  colorScheme: 'dark' | 'light';
  /** Se aplica al arrancar. */
  language: LanguageChoice;
  /** Plazo para dar por fallido el cierre de la app independiente, en ms (diseño §3.3). */
  independentCloseTimeoutMs: number;
  /** Atajo global por app: id → acelerador de Electron; '' = sin atajo. */
  globalShortcuts: Record<string, string>;
  lastTheme: SuiteTheme | null;
  lastThemeByApp: Record<string, SuiteTheme>;
  /** Apps quitadas en caliente: ids sin repetir; la lista vacía significa todas puestas. */
  disabledApps: string[];
  /** Orden de las apps en la barra: ids sin repetir; las que falten van detrás. */
  appOrder: string[];
  /** false solo sin fichero o si el fichero lo dice explícitamente: muestra la bienvenida. */
  onboarded: boolean;
  /** PIN de bloqueo derivado con scrypt; null sin bloqueo. Quitarlo de aquí a mano quita el bloqueo. */
  pin: StoredPin | null;
  /** Fallos y espera del PIN: sobreviven a un reinicio. */
  pinLockout: LockoutState;
  /** Minutos sin usar Sísifo antes de pedir el PIN. */
  pinIdleMinutes: IdleLockMinutes;
  /** Sísifo se ofrece a Windows para abrir .ics, .vcf y mailto. */
  openWith: boolean;
}

/**
 * Valores por defecto (también los de un fichero inexistente): ventana mínima (824×560),
 * sin app activa, arranque con Windows activo, modo oscuro y bienvenida pendiente.
 */
export const DEFAULT_SETTINGS: SuiteSettings = {
  window: { width: 824, height: 560, maximized: false },
  activeApp: null,
  startWithWindows: true,
  colorScheme: 'dark',
  language: 'system',
  independentCloseTimeoutMs: 10000,
  globalShortcuts: {},
  lastTheme: null,
  lastThemeByApp: {},
  disabledApps: [],
  appOrder: [],
  onboarded: false,
  pin: null,
  pinLockout: clearLockout(),
  pinIdleMinutes: DEFAULT_IDLE_LOCK_MINUTES,
  openWith: false,
};

/** Valores por defecto de un fichero existente estropeado: nunca se enseña la bienvenida. */
function corruptDefaults(): SuiteSettings {
  const values = structuredClone(DEFAULT_SETTINGS);
  values.onboarded = true;
  return values;
}

/**
 * Idioma guardado, leído de forma síncrona: hace falta antes de `app.whenReady()`. Si el fichero no
 * se puede leer vale `system`; de avisar se ocupa `load()`, que lo lee después.
 */
export function readLanguageChoice(file: string): LanguageChoice {
  try {
    return parseSettings(readFileSync(file, 'utf8')).language;
  } catch {
    return 'system';
  }
}

function asIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const apps: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || seen.has(item)) continue;
    seen.add(item);
    apps.push(item);
  }
  return apps;
}

function asTheme(value: unknown): SuiteTheme | null {
  if (value === null || typeof value !== 'object') return null;
  const candidate = value as { mode?: unknown; vars?: unknown };
  if (candidate.mode !== 'dark' && candidate.mode !== 'light') return null;
  if (candidate.vars === null || typeof candidate.vars !== 'object') return null;
  const vars: Record<string, string> = {};
  for (const [key, raw] of Object.entries(candidate.vars as Record<string, unknown>)) {
    if (typeof raw === 'string') vars[key] = raw;
  }
  return { mode: candidate.mode, vars };
}

function asWindowState(value: unknown): SuiteWindowState {
  const fallback = DEFAULT_SETTINGS.window;
  if (value === null || typeof value !== 'object') return { ...fallback };
  const candidate = value as Record<string, unknown>;
  const width = typeof candidate.width === 'number' ? candidate.width : fallback.width;
  const height = typeof candidate.height === 'number' ? candidate.height : fallback.height;
  const maximized = candidate.maximized === true;
  const state: SuiteWindowState = { width, height, maximized };
  if (typeof candidate.x === 'number') state.x = candidate.x;
  if (typeof candidate.y === 'number') state.y = candidate.y;
  return state;
}

/**
 * Interpreta el contenido de settings.json. Un fichero corrupto o con forma inesperada
 * devuelve los valores por defecto con la bienvenida ya dada; los campos sueltos válidos se conservan.
 */
export function parseSettings(raw: string | null): SuiteSettings {
  if (raw === null) return structuredClone(DEFAULT_SETTINGS);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return corruptDefaults();
  }
  if (value === null || typeof value !== 'object') return corruptDefaults();
  const candidate = value as Record<string, unknown>;
  const lastThemeByApp: Record<string, SuiteTheme> = {};
  if (candidate.lastThemeByApp !== null && typeof candidate.lastThemeByApp === 'object') {
    for (const [id, theme] of Object.entries(candidate.lastThemeByApp as Record<string, unknown>)) {
      const parsed = asTheme(theme);
      if (parsed !== null) lastThemeByApp[id] = parsed;
    }
  }
  const globalShortcuts: Record<string, string> = {};
  if (candidate.globalShortcuts !== null && typeof candidate.globalShortcuts === 'object') {
    for (const [id, value] of Object.entries(candidate.globalShortcuts as Record<string, unknown>)) {
      if (typeof value === 'string') globalShortcuts[id] = value;
    }
  }
  const closeTimeout =
    typeof candidate.independentCloseTimeoutMs === 'number' && candidate.independentCloseTimeoutMs > 0
      ? candidate.independentCloseTimeoutMs
      : DEFAULT_SETTINGS.independentCloseTimeoutMs;
  return {
    window: asWindowState(candidate.window),
    activeApp: typeof candidate.activeApp === 'string' ? candidate.activeApp : null,
    startWithWindows: candidate.startWithWindows !== false,
    colorScheme: candidate.colorScheme === 'light' ? 'light' : 'dark',
    language: parseLanguageChoice(candidate.language),
    independentCloseTimeoutMs: closeTimeout,
    globalShortcuts,
    lastTheme: asTheme(candidate.lastTheme),
    lastThemeByApp,
    disabledApps: asIdList(candidate.disabledApps),
    appOrder: asIdList(candidate.appOrder),
    onboarded: candidate.onboarded !== false,
    pin: parseStoredPin(candidate.pin),
    pinLockout: parseLockoutState(candidate.pinLockout),
    pinIdleMinutes: parseIdleLockMinutes(candidate.pinIdleMinutes),
    openWith: candidate.openWith === true,
  };
}

export function serializeSettings(settings: SuiteSettings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

export interface SettingsStore {
  load(): Promise<SuiteSettings>;
  save(settings: SuiteSettings): Promise<void>;
  /** Programa el guardado con antirrebote (400 ms). */
  scheduleSave(settings: SuiteSettings): void;
  /** Fuerza el guardado pendiente ahora mismo. */
  flush(): Promise<void>;
}

/**
 * Almacén de ajustes sobre un fichero. `log` recibe los avisos (fichero corrupto,
 * error de escritura) sin interrumpir el arranque.
 */
export function createSettingsStore(file: string, log: (message: string) => void = () => {}): SettingsStore {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: SuiteSettings | null = null;
  let writing: Promise<void> = Promise.resolve();

  const write = (settings: SuiteSettings): Promise<void> => {
    writing = writing
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        // Temporal y cambio de nombre: un corte a medias no puede dejar los ajustes (ni el PIN) rotos.
        const temporary = `${file}.tmp`;
        await writeFile(temporary, serializeSettings(settings), 'utf8');
        await rename(temporary, file);
      })
      .catch((error: unknown) => {
        log(`No se pudieron guardar los ajustes en ${file}: ${error instanceof Error ? error.message : String(error)}`);
      });
    return writing;
  };

  return {
    async load(): Promise<SuiteSettings> {
      let raw: string | null = null;
      try {
        raw = await readFile(file, 'utf8');
      } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') {
          log(`No se pudieron leer los ajustes (${file}); se usan los valores por defecto: ${error instanceof Error ? error.message : String(error)}`);
          return corruptDefaults();
        }
        return structuredClone(DEFAULT_SETTINGS);
      }
      try {
        JSON.parse(raw);
      } catch {
        log(`Los ajustes de ${file} están corruptos; se usan los valores por defecto.`);
        return corruptDefaults();
      }
      return parseSettings(raw);
    },

    save(settings: SuiteSettings): Promise<void> {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      pending = null;
      return write(settings);
    },

    scheduleSave(settings: SuiteSettings): void {
      pending = settings;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const value = pending;
        pending = null;
        if (value !== null) void write(value);
      }, SETTINGS_SAVE_DEBOUNCE_MS);
    },

    async flush(): Promise<void> {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      const value = pending;
      pending = null;
      if (value !== null) await write(value);
      await writing;
    },
  };
}
