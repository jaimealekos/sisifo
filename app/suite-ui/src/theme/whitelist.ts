// Lista blanca de tokens de color, sus valores de B y su resolución a colores
// concretos. y el diseño.

import { mixSrgb, rgbaToHex, toRgba, type Rgba } from './color.ts';

export type ThemeMode = 'dark' | 'light';

/** Tokens de color permitidos en un tema, sin `--`, en el orden del diseño. */
export const THEME_TOKENS: readonly string[] = [
  // Superficies
  'bg-primary',
  'bg-secondary',
  'bg-ribbon',
  'bg-elevated',
  'bg-hover',
  'bg-active',
  'bg-input',
  'control',
  'control-hover',
  'border',
  'border-strong',
  'overlay',
  'shadow-near',
  'shadow-far',
  'shadow-inset',
  // Texto
  'text-normal',
  'text-muted',
  'text-faint',
  'text-on-accent',
  // Acento
  'accent',
  'accent-hover',
  'accent-text',
  'focus',
  // Paleta
  'color-red',
  'color-orange',
  'color-yellow',
  'color-green',
  'color-cyan',
  'color-blue',
  'color-purple',
  'color-pink',
  'color-gray',
  // Resaltado
  'highlight-bg',
  // Código
  'code-bg',
  'code-text',
  'syn-comment',
  'syn-keyword',
  'syn-string',
  'syn-func',
  'syn-var',
  'syn-value',
  'syn-type',
  'syn-operator',
  'syn-punct',
  'syn-tag',
  'syn-attr',
  // Derivados del bloque de §1.3
  'accent-soft',
  'selection',
  'error-bg',
  'diff-add-bg',
  'diff-del-bg',
  'callout-note-bg',
  'callout-abstract-bg',
  'callout-info-bg',
  'callout-todo-bg',
  'callout-tip-bg',
  'callout-success-bg',
  'callout-question-bg',
  'callout-warning-bg',
  'callout-failure-bg',
  'callout-danger-bg',
  'callout-bug-bg',
  'callout-example-bg',
  'callout-quote-bg',
  // Alias comunes a los dos modos
  'info',
  'success',
  'warning',
  'error',
  'caret-color',
  'scrollbar-thumb',
  'scrollbar-thumb-hover',
  'inline-title-color',
  'h1-color',
  'h2-color',
  'h3-color',
  'h4-color',
  'h5-color',
  'h6-color',
  'bold-color',
  'italic-color',
  'link-color',
  'link-external-color',
  'link-unresolved-color',
  'tag-color',
  'tag-bg',
  'blockquote-border',
  'blockquote-color',
  'list-marker-color',
  'checkbox-border',
  'checkbox-checked',
  'checkbox-mark',
  'hr-color',
  'table-border',
  'table-header-color',
  'table-header-border',
  'md-token-color',
  'comment-color',
  'props-bg',
  'embed-border',
  'code-border',
  'callout-note',
  'callout-abstract',
  'callout-info',
  'callout-todo',
  'callout-tip',
  'callout-success',
  'callout-question',
  'callout-warning',
  'callout-failure',
  'callout-danger',
  'callout-bug',
  'callout-example',
  'callout-quote',
];

/** Primitivos por grupos, en el orden del diseño (para la plantilla de §2.5). */
export const PRIMITIVE_GROUPS: readonly { title: string; tokens: readonly string[] }[] = [
  { title: 'Superficies', tokens: THEME_TOKENS.slice(0, 15) },
  { title: 'Texto', tokens: THEME_TOKENS.slice(15, 19) },
  { title: 'Acento', tokens: THEME_TOKENS.slice(19, 23) },
  { title: 'Paleta', tokens: THEME_TOKENS.slice(23, 32) },
  { title: 'Resaltado', tokens: THEME_TOKENS.slice(32, 33) },
  { title: 'Código', tokens: THEME_TOKENS.slice(33, 46) }, // sin traducir
];

const MARKDOWN_TOKENS: readonly string[] = [
  'inline-title-color',
  'h1-color',
  'h2-color',
  'h3-color',
  'h4-color',
  'h5-color',
  'h6-color',
  'bold-color',
  'italic-color',
  'link-color',
  'link-external-color',
  'link-unresolved-color',
  'tag-color',
  'tag-bg',
  'blockquote-border',
  'blockquote-color',
  'list-marker-color',
  'checkbox-border',
  'checkbox-checked',
  'checkbox-mark',
  'hr-color',
  'table-border',
  'table-header-color',
  'table-header-border',
  'md-token-color',
  'comment-color',
  'props-bg',
  'embed-border',
  'code-border',
];

