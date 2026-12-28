// Ajustes de To-do en `settings.json` (v2): normalización campo a campo (nunca lanza al cargar)
// y escritura atómica. No importa `electron`: se prueba con Node a secas.

import { existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { TodoSettings } from '@todo/app/platform';
import { t } from '../i18n/index.ts';

/** Versión del esquema de `settings.json`. */
export const SETTINGS_VERSION = 2;

/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.todo-tmp';

/** Límites de la geometría de la ventana guardada. */
const MIN_WINDOW_WIDTH = 480;
const MIN_WINDOW_HEIGHT = 360;
const MAX_WINDOW_DIMENSION = 10_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Posición y tamaño de la ventana; lo usa `main`. `x`/`y` nulos = sin posición guardada. */
export interface TodoWindow {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}

/** Ventana por defecto: 1000×700, centrada (sin posición). */
export const DEFAULT_WINDOW: TodoWindow = { width: 1000, height: 700, x: null, y: null, maximized: false };

/** Contenido de `settings.json` ya normalizado. */
export interface TodoData {
  /** Carpeta elegida por el usuario; null = primer arranque. */
  folder: string | null;
  settings: TodoSettings;
  window: TodoWindow;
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

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Valores por defecto del contrato `todo-desktop`. */
export function defaultSettings(): TodoSettings {
  return {
    startWithWindows: true,
  };
}

/** Completa unos ajustes leídos con los valores por defecto campo a campo. */
export function normalizeSettings(value: unknown): TodoSettings {
  const raw = asRecord(value);
  const base = defaultSettings();
  if (raw === null) return base;
  return {
    startWithWindows: bool(raw['startWithWindows'], base.startWithWindows),
  };
}

function normalizeWindow(value: unknown): TodoWindow {
  const raw = asRecord(value);
  if (raw === null) return { ...DEFAULT_WINDOW };
  return {
    width: clampInt(raw['width'], MIN_WINDOW_WIDTH, MAX_WINDOW_DIMENSION, DEFAULT_WINDOW.width),
    height: clampInt(raw['height'], MIN_WINDOW_HEIGHT, MAX_WINDOW_DIMENSION, DEFAULT_WINDOW.height),
    x: typeof raw['x'] === 'number' && Number.isFinite(raw['x']) ? raw['x'] : null,
    y: typeof raw['y'] === 'number' && Number.isFinite(raw['y']) ? raw['y'] : null,
    maximized: bool(raw['maximized'], DEFAULT_WINDOW.maximized),
  };
}

/** Normaliza el `settings.json` entero; nunca lanza por contenido. Las claves de la v1 se ignoran. */
export function normalizeData(value: unknown): TodoData {
  const raw = asRecord(value);
  return {
    folder: stringOrNull(raw?.['folder']),
    settings: normalizeSettings(raw),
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
  async load(): Promise<TodoData> {
    return normalizeData(await this.readRaw());
  }

  /**
   * Como `load`, para la copia de seguridad: lanza si el fichero existe y no se entiende. Con los
   * valores por defecto, la copia saldría sin las carpetas del usuario y sin avisar.
   */
  async loadStrict(): Promise<TodoData> {
    const raw = await this.readRaw();
    if (raw === null && existsSync(this.file)) {
      throw new Error(t('No se pueden leer los ajustes de {file}: la copia no se ha hecho.', { file: this.file }));
    }
    return normalizeData(raw);
  }

  /** Guarda con escritura atómica. */
  save(data: TodoData): Promise<void> {
    return this.enqueue(() =>
      this.writeAtomicNow({
        version: SETTINGS_VERSION,
        folder: data.folder,
        startWithWindows: data.settings.startWithWindows,
        window: data.window,
      }),
    );
  }

  /** Objeto crudo del fichero; null si no existe, no se puede leer, no es JSON o no es un objeto. */
  private async readRaw(): Promise<Record<string, unknown> | null> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return null;
      console.error(`No se pudo leer «${this.file}»: ${errorMessage(error)}. Se usarán los valores por defecto.`);
      return null;
    }
    try {
      return asRecord(JSON.parse(raw) as unknown);
    } catch (error) {
      console.error(`«${this.file}» no es JSON válido: ${errorMessage(error)}. Se usarán los valores por defecto.`);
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
        console.error(`No se pudo borrar el temporal «${tmp}»: ${errorMessage(cleanupError)}.`);
      }
      throw error;
    }
  }
}
