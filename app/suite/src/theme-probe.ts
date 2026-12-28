// Lectura del tema de la app activa sin tocar su código: `executeJavaScript` en su
// vista lee los tokens de la lista blanca del diseño §6.1 y el modo, y un
// MutationObserver avisa cuando cambian clases, estilos o las hojas del <head>.

import type { WebContents } from 'electron';
import type { SuiteTheme } from './settings.ts';

/** Tokens que la suite necesita del cuerpo de la app activa (diseño §6.1). */
export const THEME_TOKENS: readonly string[] = [
  '--bg-primary',
  '--bg-secondary',
  '--bg-elevated',
  '--bg-hover',
  '--border',
  '--border-strong',
  '--overlay',
  '--shadow-near',
  '--shadow-far',
  '--shadow-inset',
  '--text-normal',
  '--text-muted',
  '--text-on-accent',
  '--accent',
  '--accent-hover',
  '--accent-text',
  '--focus',
  '--color-red',
  '--color-orange',
];

/** Convierte lo devuelto por la vista en un tema válido, o null si no lo es. */
export function parseThemeResult(value: unknown): SuiteTheme | null {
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

/** Script que lee el tema actual del cuerpo de la app. */
export function buildReadScript(): string {
  return `(() => new Promise((resolve) => {
    const tokens = ${JSON.stringify(THEME_TOKENS)};
    const read = (body) => {
      const style = getComputedStyle(body);
      const vars = {};
      for (const token of tokens) vars[token] = style.getPropertyValue(token).trim();
      const light = body.classList.contains('theme-light') || document.documentElement.classList.contains('theme-light');
      return { mode: light ? 'light' : 'dark', vars };
    };
    if (document.body !== null) { resolve(read(document.body)); return; }
    if (document.readyState !== 'loading') { resolve(null); return; }
    document.addEventListener('DOMContentLoaded', () => resolve(read(document.body)), { once: true });
  }))()`;
}

/**
 * Script que instala un MutationObserver y resuelve cuando el tema pueda haber
 * cambiado (clase/estilo de <html>/<body> o cambios en <head>). El proceso principal
 * vuelve a llamarlo mientras la vista viva. Si aún no hay body, espera al DOMContentLoaded.
 */
export function buildObserveScript(): string {
  return `(() => new Promise((resolve) => {
    const install = () => {
      const root = document.documentElement;
      const body = document.body;
      if (root === null || body === null) { resolve(false); return; }
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve(true);
      });
      observer.observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
      observer.observe(body, { attributes: true, attributeFilter: ['class', 'style'] });
      const head = document.head;
      if (head !== null) {
        observer.observe(head, { childList: true, subtree: true });
      }
    };
    if (document.body !== null) { install(); return; }
    if (document.readyState !== 'loading') { resolve(false); return; }
    document.addEventListener('DOMContentLoaded', install, { once: true });
  }))()`;
}

/**
 * Tema de reserva de una app: el guardado solo vale si su modo coincide con el de Sísifo;
 * si no, se usa el modo actual sin variables (las apps ya traen las suyas).
 */
export function fallbackTheme(stored: SuiteTheme | null | undefined, colorScheme: 'dark' | 'light'): SuiteTheme {
  return stored !== null && stored !== undefined && stored.mode === colorScheme
    ? stored
    : { mode: colorScheme, vars: {} };
}

/** true si dos temas (o ausencias) son equivalentes: mismo modo y mismas variables. */
export function sameTheme(a: SuiteTheme | null | undefined, b: SuiteTheme | null | undefined): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return a === b;
  if (a.mode !== b.mode) return false;
  const aKeys = Object.keys(a.vars);
  const bKeys = Object.keys(b.vars);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a.vars[key] === b.vars[key]);
}

/** Decisión de `pushTheme` para la app `id` tras leer su vista. */
export type ThemeUpdate =
  | { action: 'discard' } // el resultado llegó cuando ya no era la app activa
  | { action: 'skip' } // el tema no cambió y no hay que forzar el envío
  | { action: 'send'; persist: SuiteTheme | null; message: SuiteTheme };

/**
 * Decide qué hacer con el tema leído. `persist` es null cuando no hay nada que guardar
 * (el tema no cambió o solo hay fallback: el fallback no se persiste, diseño §6.4).
 * `force` reenvía aunque no haya cambiado (al activar la app o al terminar de cargar).
 */
export function resolveThemeUpdate(
  id: string,
  activeApp: string | null,
  theme: SuiteTheme | null,
  fallback: SuiteTheme,
  previous: SuiteTheme | undefined,
  force: boolean,
): ThemeUpdate {
  if (activeApp !== id) return { action: 'discard' };
  const message = theme ?? fallback;
  if (theme !== null && !sameTheme(previous, theme)) {
    return { action: 'send', persist: theme, message };
  }
  return force ? { action: 'send', persist: null, message } : { action: 'skip' };
}

/** Lee el tema actual de la vista; null si la vista no responde o el valor no es válido. */
export async function readTheme(webContents: WebContents): Promise<SuiteTheme | null> {
  try {
    const value: unknown = await webContents.executeJavaScript(buildReadScript());
    return parseThemeResult(value);
  } catch {
    return null;
  }
}

/** Espera al siguiente cambio de tema de la vista. */
export async function waitForThemeChange(webContents: WebContents): Promise<void> {
  await webContents.executeJavaScript(buildObserveScript());
}