const CALLOUT_NAMES: readonly string[] = [
  'note',
  'abstract',
  'info',
  'todo',
  'tip',
  'success',
  'question',
  'warning',
  'failure',
  'danger',
  'bug',
  'example',
  'quote',
];

const CALLOUT_BG_TOKENS: readonly string[] = CALLOUT_NAMES.map((name) => `callout-${name}-bg`);

/** Tokens derivados (§2.3), en el orden de §2.3. */
export const DERIVED_TOKENS: readonly string[] = [
  'accent-soft',
  'selection',
  'caret-color',
  'scrollbar-thumb',
  'scrollbar-thumb-hover',
  'info',
  'success',
  'warning',
  'error',
  'error-bg',
  'diff-add-bg',
  'diff-del-bg',
  ...MARKDOWN_TOKENS,
  ...CALLOUT_NAMES.map((name) => `callout-${name}`),
  ...CALLOUT_BG_TOKENS,
];

const DARK_PRIMITIVES: Readonly<Record<string, string>> = {
  'bg-primary': '#202020',
  'bg-secondary': '#1a1a1a',
  'bg-ribbon': '#1a1a1a',
  'bg-elevated': '#262626',
  'bg-hover': '#262626',
  'bg-active': '#2e2e2e',
  'bg-input': '#1a1a1a',
  control: '#2c2c2c',
  'control-hover': '#353535',
  border: '#2c2c2c',
  'border-strong': '#6a6a6a',
  overlay: 'rgba(0, 0, 0, 0.55)',
  'shadow-near': 'rgba(0, 0, 0, 0.30)',
  'shadow-far': 'rgba(0, 0, 0, 0.40)',
  'shadow-inset': 'rgba(0, 0, 0, 0.25)',
  'text-normal': '#e2e2e2',
  'text-muted': '#a8a8a8',
  'text-faint': '#8a8a8a',
  'text-on-accent': '#ffffff',
  accent: '#6e5ee3',
  'accent-hover': '#6253d6',
  'accent-text': '#b0a4fa',
  focus: '#b0a4fa',
  'color-red': '#f47a7d',
  'color-orange': '#e8a65a',
  'color-yellow': '#e0c55c',
  'color-green': '#5fcf88',
  'color-cyan': '#4fc5d3',
  'color-blue': '#6aa8ff',
  'color-purple': '#c49af5',
  'color-pink': '#f28fc0',
  'color-gray': 'var(--text-muted)',
  'highlight-bg': '#5c4f17',
  'code-bg': '#262626',
  'code-text': '#e2e2e2',
  'syn-comment': '#929292',
  'syn-keyword': '#e8a0d8',
  'syn-string': '#8fd19e',
  'syn-func': '#e6d78a',
  'syn-var': '#87d3e0',
  'syn-value': '#b0a4fa',
  'syn-type': '#f2b880',
  'syn-operator': '#c4c4c4',
  'syn-punct': '#a8a8a8',
  'syn-tag': '#f28b8b',
  'syn-attr': '#e6d78a',
};

/** Claro «Papel» con acento «Tinta», igual que tokens.css. */
const LIGHT_PRIMITIVES: Readonly<Record<string, string>> = {
  'bg-primary': '#f2eee5',
  'bg-secondary': '#e9e4d8',
  'bg-ribbon': '#e9e4d8',
  'bg-elevated': '#f8f5ef',
  'bg-hover': '#e5dfd1',
  'bg-active': '#dcd5c4',
  'bg-input': '#f8f5ef',
  control: '#f8f5ef',
  'control-hover': '#efeae0',
  border: '#dbd3c2',
  'border-strong': '#857c6b',
  overlay: 'rgba(0, 0, 0, 0.30)',
  'shadow-near': 'rgba(32, 26, 18, 0.08)',
  'shadow-far': 'rgba(32, 26, 18, 0.14)',
  'shadow-inset': 'rgba(0, 0, 0, 0.25)',
  'text-normal': '#27231d',
  'text-muted': '#574f43',
  'text-faint': '#645c4f',
  'text-on-accent': '#ffffff',
  accent: '#1f4f73',
  'accent-hover': '#183f5d',
  'accent-text': '#1f4f73',
  focus: '#1f4f73',
  'color-red': '#ae2a36',
  'color-orange': '#975100',
  'color-yellow': '#7a6000',
  'color-green': '#186b31',
  'color-cyan': '#0a6b78',
  'color-blue': '#1961bc',
  'color-purple': '#6b5636',
  'color-pink': '#b8327a',
  'color-gray': 'var(--text-muted)',
  'highlight-bg': '#f3e28a',
  'code-bg': '#f8f5ef',
  'code-text': '#27231d',
  'syn-comment': '#6b6b66',
  'syn-keyword': '#a3277a',
  'syn-string': '#2a7a3e',
  'syn-func': '#865c00',
  'syn-var': '#0b6f80',
  'syn-value': '#1f4f73',
  'syn-type': '#9e4500',
  'syn-operator': '#4a4a46',
  'syn-punct': '#5e5e5a',
  'syn-tag': '#b52a35',
  'syn-attr': '#865c00',
};

