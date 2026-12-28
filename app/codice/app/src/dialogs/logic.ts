// Funciones puras de las pantallas secundarias.
// Medidas, textos y orden salen del diseño.

import type { FileVersion } from '@codice/core';
import type { DeviceSettings, ServerCheck, VaultHost, VaultRef } from '../platform.ts';
import { conflictBlocks } from '../documents/index.ts';
import { locale, msg, t } from '../i18n/index.ts';

/** Aviso de vault abierto que devuelve un diálogo; `host` solo llega en la descarga de «Conectar vault». */
export type OnOpened = (ref: VaultRef, host?: VaultHost) => void;

/** Agrupa las versiones por día natural de `createdAt`, en el orden en que llegan. */
export function groupVersionsByDay(
  versions: FileVersion[],
  now: Date,
): { label: string; items: FileVersion[] }[] {
  const today = startOfDay(now);
  const groups: { label: string; items: FileVersion[] }[] = [];
  const positions = new Map<string, number>();
  for (const version of versions) {
    const date = new Date(version.createdAt);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    let position = positions.get(key);
    if (position === undefined) {
      position = groups.length;
      positions.set(key, position);
      groups.push({ label: dayLabel(date, today), items: [] });
    }
    groups[position]!.items.push(version);
  }
  return groups;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayLabel(date: Date, today: number): string {
  const days = Math.round((today - startOfDay(date)) / 86_400_000);
  if (days === 0) return t('Hoy');
  if (days === 1) return t('Ayer');
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/** Sin mayúsculas ni acentos; los espacios cuentan como `-`. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function compareNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Iconos que encajan con `query` (§5.6): nombre exacto, después nombres que empiezan por el texto
 * (por nombre), después los que tienen una etiqueta de `tags` que lo contiene (por nombre).
 * Campo vacío → todos, por nombre.
 */
export function filterIcons(
  names: readonly string[],
  tags: Readonly<Record<string, readonly string[]>>,
  query: string,
): string[] {
  const needle = normalize(query);
  if (needle === '') return [...names].sort(compareNames);

  const exact: string[] = [];
  const prefix: string[] = [];
  const tagged: string[] = [];
  for (const name of names) {
    const normalized = normalize(name);
    if (normalized === needle) {
      exact.push(name);
      continue;
    }
    if (normalized.startsWith(needle)) {
      prefix.push(name);
      continue;
    }
    const labels = tags[name] ?? [];
    if (labels.some((label) => normalize(label).includes(needle))) tagged.push(name);
  }
  exact.sort(compareNames);
  prefix.sort(compareNames);
  tagged.sort(compareNames);
  return [...exact, ...prefix, ...tagged];
}

/** Campos de `emojibase-data/es/compact.json` que usa el selector. */
export interface EmojiEntry {
  hexcode?: string;
  label: string;
  unicode: string;
  tags?: readonly string[];
  shortcodes?: readonly string[];
  group?: number;
}

/** Categorías de emojibase en el orden del diseño; se omite el grupo «componentes» (2). */
export const EMOJI_GROUPS: readonly { id: number; label: string }[] = [
  { id: 0, label: msg('Caras y emociones') },
  { id: 1, label: msg('Personas') },
  { id: 3, label: msg('Animales y naturaleza') },
  { id: 4, label: msg('Comida y bebida') },
  { id: 5, label: msg('Viajes y lugares') },
  { id: 6, label: msg('Actividades') },
  { id: 7, label: msg('Objetos') },
  { id: 8, label: msg('Símbolos') },
  { id: 9, label: msg('Banderas') },
];

const EMOJI_GROUP_IDS = new Set(EMOJI_GROUPS.map((group) => group.id));

/** Sin mayúsculas ni tildes; conserva espacios, signos y `_` de los shortcodes. */
function foldEmoji(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Emojis que encajan con `query` (§5.6): etiqueta exacta, etiqueta que empieza por el texto,
 * palabra clave o shortcode que empieza por el texto, y el resto de coincidencias.
 * Campo vacío → todos.
 */
export function filterEmojis(emojis: readonly EmojiEntry[], query: string): EmojiEntry[] {
  const visible = emojis.filter((emoji) => emoji.group !== undefined && EMOJI_GROUP_IDS.has(emoji.group));
  const needle = foldEmoji(query.trim());
  if (needle === '') return [...visible];

  const ranked: { emoji: EmojiEntry; rank: number }[] = [];
  for (const emoji of visible) {
    const label = foldEmoji(emoji.label);
    const keys = [...(emoji.tags ?? []), ...(emoji.shortcodes ?? [])].map(foldEmoji);
    let rank: number;
    if (label === needle) rank = 0;
    else if (label.startsWith(needle)) rank = 1;
    else if (keys.some((key) => key.startsWith(needle))) rank = 2;
    else if (label.includes(needle) || keys.some((key) => key.includes(needle))) rank = 3;
    else continue;
    ranked.push({ emoji, rank });
  }
  const emojiCollator = new Intl.Collator(locale(), { sensitivity: 'base' });
  ranked.sort((a, b) => a.rank - b.rank || emojiCollator.compare(a.emoji.label, b.emoji.label));
  return ranked.map((entry) => entry.emoji);
}

/**
 * Agrupa los emojis por categoría de emojibase, en el orden de `EMOJI_GROUPS` y conservando el
 * orden de `emojis` dentro de cada grupo. Los grupos ausentes y el de componentes se omiten.
 */
export function groupEmojis(emojis: readonly EmojiEntry[]): { label: string; items: EmojiEntry[] }[] {
  const groups: { label: string; items: EmojiEntry[] }[] = [];
  for (const group of EMOJI_GROUPS) {
    const items = emojis.filter((emoji) => emoji.group === group.id);
    if (items.length > 0) groups.push({ label: t(group.label), items });
  }
  return groups;
}

/** Añade a cada emoji los shortcodes de `cldr.json` indexados por `hexcode`. */
export function mergeShortcodes(
  emojis: readonly EmojiEntry[],
  shortcodes: Readonly<Record<string, string | readonly string[]>>,
): EmojiEntry[] {
  return emojis.map((emoji) => {
    const value = emoji.hexcode === undefined ? undefined : shortcodes[emoji.hexcode];
    if (value === undefined) return emoji;
    const extra = typeof value === 'string' ? [value] : value;
    const current = emoji.shortcodes ?? [];
    const merged = [...current, ...extra.filter((code) => !current.includes(code))];
    return { ...emoji, shortcodes: merged };
  });
}

/** Carga `emojibase-data/es` (compacto + shortcodes cldr) al abrir la pestaña Emoji por primera vez. */
export async function loadEmojis(): Promise<EmojiEntry[]> {
  const [compact, shortcodes] = await Promise.all([
    import('emojibase-data/es/compact.json', { with: { type: 'json' } }),
    import('emojibase-data/es/shortcodes/cldr.json', { with: { type: 'json' } }),
  ]);
  return mergeShortcodes(compact.default, shortcodes.default);
}

export type EmojiArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/**
 * Siguiente emoji con las flechas: calcula fila y columna dentro del grupo
 * para no saltar de columna en las últimas filas incompletas ni cruzar de grupo.
 */
export function emojiArrow(
  groups: readonly { items: readonly EmojiEntry[] }[],
  current: string | null,
  key: EmojiArrowKey,
  columns = 10,
): string | null {
  const filled = groups.filter((group) => group.items.length > 0);
  if (filled.length === 0) return null;

  let groupIndex = 0;
  let index = -1;
  if (current !== null) {
    for (let g = 0; g < filled.length; g += 1) {
      const found = filled[g]!.items.findIndex((emoji) => emoji.unicode === current);
      if (found >= 0) {
        groupIndex = g;
        index = found;
        break;
      }
    }
  }
  if (index < 0) return filled[0]!.items[0]?.unicode ?? null;

  const items = filled[groupIndex]!.items;
  const row = Math.floor(index / columns);
  const column = index % columns;
  let nextRow = row;
  let nextColumn = column;
  switch (key) {
    case 'ArrowDown':
      nextRow = row + 1;
      break;
    case 'ArrowUp':
      nextRow = row - 1;
      break;
    case 'ArrowLeft':
      nextColumn = column - 1;
      if (nextColumn < 0) {
        nextRow = row - 1;
        nextColumn = columns - 1;
      }
      break;
    case 'ArrowRight':
      nextColumn = column + 1;
      if (nextColumn >= columns) {
        nextRow = row + 1;
        nextColumn = 0;
      }
      break;
  }

  let target = nextRow * columns + nextColumn;
  if (target < 0) return items[0]?.unicode ?? null;
  if (target >= items.length) {
    const lastRow = Math.floor((items.length - 1) / columns);
    target = nextRow > lastRow ? index : Math.min(nextRow * columns + column, items.length - 1);
  }
  return items[target]?.unicode ?? null;
}

/** Diferencia por líneas: cuántas líneas añade `newer` y cuántas quita respecto a `older`. */
export function lineDelta(older: string, newer: string): { added: number; removed: number } {
  const a = splitLines(older);
  const b = splitLines(newer);
  const common = longestCommonSubsequence(a, b);
  return { added: b.length - common, removed: a.length - common };
}

function splitLines(text: string): string[] {
  return text === '' ? [] : text.split('\n');
}

function longestCommonSubsequence(a: readonly string[], b: readonly string[]): number {
  const width = b.length;
  let previous = new Array<number>(width + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array<number>(width + 1).fill(0);
    for (let j = 1; j <= width; j += 1) {
      current[j] =
        a[i - 1] === b[j - 1]
          ? (previous[j - 1] ?? 0) + 1
          : Math.max(previous[j] ?? 0, current[j - 1] ?? 0);
    }
    previous = current;
  }
  return previous[width] ?? 0;
}

/** Añade `ref` a `recentVaults`, el más reciente primero, sin duplicados. */
export function withRecentVault(settings: DeviceSettings, ref: VaultRef): DeviceSettings {
  return {
    ...settings,
    recentVaults: [ref, ...settings.recentVaults.filter((known) => known.localId !== ref.localId)],
  };
}

/** Una línea del diff de versiones. */
export interface DiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
}

/**
 * Diff por líneas entre `older` y `newer` reutilizando el diff de líneas de ui-documents (sin dependencias nuevas).
 * `add` son líneas que solo están en `newer`; `del`, las que solo están en `older`.
 */
export function diffLines(older: string, newer: string): DiffLine[] {
  if (older === '' || newer === '') {
    const removed = older === '' ? [] : splitLines(stripTrailingNewline(older));
    const added = newer === '' ? [] : splitLines(stripTrailingNewline(newer));
    return [
      ...removed.map((text): DiffLine => ({ kind: 'del', text })),
      ...added.map((text): DiffLine => ({ kind: 'add', text })),
    ];
  }
  const lines: DiffLine[] = [];
  for (const block of conflictBlocks(stripTrailingNewline(older), stripTrailingNewline(newer))) {
    if (block.kind === 'same') {
      for (const text of block.lines) lines.push({ kind: 'same', text: stripCr(text) });
      continue;
    }
    for (const text of block.mine) lines.push({ kind: 'del', text: stripCr(text) });
    for (const text of block.theirs) lines.push({ kind: 'add', text: stripCr(text) });
  }
  return lines;
}

function stripTrailingNewline(text: string): string {
  return text.endsWith('\n') ? text.slice(0, -1) : text;
}

function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/** Texto de éxito al comprobar el servidor. */
export function successText(result: Extract<ServerCheck, { ok: true }>): string {
  if (result.info.mode === 'dev') return t('Conectado con el servidor de pruebas.');
  return t('Conectado con el servidor como {user}@ (este equipo: {device}).', {
    user: result.info.user,
    device: result.info.device,
  });
}

/** Texto de fallo al comprobar el servidor. */
export function failureText(reason: 'invalid-url' | 'unreachable' | 'forbidden' | 'not-codice', url: string): string {
  switch (reason) {
    case 'invalid-url':
      return t('La dirección no es válida. Escribe la URL completa, por ejemplo https://codice.tu-tailnet.ts.net.');
    case 'unreachable':
      return t('No se puede conectar con {url}. Comprueba que este equipo está en la tailnet y que el servidor está encendido.', {
        url,
      });
    case 'forbidden':
      return t('El servidor ha rechazado a este usuario de Tailscale. Pide que lo añadan a CODICE_ALLOWED_USERS.');
    case 'not-codice':
      return t('Esa dirección responde, pero no es un servidor de Codice. Revisa la URL.');
  }
}

/** Mensaje de un error de plataforma, sin tragárselo. */
export function messageOf(cause: unknown, fallback = t('Ha ocurrido un error inesperado.')): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** El servidor rechazó crear el vault porque ya existe (`ServerError` 409 `vault_exists`, §2.2). */
export function isVaultExistsError(cause: unknown): boolean {
  return (
    typeof cause === 'object' && cause !== null && (cause as { code?: unknown }).code === 'vault_exists'
  );
}

/** El vault que se quería borrar ya no existe (`ServerError` 404 `vault_not_found`, §2.2). */
export function isVaultNotFoundError(cause: unknown): boolean {
  return (
    typeof cause === 'object' && cause !== null && (cause as { code?: unknown }).code === 'vault_not_found'
  );
}

/**
 * Primer nombre libre para un vault: `base` si no está ocupado, si no «<base> 2», «<base> 3»…
 *.
 */
export function proposeVaultName(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** Recuento de ficheros en singular o plural. */
export function vaultFilesText(files: number): string {
  return files === 1
    ? t('1 fichero')
    : t('{count} ficheros', { count: files.toLocaleString(locale()) });
}
