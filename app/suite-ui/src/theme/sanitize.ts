// Filtrado del CSS de un tema: solo selectores y declaraciones admitidos.
// e el diseño.

import { rgbaToHex, toRgba } from './color.ts';
import { locale } from '../i18n/index.ts';
import { t } from '../i18n/ui.ts';
import { THEME_TOKENS, type ThemeMode } from './whitelist.ts';

export interface ThemeIssue {
  /** Línea (desde 1) del fichero donde está la declaración o regla ignorada. */
  line: number;
  /**
   * Mensaje en castellano: qué se ignoró y por qué. Puede contener texto del usuario
   * (selector, token o valor); se pinta siempre como texto, nunca con innerHTML.
   */
  message: string;
}

export interface ParsedTheme {
  /** Solo tokens válidos; clave sin `--`. */
  dark: Record<string, string>;
  light: Record<string, string>;
  issues: ThemeIssue[];
  /** Error de lectura que anula el tema entero, o null. */
  fatal: string | null;
}

const MAX_THEME_BYTES = 256 * 1024;
const ALLOWED_SELECTORS = new Set(['.theme-dark', '.theme-light']);
const THEME_TOKEN_SET = new Set(THEME_TOKENS);

/** Tokens que existen en tokens.css pero no son colores tematizables (§1.2 y §1.3). */
const NON_COLOR_TOKENS = new Set([
  'font-ui', 'font-text', 'font-editor', 'font-mono',
  'fs-ui-xs', 'fs-ui-s', 'fs-ui', 'fs-ui-l', 'fs-ui-xl', 'lh-ui',
  'fw-regular', 'fw-medium', 'fw-ui-strong', 'fw-semibold', 'fw-heading', 'fw-bold', 'ls-label',
  'fs-text', 'lh-text', 'p-spacing', 'fs-code', 'lh-code', 'fs-inline-title',
  'fs-h1', 'fs-h2', 'fs-h3', 'fs-h4', 'fs-h5', 'fs-h6',
  'lh-h1', 'lh-h2', 'lh-h3', 'lh-h4', 'lh-h5', 'lh-h6',
  'ls-h1', 'ls-h2', 'ls-h3', 'ls-h4', 'ls-h5', 'ls-h6',
  'lh-heading', 'lh-heading-s', 'ls-heading',
  'mt-h1', 'mt-h2', 'mt-h3', 'mt-h4', 'mt-h5', 'mt-h6', 'after-heading', 'list-indent', 'li-spacing',
  'fs-table', 'cell-pad', 'quote-w', 'quote-pad', 'hr-w', 'hr-margin', 'fs-tag',
  'ribbon-w', 'sidebar-w', 'sidebar-min-w', 'sidebar-max-w', 'right-w', 'right-open-w',
  'tab-bar-h', 'tab-h', 'tab-max-w', 'tab-min-w', 'view-header-h', 'status-h', 'vault-bar-h', 'row-h',
  'indent', 'line-width', 'editor-pad-x', 'editor-pad-top', 'editor-pad-bottom', 'winctl-w',
  'ib-size', 'btn-h', 'btn-h-s', 'menu-item-h', 'icon-ui', 'icon-tree', 'icon-s', 'icon-xs', 'focus-w', 'hit-touch',
  'r-xs', 'r-s', 'r-m', 'r-l', 'r-tab', 'r-pill',
  's-1', 's-2', 's-3', 's-4', 's-5', 's-6',
  'modal-w-s', 'modal-w-m', 'modal-w-l', 'modal-h-l', 'modal-margin', 'prompt-top',
  'menu-min-w', 'menu-max-w', 'toast-w',
  'm-fs-text', 'm-fs-ui', 'm-fs-title', 'm-pad-x', 'm-top-h', 'm-bottom-h', 'm-kb-bar-h',
  'm-drawer-w', 'm-drawer-max', 'm-row-h', 'm-icon',
  'dur-fast', 'dur-drawer', 'ease-out', 'dur-spin-sync', 'dur-spin-loader', 'dur-caret-blink',
  'dur-copied', 'dur-toast', 'dur-toast-action', 'dur-long-press',
  'z-status', 'z-sidebar-overlay', 'z-drawer', 'z-menu', 'z-modal', 'z-toast',
  'winctl-close-bg', 'winctl-close-text',
  'shadow-popover', 'shadow-modal', 'shadow-drawer', 'shadow-sheet', 'shadow-button', 'shadow-pressed',
]);

/** Error propio del filtrado: `fatal` lleva el mensaje §2.7 que se devuelve en ParsedTheme. */
class ThemeFatalError extends Error {
  readonly fatal: string;

  constructor(message: string) {
    super(message);
    this.name = 'ThemeFatalError';
    this.fatal = message;
  }
}

function fail(message: string): never {
  throw new ThemeFatalError(message);
}

function fatalOf(error: unknown): string | null {
  return error instanceof ThemeFatalError ? error.fatal : null;
}