function derivedFormulas(mode: ThemeMode): Record<string, string> {
  const accentPercent = mode === 'dark' ? 14 : 10;
  const selectionPercent = mode === 'dark' ? 30 : 20;
  const errorPercent = mode === 'dark' ? 12 : 8;
  const addPercent = mode === 'dark' ? 18 : 14;
  const delPercent = mode === 'dark' ? 18 : 12;
  const calloutPercent = mode === 'dark' ? 12 : 8;
  const result: Record<string, string> = {
    'accent-soft': `color-mix(in srgb, var(--accent) ${accentPercent}%, var(--bg-primary))`,
    selection: `color-mix(in srgb, var(--accent) ${selectionPercent}%, var(--bg-primary))`,
    'error-bg': `color-mix(in srgb, var(--color-red) ${errorPercent}%, var(--bg-primary))`,
    'diff-add-bg': `color-mix(in srgb, var(--color-green) ${addPercent}%, var(--bg-primary))`,
    'diff-del-bg': `color-mix(in srgb, var(--color-red) ${delPercent}%, var(--bg-primary))`,
  };
  for (const name of CALLOUT_NAMES) {
    result[`callout-${name}-bg`] = `color-mix(in srgb, var(--callout-${name}) ${calloutPercent}%, var(--bg-primary))`;
  }
  return result;
}

const ALIAS_VALUES: Readonly<Record<string, string>> = {
  info: 'var(--color-blue)',
  success: 'var(--color-green)',
  warning: 'var(--color-orange)',
  error: 'var(--color-red)',
  'caret-color': 'var(--accent-text)',
  'scrollbar-thumb': 'color-mix(in srgb, var(--text-normal) 16%, transparent)',
  'scrollbar-thumb-hover': 'color-mix(in srgb, var(--text-normal) 28%, transparent)',
  'inline-title-color': 'var(--text-normal)',
  'h1-color': 'var(--text-normal)',
  'h2-color': 'var(--text-normal)',
  'h3-color': 'var(--text-normal)',
  'h4-color': 'var(--text-normal)',
  'h5-color': 'var(--text-normal)',
  'h6-color': 'var(--text-muted)',
  'bold-color': 'var(--text-normal)',
  'italic-color': 'var(--text-normal)',
  'link-color': 'var(--accent-text)',
  'link-external-color': 'var(--accent-text)',
  'link-unresolved-color': 'var(--accent-text)',
  'tag-color': 'var(--accent-text)',
  'tag-bg': 'var(--accent-soft)',
  'blockquote-border': 'var(--border-strong)',
  'blockquote-color': 'var(--text-muted)',
  'list-marker-color': 'var(--text-faint)',
  'checkbox-border': 'var(--text-faint)',
  'checkbox-checked': 'var(--accent)',
  'checkbox-mark': 'var(--text-on-accent)',
  'hr-color': 'var(--border)',
  'table-border': 'var(--border)',
  'table-header-color': 'var(--text-muted)',
  'table-header-border': 'var(--border-strong)',
  'md-token-color': 'var(--text-faint)',
  'comment-color': 'var(--text-faint)',
  'props-bg': 'var(--bg-secondary)',
  'embed-border': 'var(--accent-soft)',
  'code-border': 'var(--border)',
  'callout-note': 'var(--color-blue)',
  'callout-abstract': 'var(--color-cyan)',
  'callout-info': 'var(--color-blue)',
  'callout-todo': 'var(--color-blue)',
  'callout-tip': 'var(--color-cyan)',
  'callout-success': 'var(--color-green)',
  'callout-question': 'var(--color-yellow)',
  'callout-warning': 'var(--color-orange)',
  'callout-failure': 'var(--color-red)',
  'callout-danger': 'var(--color-red)',
  'callout-bug': 'var(--color-red)',
  'callout-example': 'var(--color-purple)',
  'callout-quote': 'var(--color-gray)',
};

