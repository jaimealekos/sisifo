// Configuración compartida en `.codice/`: iconos y carpetas, apariencia y temas.
//

import { decodeText, encodeText, FileNotFoundError } from '@codice/core';
import type { VaultHost } from '../platform.ts';
import { InvalidNameError, validateName } from './names.ts';
import type { FolderConfig } from './tree.ts';
import { locale, t } from '../i18n/index.ts';

const FOLDERS_PATH = '.codice/folders.json';
const APPEARANCE_PATH = '.codice/appearance.json';
const THEMES_PREFIX = '.codice/themes/';

/** Lee y escribe `.codice/folders.json` y `.codice/appearance.json`; lista `.codice/themes/*.css`. */
export class VaultConfig {
  private readonly host: VaultHost;

  constructor(host: VaultHost) {
    this.host = host;
  }

  /** Fichero ausente o inválido → { icons: {}, folders: [] }. */
  async loadFolders(): Promise<FolderConfig> {
    return toFolderData(await this.readJson(FOLDERS_PATH));
  }

  /**
   * Aplica cambios sobre `folders.json` conservando las claves desconocidas.
   * Relee del host en cada escritura para no pisar un fichero que acaba de llegar por sincronización.
   */
  async updateFolders(mutate: (data: FolderConfig) => void): Promise<FolderConfig> {
    const raw = (await this.readJson(FOLDERS_PATH)) ?? {};
    const data = toFolderData(raw);
    mutate(data);
    raw.icons = data.icons;
    raw.folders = data.folders;
    await this.writeJson(FOLDERS_PATH, raw);
    return data;
  }

  async setIcon(rootFolder: string, icon: string | null): Promise<FolderConfig> {
    if (rootFolder.includes('/')) {
      throw new InvalidNameError(
        t('Los iconos solo se pueden poner en carpetas de la raíz; «{folder}» no lo es.', { folder: rootFolder }),
      );
    }
    return this.updateFolders((data) => {
      if (icon === null) delete data.icons[rootFolder];
      else data.icons[rootFolder] = icon;
    });
  }

  async loadAppearance(): Promise<{ theme: string | null }> {
    const raw = (await this.readJson(APPEARANCE_PATH)) ?? {};
    return { theme: typeof raw.theme === 'string' ? raw.theme : null };
  }

  async setTheme(name: string | null): Promise<void> {
    const raw = (await this.readJson(APPEARANCE_PATH)) ?? {};
    raw.theme = name;
    await this.writeJson(APPEARANCE_PATH, raw);
  }

  /** Nombres sin `.css`, orden alfabético sin mayúsculas. */
  async listThemes(): Promise<string[]> {
    const files = await this.host.list();
    const names: string[] = [];
    for (const path of files.keys()) {
      if (!path.startsWith(THEMES_PREFIX)) continue;
      const rest = path.slice(THEMES_PREFIX.length);
      if (rest.includes('/') || !rest.toLowerCase().endsWith('.css')) continue;
      names.push(rest.slice(0, -'.css'.length));
    }
    const collator = new Intl.Collator(locale(), { sensitivity: 'base' });
    names.sort((a, b) => collator.compare(a, b));
    return names;
  }

  /** null si no existe o si el nombre no es válido (nada de `..` ni reservados). */
  async readTheme(name: string): Promise<string | null> {
    if (validateName(name, new Set(), 'note') !== null) return null;
    try {
      const bytes = await this.host.read(`${THEMES_PREFIX}${name}.css`);
      return decodeText(bytes);
    } catch (error) {
      if (error instanceof FileNotFoundError) return null;
      throw error;
    }
  }

  /** Crea o sustituye `.codice/themes/<name>.css`. Devuelve la ruta. */
  async writeTheme(name: string, css: string): Promise<string> {
    const invalid = validateName(name, new Set(), 'note');
    if (invalid !== null) throw new InvalidNameError(invalid);
    const path = `${THEMES_PREFIX}${name}.css`;
    await this.host.write(path, encodeText(css));
    return path;
  }

  private async readJson(path: string): Promise<Record<string, unknown> | null> {
    let bytes: Uint8Array;
    try {
      bytes = await this.host.read(path);
    } catch (error) {
      if (error instanceof FileNotFoundError) return null;
      throw error;
    }
    const text = decodeText(bytes);
    if (text === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  }

  private async writeJson(path: string, data: Record<string, unknown>): Promise<void> {
    await this.host.write(path, encodeText(`${JSON.stringify(data, null, 2)}\n`));
  }
}

/** Colores admitidos para un icono Lucide en `folders.json`. */
export const LUCIDE_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'purple',
  'pink',
  'gray',
] as const;

export type LucideColor = (typeof LUCIDE_COLORS)[number];

/** Valor de `folders.json` ya interpretado. */
export type InterpretedIcon =
  | { kind: 'emoji'; value: string }
  | { kind: 'lucide'; name: string; color: LucideColor | null }
  | { kind: 'invalid' };

/** Forma de un nombre Lucide, con color opcional tras dos puntos. */
const LUCIDE_VALUE = /^[a-z0-9]+(-[a-z0-9]+)*(:[a-z]+)?$/;

/**
 * Interpreta el valor de `folders.json` sin tocar el fichero: emoji, Lucide `{name,color}`
 * o inválido (vacío o color fuera de la lista, que cae al icono de carpeta por defecto).
 */
export function interpretIcon(value: string): InterpretedIcon {
  if (value === '') return { kind: 'invalid' };
  if (!LUCIDE_VALUE.test(value)) return { kind: 'emoji', value };
  const colon = value.indexOf(':');
  if (colon === -1) return { kind: 'lucide', name: value, color: null };
  const name = value.slice(0, colon);
  const color = value.slice(colon + 1);
  if (!(LUCIDE_COLORS as readonly string[]).includes(color)) return { kind: 'invalid' };
  return { kind: 'lucide', name, color: color as LucideColor };
}

function toFolderData(raw: Record<string, unknown> | null): FolderConfig {
  const icons: Record<string, string> = {};
  if (raw !== null && typeof raw.icons === 'object' && raw.icons !== null && !Array.isArray(raw.icons)) {
    for (const [key, value] of Object.entries(raw.icons)) {
      if (typeof value === 'string') icons[key] = value;
    }
  }
  const folders =
    raw !== null && Array.isArray(raw.folders)
      ? raw.folders.filter((entry): entry is string => typeof entry === 'string')
      : [];
  return { icons, folders };
}
