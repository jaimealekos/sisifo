// Ajustes de Memento en `settings.json`: normalización campo a campo (nunca lanza al
// cargar) y escritura atómica. No importa `electron`: se prueba con Node a secas.

import { existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  Account,
  CalendarConfig,
  CalendarGroup,
  ProviderKind,
  Settings,
} from '@memento/core';
import { msg, t } from '../i18n/index.ts';

/** Versión del esquema de `settings.json`. */
export const SETTINGS_VERSION = 1;

/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.memento-tmp';

const DEFAULT_VIEWS: readonly Settings['defaultView'][] = ['month', 'week', 'day', 'agenda'];
const PROVIDER_KINDS: readonly ProviderKind[] = ['caldav', 'google', 'ics'];
const CALENDAR_GROUPS: readonly CalendarGroup[] = ['mine', 'shared'];
const LOCAL_OVERRIDES = ['name', 'color'] as const;

/** Nombre y color con los que se propone un calendario recién descubierto. */
export const DEFAULT_CALENDAR_NAME = msg('Calendario');
export const DEFAULT_CALENDAR_COLOR = '#6650e0';

/** Posición y tamaño de la ventana; lo usa `main`. `x`/`y` nulos = sin posición guardada. */
export interface MementoWindow {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}

/** Ventana por defecto: 1280×820, centrada (sin posición). */
export const DEFAULT_WINDOW: MementoWindow = { width: 1280, height: 820, x: null, y: null, maximized: false };

/** Contenido de `settings.json` ya normalizado. */
export interface MementoData {
  settings: Settings;
  accounts: Account[];
  calendars: CalendarConfig[];
  window: MementoWindow;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Valores por defecto del contrato `host`. */
export function defaultSettings(): Settings {
  return {
    skin: null,
    themesDir: null,
    syncIntervalMinutes: 5,
    weekNumbers: false,
    startWithWindows: true,
    notifications: true,
    defaultView: 'month',
    defaultCalendarId: null,
    defaultAlarmMinutes: 10,
    googleClientId: null,
    googleClientSecret: null,
    sidebarCollapsed: false,
    zoom: 100,
    portableSecrets: false,
  };
}

/** Completa unos ajustes leídos con los valores por defecto campo a campo. */
export function normalizeSettings(value: unknown): Settings {
  const raw = asRecord(value);
  const base = defaultSettings();
  if (raw === null) return base;
  const view = raw['defaultView'];
  const defaultAlarm = raw['defaultAlarmMinutes'];
  return {
    skin: optionalString(raw['skin']),
    themesDir: stringOrNull(raw['themesDir']),
    syncIntervalMinutes: clampInt(raw['syncIntervalMinutes'], 1, 120, base.syncIntervalMinutes),
    weekNumbers: bool(raw['weekNumbers'], base.weekNumbers),
    startWithWindows: bool(raw['startWithWindows'], base.startWithWindows),
    notifications: bool(raw['notifications'], base.notifications),
    defaultView: (DEFAULT_VIEWS as readonly string[]).includes(view as string)
      ? (view as Settings['defaultView'])
      : base.defaultView,
    defaultCalendarId: optionalString(raw['defaultCalendarId']),
    defaultAlarmMinutes: defaultAlarm === null
      ? null
      : clampInt(defaultAlarm, 0, 10_080, base.defaultAlarmMinutes ?? 10),
    googleClientId: stringOrNull(raw['googleClientId']),
    googleClientSecret: stringOrNull(raw['googleClientSecret']),
    sidebarCollapsed: bool(raw['sidebarCollapsed'], base.sidebarCollapsed),
    zoom: clampInt(raw['zoom'], 80, 200, base.zoom),
    portableSecrets: bool(raw['portableSecrets'], base.portableSecrets),
  };
}

function accountOf(value: unknown): Account | null {
  const raw = asRecord(value);
  if (raw === null) return null;
  const kind = raw['kind'];
  if (typeof raw['id'] !== 'string' || (kind !== 'caldav' && kind !== 'google')) return null;
  if (typeof raw['username'] !== 'string') return null;
  return {
    id: raw['id'],
    kind,
    label: typeof raw['label'] === 'string' && raw['label'] !== '' ? raw['label'] : raw['username'],
    username: raw['username'],
  };
}

/** Color `#rrggbb` en minúsculas o el color por defecto. */
function colorOf(value: unknown): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value.trim())) {
    return `#${value.trim().slice(1, 7).toLowerCase()}`;
  }
  return DEFAULT_CALENDAR_COLOR;
}

function localOverridesOf(value: unknown): Array<'name' | 'color'> {
  if (!Array.isArray(value)) return [];
  const result: Array<'name' | 'color'> = [];
  for (const item of value) {
    if ((item === 'name' || item === 'color') && !result.includes(item)) result.push(item);
  }
  return result;
}

