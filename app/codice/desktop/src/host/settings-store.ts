// Ajustes de este dispositivo en `settings.json`, con escritura atómica.
// No importa `electron`: se puede probar con Node a secas.

import { existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname } from 'node:path';
import type { DefaultView, DeviceSettings, VaultRef } from '../../../app/src/platform.ts';
import { t } from '../i18n/index.ts';
import { isErrno } from './fs-errors.ts';

/** Sin servidor por defecto: las notas son locales hasta que el usuario pone el suyo. */
const DEFAULT_SERVER_URL = '';
/** Zoom por defecto, en porcentaje. */
const DEFAULT_ZOOM = 100;
/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.codice-tmp';
const DEFAULT_VIEWS: readonly DefaultView[] = ['edit', 'read'];

/** Valores por defecto de platform.ts; `deviceName` es el nombre del equipo. */
function defaults(): DeviceSettings {
  return {
    deviceName: hostname(),
    serverUrl: DEFAULT_SERVER_URL,
    colorMode: 'system',
    defaultView: 'edit',
    zoom: DEFAULT_ZOOM,
    readableLineLength: true,
    spellcheck: true,
    recentVaults: [],
    reopenLastVault: true,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function validDefaultView(value: unknown): value is DefaultView {
  return typeof value === 'string' && (DEFAULT_VIEWS as readonly string[]).includes(value);
}

function validVaultRef(value: unknown): value is VaultRef {
  const record = asRecord(value);
  if (record === null) return false;
  return (
    typeof record.localId === 'string' &&
    typeof record.name === 'string' &&
    (record.folder === null || typeof record.folder === 'string') &&
    (record.remoteVaultId === null || typeof record.remoteVaultId === 'string')
  );
}

/**
 * Completa un objeto leído con los valores por defecto campo a campo.
 * Un campo inválido cae a su valor por defecto; el fichero entero inválido también.
 */
function normalize(parsed: Record<string, unknown> | null): DeviceSettings {
  const base = defaults();
  if (parsed === null) return base;
  return {
    deviceName:
      typeof parsed.deviceName === 'string' && parsed.deviceName !== '' ? parsed.deviceName : base.deviceName,
    serverUrl:
      typeof parsed.serverUrl === 'string' && parsed.serverUrl !== '' ? parsed.serverUrl : base.serverUrl,
    // En escritorio el modo lo fija Sísifo: siempre el del sistema.
    colorMode: 'system',
    defaultView: validDefaultView(parsed.defaultView) ? parsed.defaultView : base.defaultView,
    zoom:
      typeof parsed.zoom === 'number' && Number.isFinite(parsed.zoom) && parsed.zoom >= 80 && parsed.zoom <= 200
        ? parsed.zoom
        : base.zoom,
    readableLineLength:
      typeof parsed.readableLineLength === 'boolean' ? parsed.readableLineLength : base.readableLineLength,
    spellcheck: typeof parsed.spellcheck === 'boolean' ? parsed.spellcheck : base.spellcheck,
    reopenLastVault: typeof parsed.reopenLastVault === 'boolean' ? parsed.reopenLastVault : base.reopenLastVault,
    recentVaults: Array.isArray(parsed.recentVaults) ? parsed.recentVaults.filter(validVaultRef) : base.recentVaults,
  };
}

export class SettingsStore {
  private readonly file: string;
  /** Cola de escrituras: dos guardados simultáneos no entrelazan sus lecturas/renombrados. */
  private writeChain: Promise<void> = Promise.resolve();

  /** `file`: ruta absoluta de `settings.json`. */
  constructor(file: string) {
    this.file = file;
  }

  /** Lee los ajustes; ausente o inválido → valores por defecto (nunca lanza por contenido). */
  async load(): Promise<DeviceSettings> {
    return normalize(await this.readRaw());
  }

  /**
   * Como `load`, para la copia de seguridad: lanza si el fichero existe y no se entiende. Con los
   * valores por defecto, la copia saldría sin las carpetas del usuario y sin avisar.
   */
  async loadStrict(): Promise<DeviceSettings> {
    const raw = await this.readRaw();
    if (raw === null && existsSync(this.file)) {
      throw new Error(t('No se pueden leer los ajustes de {file}: la copia no se ha hecho.', { file: this.file }));
    }
    return normalize(raw);
  }

  /** Guarda los ajustes con escritura atómica, conservando campos ajenos (p. ej. `window`). */
  save(settings: DeviceSettings): Promise<void> {
    return this.enqueue(async () => {
      const existing = (await this.readRaw()) ?? {};
      await this.writeAtomicNow({ ...existing, ...settings });
    });
  }

  /** Guarda el campo extra `window` (fuera de `DeviceSettings`) sin tocar el resto. */
  saveWindow(window: unknown): Promise<void> {
    return this.enqueue(async () => {
      const existing = (await this.readRaw()) ?? {};
      await this.writeAtomicNow({ ...existing, window });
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
      return asRecord(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  /** Serializa las escrituras: la siguiente espera a que termine la anterior. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.writeChain.then(task);
    // Un fallo no debe romper la cola; el error sí llega a quien llamó.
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

/** Una instancia por ruta: módulo y anfitrión comparten la cola de escritura de settings.json. */
const stores = new Map<string, SettingsStore>();

/** Devuelve la instancia única de `SettingsStore` para una ruta. */
export function storeFor(file: string): SettingsStore {
  const existing = stores.get(file);
  if (existing !== undefined) return existing;
  const store = new SettingsStore(file);
  stores.set(file, store);
  return store;
}
