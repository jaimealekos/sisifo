// Ajustes de correo en `<dataDir>/settings.json`: zoom, tema, cuentas y cuenta activa.
// Carga tolerante con reintentos ante bloqueos, copia del JSON corrupto y guardado agrupado.
// No importa `electron`.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { normalizeAccounts, normalizeActiveAccount } from './accounts.ts';
import type { MailAccount } from './accounts.ts';
import { DEFAULT_CONTENT_THEME, parseContentTheme } from './content-theme.ts';
import type { ContentTheme } from './content-theme.ts';
import { t } from './i18n/index.ts';

/** Espera entre la petición de guardado y la escritura. */
export const SAVE_DEBOUNCE_MS = 300;
/** Reintentos ante un fallo de lectura distinto de ENOENT (fichero bloqueado). */
export const READ_RETRIES = 2;
/** Espera entre reintentos de lectura. */
export const READ_RETRY_DELAY_MS = 50;

/** Fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.tmp';
/** Copia del último contenido que no se pudo aprovechar. */
const CORRUPT_SUFFIX = '.corrupto';

/** Dependencias inyectables para probar bloqueos y fallos de escritura sin tocar el disco. */
export interface SettingsStoreOptions {
  readRetries?: number;
  readRetryDelayMs?: number;
  delay?: (ms: number) => Promise<void>;
  readFile?: (file: string) => Promise<string>;
  writeFile?: (file: string, content: string) => Promise<void>;
  rename?: (from: string, to: string) => Promise<void>;
}

/** Contenido de `settings.json`. `accounts: null` indica ajustes sin lista (migrar). */
export interface GmailSettings {
  zoomLevel: number;
  contentTheme: ContentTheme;
  accounts: MailAccount[] | null;
  activeAccount: string | null;
}

