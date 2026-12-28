// Aplica el modo y el tema al documento.

import { rgbaToHex, toRgba } from './color.ts';
import type { ParsedTheme } from './sanitize.ts';
import { THEME_TOKENS, type ThemeMode } from './whitelist.ts';

const THEME_TOKEN_SET = new Set(THEME_TOKENS);

/** Resuelve 'system' con matchMedia('(prefers-color-scheme: dark)'). */
export function resolveMode(mode: 'dark' | 'light' | 'system', prefersDark: boolean): ThemeMode {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

/** Pone la clase de modo en <body> y el <style id="codice-theme"> con los tokens del tema. */
export function applyTheme(doc: Document, mode: ThemeMode, theme: ParsedTheme | null): void {
  const body = doc.body;
  body.classList.toggle('theme-dark', mode === 'dark');
  body.classList.toggle('theme-light', mode === 'light');

  const style = ensureStyle(doc);
  if (theme === null || theme.fatal !== null) {
    style.textContent = '';
    return;
  }
  const blocks: string[] = [];
  if (Object.keys(theme.dark).length > 0) blocks.push(block('body.theme-dark', theme.dark));
  if (Object.keys(theme.light).length > 0) blocks.push(block('body.theme-light', theme.light));
  style.textContent = blocks.join('');
}

function block(selector: string, tokens: Record<string, string>): string {
  let declarations = '';
  for (const [token, value] of Object.entries(tokens)) {
    // Solo se escribe un token de la lista blanca y su hex canónico; nada del texto original.
    if (!THEME_TOKEN_SET.has(token)) continue;
    const color = toRgba(value);
    if (color === null) continue;
    declarations += `--${token}:${rgbaToHex(color)};`;
  }
  return `${selector}{${declarations}}`;
}

function ensureStyle(doc: Document): HTMLStyleElement {
  const existing = doc.getElementById('codice-theme');
  if (existing !== null && existing.tagName.toLowerCase() === 'style') return existing as HTMLStyleElement;
  const style = doc.createElement('style');
  style.id = 'codice-theme';
  doc.head.appendChild(style);
  return style;
}