function buildDefaults(mode: ThemeMode): Record<string, string> {
  const primitives = mode === 'dark' ? DARK_PRIMITIVES : LIGHT_PRIMITIVES;
  const derived = derivedFormulas(mode);
  const result: Record<string, string> = {};
  for (const token of THEME_TOKENS) {
    const value = primitives[token] ?? derived[token] ?? ALIAS_VALUES[token];
    if (value === undefined) throw new Error(`token sin valor de B: --${token}`);
    result[token] = value;
  }
  return result;
}

/** Valores de B para cada token de THEME_TOKENS, tal como están en tokens.css. */
export const DEFAULT_TOKENS: Record<ThemeMode, Record<string, string>> = {
  dark: buildDefaults('dark'),
  light: buildDefaults('light'),
};

/** Parejas de contraste del diseño. */
export const CONTRAST_PAIRS: readonly { foreground: string; background: string; minimum: number }[] = [
  { foreground: 'text-normal', background: 'bg-primary', minimum: 4.5 },
  { foreground: 'text-normal', background: 'bg-secondary', minimum: 4.5 },
  { foreground: 'text-normal', background: 'bg-elevated', minimum: 4.5 },
  { foreground: 'text-normal', background: 'bg-hover', minimum: 4.5 },
  { foreground: 'text-normal', background: 'bg-active', minimum: 4.5 },
  { foreground: 'text-normal', background: 'bg-input', minimum: 4.5 },
  { foreground: 'text-muted', background: 'bg-primary', minimum: 4.5 },
  { foreground: 'text-muted', background: 'bg-secondary', minimum: 4.5 },
  { foreground: 'text-muted', background: 'bg-elevated', minimum: 4.5 },
  { foreground: 'text-muted', background: 'bg-hover', minimum: 4.5 },
  { foreground: 'text-muted', background: 'bg-active', minimum: 4.5 },
  { foreground: 'text-muted', background: 'code-bg', minimum: 4.5 },
  { foreground: 'text-faint', background: 'bg-primary', minimum: 4.5 },
  { foreground: 'text-faint', background: 'bg-secondary', minimum: 4.5 },
  { foreground: 'accent-text', background: 'bg-primary', minimum: 4.5 },
  { foreground: 'accent-text', background: 'bg-secondary', minimum: 4.5 },
  { foreground: 'accent-text', background: 'bg-elevated', minimum: 4.5 },
  { foreground: 'accent-text', background: 'accent-soft', minimum: 4.5 },
  { foreground: 'text-on-accent', background: 'accent', minimum: 4.5 },
  { foreground: 'text-on-accent', background: 'accent-hover', minimum: 4.5 },
  { foreground: 'text-normal', background: 'control', minimum: 4.5 },
  { foreground: 'text-normal', background: 'control-hover', minimum: 4.5 },
  { foreground: 'error', background: 'control', minimum: 4.5 },
  { foreground: 'error', background: 'control-hover', minimum: 4.5 },
  { foreground: 'code-text', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-comment', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-keyword', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-string', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-func', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-var', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-value', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-type', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-operator', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-punct', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-tag', background: 'code-bg', minimum: 4.5 },
  { foreground: 'syn-attr', background: 'code-bg', minimum: 4.5 },
  { foreground: 'callout-note', background: 'callout-note-bg', minimum: 4.5 },
  { foreground: 'callout-abstract', background: 'callout-abstract-bg', minimum: 4.5 },
  { foreground: 'callout-info', background: 'callout-info-bg', minimum: 4.5 },
  { foreground: 'callout-todo', background: 'callout-todo-bg', minimum: 4.5 },
  { foreground: 'callout-tip', background: 'callout-tip-bg', minimum: 4.5 },
  { foreground: 'callout-success', background: 'callout-success-bg', minimum: 4.5 },
  { foreground: 'callout-question', background: 'callout-question-bg', minimum: 4.5 },
  { foreground: 'callout-warning', background: 'callout-warning-bg', minimum: 4.5 },
  { foreground: 'callout-failure', background: 'callout-failure-bg', minimum: 4.5 },
  { foreground: 'callout-danger', background: 'callout-danger-bg', minimum: 4.5 },
  { foreground: 'callout-bug', background: 'callout-bug-bg', minimum: 4.5 },
  { foreground: 'callout-example', background: 'callout-example-bg', minimum: 4.5 },
  { foreground: 'callout-quote', background: 'callout-quote-bg', minimum: 4.5 },
  { foreground: 'text-normal', background: 'callout-warning-bg', minimum: 4.5 },
  { foreground: 'text-normal', background: 'highlight-bg', minimum: 4.5 },
  { foreground: 'text-normal', background: 'selection', minimum: 4.5 },
  { foreground: 'error', background: 'bg-primary', minimum: 4.5 },
  { foreground: 'error', background: 'error-bg', minimum: 4.5 },
  { foreground: 'text-normal', background: 'error-bg', minimum: 4.5 },
  { foreground: 'text-normal', background: 'diff-add-bg', minimum: 4.5 },
  { foreground: 'text-normal', background: 'diff-del-bg', minimum: 4.5 },
  { foreground: 'success', background: 'bg-primary', minimum: 4.5 },
  { foreground: 'error', background: 'bg-secondary', minimum: 4.5 },
  { foreground: 'success', background: 'bg-active', minimum: 4.5 },
  { foreground: 'focus', background: 'bg-primary', minimum: 3 },
  { foreground: 'focus', background: 'bg-secondary', minimum: 3 },
  { foreground: 'focus', background: 'bg-elevated', minimum: 3 },
  { foreground: 'border-strong', background: 'bg-input', minimum: 3 },
  { foreground: 'text-faint', background: 'bg-primary', minimum: 3 },
  { foreground: 'text-on-accent', background: 'accent', minimum: 3 },
  { foreground: 'success', background: 'bg-secondary', minimum: 3 },
  { foreground: 'accent-text', background: 'bg-secondary', minimum: 3 },
  { foreground: 'warning', background: 'bg-secondary', minimum: 3 },
  { foreground: 'text-muted', background: 'bg-secondary', minimum: 3 },
];