/** Caracteres y secuencias que no pueden aparecer en un valor de color (§2.2). */
const FORBIDDEN_VALUE = /[\\'"\n\r;{}<]|\/\*/;

/** true si `value` es un color CSS válido de los formatos admitidos. */
export function isColorValue(value: string, supports?: (v: string) => boolean): boolean {
  const text = value.trim();
  if (text === '' || FORBIDDEN_VALUE.test(text)) return false;
  if (toRgba(text) === null) return false;
  if (supports !== undefined && !supports(text)) return false;
  return true;
}

/** Analiza el CSS de un tema y se queda solo con lo permitido. Nunca lanza. */
export function parseTheme(css: string, supports?: (v: string) => boolean): ParsedTheme {
  try {
    return doParseTheme(css, supports);
  } catch (error) {
    const fatal = fatalOf(error);
    if (fatal !== null) return { dark: {}, light: {}, issues: [], fatal };
    throw error;
  }
}

function doParseTheme(css: string, supports?: (v: string) => boolean): ParsedTheme {
  const bytes = new TextEncoder().encode(css).length;
  if (bytes > MAX_THEME_BYTES) fail(sizeMessage(bytes));

  const text = stripComments(css);
  const lineOf = buildLineIndex(text);
  const issues: ThemeIssue[] = [];
  const dark: Record<string, string> = {};
  const light: Record<string, string> = {};
  const len = text.length;
  let i = 0;

  while (i < len) {
    const ch = text.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === ';') {
      i++;
      continue;
    }
    const start = i;
    if (ch === '@') {
      let end = i + 1;
      while (end < len && text.charAt(end) !== ';' && text.charAt(end) !== '{' && text.charAt(end) !== '}') end++;
      const line = lineOf[start] ?? 1;
      const name = (text.slice(start, end).trim().split(/[\s(]/)[0] ?? '').trim();
      issues.push({
        line,
        message: t('Línea {line}: {name} no está permitido en un tema; el bloque se ignora.', { line, name }),
      });
      if (end < len && text.charAt(end) === '{') {
        let depth = 1;
        let k = end + 1;
        while (k < len && depth > 0) {
          if (text.charAt(k) === '{') depth++;
          else if (text.charAt(k) === '}') depth--;
          k++;
        }
        i = k;
      } else {
        i = end < len ? end + 1 : len;
      }
      continue;
    }

    let brace = i;
    while (brace < len && text.charAt(brace) !== '{' && text.charAt(brace) !== '}') brace++;
    if (brace >= len || text.charAt(brace) === '}') {
      const rest = text.slice(start).replace(/[\s;]+/g, '');
      if (rest !== '') {
        fail(
          t('No se ha podido analizar el tema cerca de la línea {line}. Se usan los colores de Codice.', {
            line: lineOf[start] ?? 1,
          }),
        );
      }
      i = brace >= len ? len : brace + 1;
      continue;
    }

    const selector = text.slice(start, brace).trim();
    const selectorLine = lineOf[start] ?? 1;
    let end = brace + 1;
    let depth = 1;
    while (end < len && depth > 0) {
      const c = text.charAt(end);
      if (c === '{') depth++;
      else if (c === '}') depth--;
      if (depth === 0) break;
      end++;
    }
    if (depth > 0) {
      fail(
        t('Hay una llave «{» sin cerrar que empieza en la línea {line}. Se usan los colores de Codice.', {
          line: selectorLine,
        }),
      );
    }
    applyRule({ selector, line: selectorLine, from: brace + 1, to: end, text, lineOf, issues, dark, light, supports });
    i = end + 1;
  }

  return { dark, light, issues, fatal: null };
}

interface ThemeContext {
  text: string;
  lineOf: readonly number[];
  issues: ThemeIssue[];
  dark: Record<string, string>;
  light: Record<string, string>;
  supports?: (v: string) => boolean;
}

interface RuleContext extends ThemeContext {
  selector: string;
  line: number;
  from: number;
  to: number;
}

function applyRule(context: RuleContext): void {
  const parts = context.selector.split(',').map((part) => part.trim());
  const invalid = parts.find((part) => !ALLOWED_SELECTORS.has(part));
  if (invalid !== undefined) {
    context.issues.push({
      line: context.line,
      message: t(
        'Línea {line}: el selector «{selector}» no está permitido. Solo valen .theme-dark y .theme-light; la regla se ignora.',
        { line: context.line, selector: invalid },
      ),
    });
    return;
  }
  const targets: Partial<Record<ThemeMode, Record<string, string>>> = {};
  for (const part of parts) {
    if (part === '.theme-dark') targets.dark = context.dark;
    else if (part === '.theme-light') targets.light = context.light;
  }
  parseDeclarations(context, context.from, context.to, targets);
}

function parseDeclarations(
  context: ThemeContext,
  from: number,
  to: number,
  targets: Partial<Record<ThemeMode, Record<string, string>>>,
): void {
  const { text } = context;
  let i = from;
  while (i < to) {
    while (i < to) {
      const c = text.charAt(i);
      if (c === ';' || c === ' ' || c === '\t' || c === '\r' || c === '\n') i++;
      else break;
    }
    if (i >= to) break;
    const declStart = i;
    let j = i;
    let depth = 0;
    while (j < to) {
      const c = text.charAt(j);
      if (c === '(') depth++;
      else if (c === ')') {
        if (depth > 0) depth--;
      } else if (c === ';' && depth === 0) break;
      j++;
    }
    const raw = text.slice(declStart, j);
    if (raw.trim() !== '') processDeclaration(context, raw, declStart, targets);
    i = j + 1;
  }
}

function processDeclaration(
  context: ThemeContext,
  raw: string,
  declStart: number,
  targets: Partial<Record<ThemeMode, Record<string, string>>>,
): void {
  const { lineOf, issues, supports } = context;
  const colon = raw.indexOf(':');
  const line = lineOf[declStart] ?? 1;
  if (colon === -1) {
    fail(
      t('No se ha podido analizar una declaración en la línea {line}. Se usan los colores de Codice.', {
        line,
      }),
    );
  }
  const prop = raw.slice(0, colon).trim();
  let value = raw.slice(colon + 1).trim();
  if (!prop.startsWith('--')) {
    issues.push({
      line,
      message: t(
        'Línea {line}: «{prop}» no se puede cambiar desde un tema. Usa una de las variables de la lista de Ajustes → Apariencia.',
        { line, prop },
      ),
    });
    return;
  }
  const token = prop.slice(2);
  if (!THEME_TOKEN_SET.has(token)) {
    issues.push({ line, message: unknownTokenMessage(token, line) });
    return;
  }
  const important = /!\s*important\s*$/i;
  if (important.test(value)) {
    value = value.replace(important, '').trim();
    issues.push({
      line,
      message: t('Línea {line}: !important no hace falta en un tema; se aplica sin él.', { line }),
    });
  }
  if (!isColorValue(value, supports)) {
    issues.push({
      line,
      message: t(
        'Línea {line}: «{value}» no es un color válido para {prop}. Usa #rrggbb, rgb(), hsl(), oklch() o un nombre de color.',
        { line, value: quoteValue(value), prop },
      ),
    });
    return;
  }
  // Nunca se guarda el texto del usuario: solo el hex canónico del color ya analizado.
  const color = toRgba(value);
  if (color === null) return;
  const canonical = rgbaToHex(color);
  for (const mode of Object.keys(targets) as ThemeMode[]) {
    targets[mode]![token] = canonical;
  }
}

/** Acorta el valor citado en un aviso para que no se haga interminable: 60 caracteres. */
function quoteValue(value: string): string {
  return value.length <= 60 ? value : `${value.slice(0, 60)}…`;
}

function unknownTokenMessage(token: string, line: number): string {
  if (NON_COLOR_TOKENS.has(token)) {
    return t('Línea {line}: --{token} no es un color de tema; se ignora. Un tema solo cambia colores.', {
      line,
      token,
    });
  }
  const suggestion = nearestToken(token);
  if (suggestion !== null) {
    return t('Línea {line}: --{token} no existe. ¿Querías decir --{suggestion}?', {
      line,
      token,
      suggestion,
    });
  }
  return t('Línea {line}: --{token} no existe; se ignora.', { line, token });
}

function nearestToken(token: string): string | null {
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of THEME_TOKENS) {
    const distance = editDistance(token, candidate);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return bestDistance <= 2 ? best : null;
}

function editDistance(a: string, b: string): number {
  const n = b.length;
  let previous: number[] = [];
  for (let j = 0; j <= n; j++) previous[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const current: number[] = new Array<number>(n + 1);
    current[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost);
    }
    previous = current;
  }
  return previous[n] ?? 0;
}