/** Valores por defecto: zoom al 100 %, tema de Sísifo y sin lista de cuentas. */
export function defaultSettings(): GmailSettings {
  return {
    zoomLevel: 0,
    contentTheme: DEFAULT_CONTENT_THEME,
    accounts: null,
    activeAccount: null,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cloneSettings(settings: GmailSettings): GmailSettings {
  return {
    zoomLevel: settings.zoomLevel,
    contentTheme: settings.contentTheme,
    accounts: settings.accounts === null ? null : settings.accounts.map((account) => ({ ...account })),
    activeAccount: settings.activeAccount,
  };
}

/** Normaliza el contenido leído; `null` si ni siquiera es un objeto. */
function normalizeSettings(value: unknown): GmailSettings | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const zoom = record['zoomLevel'];
  const zoomLevel = typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : 0;
  const contentTheme = parseContentTheme(record['contentTheme']) ?? DEFAULT_CONTENT_THEME;
  const rawAccounts = record['accounts'];
  let accounts: MailAccount[] | null = null;
  if (Array.isArray(rawAccounts)) accounts = normalizeAccounts(rawAccounts);
  const activeAccount =
    accounts === null ? null : normalizeActiveAccount(record['activeAccount'], accounts);
  return { zoomLevel, contentTheme, accounts, activeAccount };
}

export class SettingsStore {
  private readonly file: string;
  private readonly readRetries: number;
  private readonly readRetryDelayMs: number;
  private readonly delay: (ms: number) => Promise<void>;
  private readonly readRaw: (file: string) => Promise<string>;
  private readonly writeRaw: (file: string, content: string) => Promise<void>;
  private readonly renameFile: (from: string, to: string) => Promise<void>;
  private pending: GmailSettings | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Cola de escrituras: dos guardados seguidos no entrelazan renombrados. */
  private writeChain: Promise<void> = Promise.resolve();
  /** Número de la última escritura encolada: solo esa puede quedar pendiente si falla. */
  private writeSeq = 0;
  /** Última escritura real, sin tragarse su error, para que `flush` lo propague. */
  private lastWrite: Promise<void> | null = null;

  /** `file`: ruta absoluta de `settings.json`. */
  constructor(file: string, options: SettingsStoreOptions = {}) {
    this.file = file;
    const retries = options.readRetries ?? READ_RETRIES;
    this.readRetries = Number.isFinite(retries) ? Math.max(0, Math.trunc(retries)) : READ_RETRIES;
    const delayMs = options.readRetryDelayMs ?? READ_RETRY_DELAY_MS;
    this.readRetryDelayMs = Number.isFinite(delayMs) ? Math.max(0, delayMs) : READ_RETRY_DELAY_MS;
    this.delay = options.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.readRaw = options.readFile ?? ((path) => readFile(path, 'utf8'));
    this.writeRaw = options.writeFile ?? ((path, content) => writeFile(path, content, 'utf8'));
    this.renameFile = options.rename ?? ((from, to) => rename(from, to));
  }

  /**
   * Lee los ajustes. Sin fichero o con contenido inválido → valores por defecto; sin una lista en
   * `accounts` → `accounts: null`. Lo que no se puede aprovechar (JSON inválido, raíz que no es un
   * objeto, `accounts` que no es lista) se copia antes a `settings.json.corrupto`. Un fallo de
   * lectura distinto de ENOENT se reintenta y, si persiste, rechaza sin tocar el fichero.
   */
  async load(): Promise<GmailSettings> {
    let raw: string | null = null;
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= this.readRetries; attempt += 1) {
      try {
        raw = await this.readRaw(this.file);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return defaultSettings();
        if (attempt < this.readRetries) await this.delay(this.readRetryDelayMs);
      }
    }
    if (raw === null) {
      throw new Error(
        t('No se pudo leer «{file}»: {reason}. Comprueba que no esté bloqueado y vuelve a intentarlo.', {
          file: this.file,
          reason: errorMessage(lastError),
        }),
      );
    }
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch (error) {
      await this.backUp(raw, t('no es JSON válido: {reason}', { reason: errorMessage(error) }));
      return defaultSettings();
    }
    const parsed = normalizeSettings(value);
    if (parsed === null) {
      await this.backUp(raw, t('no tiene el formato de ajustes esperado'));
      return defaultSettings();
    }
    const rawAccounts = (value as Record<string, unknown>)['accounts'];
    if (parsed.accounts === null && rawAccounts !== undefined && rawAccounts !== null) {
      await this.backUp(raw, t('tiene una lista de cuentas ilegible'));
    }
    return parsed;
  }

  /** Copia el contenido que se va a sustituir; si no puede, rechaza para no perderlo. */
  private async backUp(raw: string, reason: string): Promise<void> {
    const backup = `${this.file}${CORRUPT_SUFFIX}`;
    try {
      await this.writeRaw(backup, raw);
    } catch (error) {
      throw new Error(
        t('«{file}» {reason}, y no se pudo copiar a «{backup}»: {error}.', {
          file: this.file,
          reason,
          backup,
          error: errorMessage(error),
        }),
      );
    }
    console.warn(`«${this.file}» ${reason}. Se copió a «${backup}».`);
  }

  /** Agrupa los guardados: uno pendiente a la vez, escrito tras `SAVE_DEBOUNCE_MS`. */
  scheduleSave(settings: GmailSettings): void {
    this.pending = cloneSettings(settings);
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const data = this.pending;
      this.pending = null;
      if (data !== null) this.enqueue(data);
    }, SAVE_DEBOUNCE_MS);
    this.timer.unref?.();
  }

  /**
   * Escribe lo pendiente, incluido un guardado anterior que falló, y espera a que termine;
   * propaga el fallo de la última escritura.
   */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const data = this.pending;
    this.pending = null;
    if (data !== null) this.enqueue(data);
    await this.writeChain;
    if (this.lastWrite !== null) await this.lastWrite;
  }

  private enqueue(settings: GmailSettings): void {
    this.writeSeq += 1;
    const seq = this.writeSeq;
    const run = this.writeChain.then(() => this.writeNow(settings));
    this.lastWrite = run;
    // El `catch` evita un rechazo sin tratar y conserva los datos para el siguiente `flush`,
    // salvo que ya haya otros más nuevos.
    this.writeChain = run.catch(() => {
      if (seq === this.writeSeq && this.pending === null) this.pending = settings;
    });
  }

  private async writeNow(settings: GmailSettings): Promise<void> {
    const tmp = `${this.file}${TEMP_SUFFIX}`;
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await this.writeRaw(tmp, `${JSON.stringify(settings, null, 2)}\n`);
      await this.renameFile(tmp, this.file);
    } catch (error) {
      console.warn(`No se pudo guardar «${this.file}»: ${errorMessage(error)}.`);
      throw error;
    }
  }
}