function mixSide(text: string, resolve: (token: string) => string): { color: Rgba; percent: number } | null {
  const match = /^(.*?)\s+([\d.]+)%$/.exec(text.trim());
  if (match === null) return null;
  const percent = Number(match[2]);
  if (!Number.isFinite(percent)) return null;
  return { color: resolveColorText(match[1] ?? '', resolve), percent };
}

function resolveColorText(text: string, resolve: (token: string) => string): Rgba {
  const match = /^var\(\s*--([a-z0-9-]+)\s*\)$/i.exec(text.trim());
  if (match !== null) return toRgba(resolve(match[1] ?? '')) ?? { r: 0, g: 0, b: 0, a: 1 };
  return toRgba(text) ?? { r: 0, g: 0, b: 0, a: 1 };
}

function resolveValue(value: string, resolve: (token: string) => string): Rgba {
  const text = value.trim();
  const variable = /^var\(\s*--([a-z0-9-]+)\s*\)$/i.exec(text);
  if (variable !== null) return toRgba(resolve(variable[1] ?? '')) ?? { r: 0, g: 0, b: 0, a: 1 };
  if (/^color-mix\(/i.test(text)) {
    const body = text.slice('color-mix('.length, text.lastIndexOf(')'));
    const parts = body.split(',');
    if (parts.length === 3 && (parts[0] ?? '').trim().toLowerCase() === 'in srgb') {
      const first = mixSide(parts[1] ?? '', resolve);
      const second = (parts[2] ?? '').trim();
      if (first !== null) {
        const colorB = resolveColorText(second, resolve);
        return mixSrgb(first.color, colorB, first.percent / 100);
      }
    }
  }
  return toRgba(text) ?? { r: 0, g: 0, b: 0, a: 1 };
}

/**
 * Tokens efectivos de un modo: los de B con `overrides` encima y cada derivado que el
 * tema no fija recalculado con su fórmula. Devuelve todos como `#rrggbb`/`#rrggbbaa`.
 */
export function resolveTokens(mode: ThemeMode, overrides: Record<string, string>): Record<string, string> {
  const defaults = DEFAULT_TOKENS[mode];
  const raw: Record<string, string> = {};
  for (const token of THEME_TOKENS) {
    const override = overrides[token];
    raw[token] = override === undefined || override === '' ? (defaults[token] ?? '#000000') : override;
  }
  const cache = new Map<string, string>();
  const resolve = (token: string): string => {
    const cached = cache.get(token);
    if (cached !== undefined) return cached;
    const value = raw[token];
    const color = value === undefined ? { r: 0, g: 0, b: 0, a: 1 } : resolveValue(value, resolve);
    const hex = rgbaToHex(color);
    cache.set(token, hex);
    return hex;
  };
  const result: Record<string, string> = {};
  for (const token of THEME_TOKENS) result[token] = resolve(token);
  return result;
}