function stripComments(css: string): string {
  let out = '';
  let line = 1;
  let i = 0;
  const len = css.length;
  while (i < len) {
    const c = css.charAt(i);
    if (c === '/' && css.charAt(i + 1) === '*') {
      const startLine = line;
      i += 2;
      let closed = false;
      while (i < len) {
        if (css.charAt(i) === '*' && css.charAt(i + 1) === '/') {
          i += 2;
          closed = true;
          break;
        }
        if (css.charAt(i) === '\n') {
          out += '\n';
          line++;
        } else {
          out += ' ';
        }
        i++;
      }
      if (!closed) {
        fail(
          t('El comentario que empieza en la línea {line} no se cierra con «*/». Se usan los colores de Codice.', {
            line: startLine,
          }),
        );
      }
      continue;
    }
    if (c === '\n') line++;
    out += c;
    i++;
  }
  return out;
}

function buildLineIndex(text: string): number[] {
  const lines: number[] = new Array<number>(text.length + 1);
  let line = 1;
  for (let k = 0; k < text.length; k++) {
    lines[k] = line;
    if (text.charCodeAt(k) === 10) line++;
  }
  lines[text.length] = line;
  return lines;
}

function sizeMessage(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  const shown =
    mb >= 1
      ? `${mb.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
      : `${Math.round(bytes / 1024).toLocaleString(locale())} KB`;
  return t(
    'El fichero ocupa {size} y el máximo para un tema es 256 KB. Un tema solo lleva colores: comprueba que es el fichero correcto.',
    { size: shown },
  );
}