function calendarOf(value: unknown): CalendarConfig | null {
  const raw = asRecord(value);
  if (raw === null) return null;
  const kind = raw['kind'];
  if (typeof raw['id'] !== 'string' || !(PROVIDER_KINDS as readonly string[]).includes(kind as string)) return null;
  if (typeof raw['url'] !== 'string') return null;
  const group = raw['group'];
  return {
    id: raw['id'],
    accountId: optionalString(raw['accountId']),
    kind: kind as ProviderKind,
    url: raw['url'],
    name: typeof raw['name'] === 'string' && raw['name'] !== '' ? raw['name'] : t(DEFAULT_CALENDAR_NAME),
    color: colorOf(raw['color']),
    group: (CALENDAR_GROUPS as readonly string[]).includes(group as string) ? (group as CalendarGroup) : 'mine',
    readOnly: bool(raw['readOnly'], false),
    hidden: bool(raw['hidden'], false),
    highlighted: bool(raw['highlighted'], false),
    order: typeof raw['order'] === 'number' && Number.isFinite(raw['order']) ? raw['order'] : 0,
    localOverrides: localOverridesOf(raw['localOverrides']),
  };
}

function normalizeWindow(value: unknown): MementoWindow {
  const raw = asRecord(value);
  if (raw === null) return { ...DEFAULT_WINDOW };
  return {
    width: clampInt(raw['width'], 480, 10_000, DEFAULT_WINDOW.width),
    height: clampInt(raw['height'], 360, 10_000, DEFAULT_WINDOW.height),
    x: typeof raw['x'] === 'number' && Number.isFinite(raw['x']) ? raw['x'] : null,
    y: typeof raw['y'] === 'number' && Number.isFinite(raw['y']) ? raw['y'] : null,
    maximized: bool(raw['maximized'], DEFAULT_WINDOW.maximized),
  };
}

function byId<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** Normaliza el `settings.json` entero; nunca lanza por contenido. */
export function normalizeData(value: unknown): MementoData {
  const raw = asRecord(value);
  const accounts = Array.isArray(raw?.['accounts'])
    ? byId(raw['accounts'].flatMap((item) => { const account = accountOf(item); return account === null ? [] : [account]; }))
    : [];
  const calendars = Array.isArray(raw?.['calendars'])
    ? byId(raw['calendars'].flatMap((item) => { const cal = calendarOf(item); return cal === null ? [] : [cal]; }))
    : [];
  return {
    settings: normalizeSettings(raw?.['settings']),
    accounts,
    calendars,
    window: normalizeWindow(raw?.['window']),
  };
}

function isErrno(error: unknown, ...codes: string[]): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && codes.includes(code);
}

export class SettingsStore {
  private readonly file: string;
  /** Cola de escrituras: dos guardados seguidos no entrelazan renombrados. */
  private writeChain: Promise<void> = Promise.resolve();

  /** `file`: ruta absoluta de `settings.json`. */
  constructor(file: string) {
    this.file = file;
  }

  /** Lee y normaliza; ausente o inválido → valores por defecto (nunca lanza por contenido). */
  async load(): Promise<MementoData> {
    return normalizeData(await this.readRaw());
  }

  /**
   * Como `load`, para la copia de seguridad: lanza si el fichero existe y no se entiende. Con los
   * valores por defecto, la copia saldría sin las carpetas del usuario y sin avisar.
   */
  async loadStrict(): Promise<MementoData> {
    const raw = await this.readRaw();
    if (raw === null && existsSync(this.file)) {
      throw new Error(t('No se pueden leer los ajustes de {file}: la copia no se ha hecho.', { file: this.file }));
    }
    return normalizeData(raw);
  }

  /** Guarda con escritura atómica; conserva campos ajenos que haya en el fichero. */
  save(data: MementoData): Promise<void> {
    return this.enqueue(async () => {
      const existing = (await this.readRaw()) ?? {};
      await this.writeAtomicNow({
        ...existing,
        version: SETTINGS_VERSION,
        settings: data.settings,
        accounts: data.accounts,
        calendars: data.calendars,
        window: data.window,
      });
    });
  }

  /** Objeto crudo del fichero; null si no existe, no es JSON o no es un objeto. */
  private async readRaw(): Promise<Record<string, unknown> | null> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return null;
      throw error;
    }
    try {
      return asRecord(JSON.parse(raw) as unknown);
    } catch {
      return null;
    }
  }

  /** Serializa las escrituras; un fallo no rompe la cola. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.writeChain.then(task);
    this.writeChain = run.catch(() => {});
    return run;
  }

  private async writeAtomicNow(data: Record<string, unknown>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = this.file + TEMP_SUFFIX;
    try {
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(JSON.stringify(data, null, 2));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(tmp, this.file);
    } catch (error) {
      try {
        await rm(tmp, { force: true });
      } catch (cleanupError) {
        if (!isErrno(cleanupError, 'ENOENT', 'ENOTDIR')) throw cleanupError;
      }
      throw error;
    }
  }
}
