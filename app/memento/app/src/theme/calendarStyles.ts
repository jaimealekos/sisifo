// Clases y hoja de estilos de color por calendario.

import { calendarPalette } from './calendarColor.ts';

const STYLE_ID = 'memento-calendars';

/**
 * Clase CSS estable de un calendario: `cal-` + 8 hex del hash FNV-1a de su id.
 * Es válida como clase y no cambia entre llamadas.
 */
export function calendarClass(calendarId: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < calendarId.length; i++) {
    hash ^= calendarId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `cal-${hash.toString(16).padStart(8, '0')}`;
}

/** Una regla por calendario con los hexadecimales resueltos de su paleta. */
export function calendarCss(
  calendars: Array<{ id: string; color: string }>,
  tokens: Record<string, string>,
  themeClass: string,
): string {
  return calendars
    .map((calendar) => {
      const palette = calendarPalette(calendar.color, tokens);
      const className = calendarClass(calendar.id);
      return [
        `body.${themeClass} .${className} {`,
        ` --cal: ${palette.cal};`,
        ` --ev-mark: ${palette.mark};`,
        ` --ev-bg: ${palette.bg};`,
        ` --ev-bg-hover: ${palette.bgHover};`,
        ` --ev-bg-past: ${palette.bgPast};`,
        ` --ev-ink: ${palette.ink};`,
        ` --ev-check: ${palette.check};`,
        ` }`,
      ].join('');
    })
    .join('\n');
}

/**
 * Escribe (o reemplaza) el `<style id="memento-calendars">` del documento.
 * Respeta el orden de §1.1: va justo antes del `<style id="codice-theme">` (la skin),
 * que siempre es el último.
 */
export function applyCalendarStyles(doc: Document, css: string): void {
  let style = doc.getElementById(STYLE_ID);
  if (style === null) {
    style = doc.createElement('style');
    style.id = STYLE_ID;
    const skin = doc.getElementById('codice-theme');
    const parent = doc.head ?? doc.documentElement;
    if (skin !== null && skin.parentNode === parent) parent.insertBefore(style, skin);
    else parent.appendChild(style);
  }
  style.textContent = css;
}
