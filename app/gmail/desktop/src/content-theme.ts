// Tema «Sísifo» para el contenido de Gmail: paleta, hoja CSS y
// guiones que se ejecutan en la invitada. Sin Electron: se prueba con Node a secas.

import type { ContentTheme } from '@gmail/app/platform';

export type { ContentTheme };

export const DEFAULT_CONTENT_THEME: ContentTheme = 'sisifo';

/** Valor de --gm3-sys-color-surface que identifica una regla de esquema oscuro de Google. */
export const GOOGLE_DARK_SURFACE = '#131314';

/** Superficie de Sísifo, usada también por la sonda para reconocer el tema ya aplicado. */
const SISIFO_SURFACE = '#202020';

/** Variables Material 3 (sin el prefijo --gm3-sys-color-) → color de Sísifo. */
export const SYS_COLORS: Readonly<Record<string, string>> = {
  background: '#202020',
  surface: SISIFO_SURFACE,
  'surface-dim': '#202020',
  'surface-container-lowest': '#1c1c1c',
  'surface-container-low': '#262626',
  'surface-container': '#2b2b2b',
  'surface-container-high': '#313131',
  'surface-container-highest': '#383838',
  'surface-bright': '#3c3c3c',
  'surface-variant': '#3c3c3c',
  'on-surface': '#e2e2e2',
  'on-background': '#e2e2e2',
  'on-surface-variant': '#a8a8a8',
  outline: '#6a6a6a',
  'outline-variant': '#3a3a3a',
  primary: '#b0a4fa',
  'on-primary': '#1d1640',
  'primary-container': '#4a3fa8',
  'on-primary-container': '#e8e4ff',
  secondary: '#b0a4fa',
  'secondary-container': '#3b3561',
  'on-secondary-container': '#e8e4ff',
};

/** Fondos del tema negro clásico de Google (valor de getPropertyValue) → Sísifo. */
export const CLASSIC_BACKGROUNDS: Readonly<Record<string, string>> = {
  'rgb(17, 17, 17)': '#202020',
  'rgba(51, 51, 51, 0.8)': '#2b2b2b',
  'rgba(0, 0, 0, 0.5)': 'rgba(0, 0, 0, 0.08)',
  'rgba(255, 255, 255, 0.16)': 'rgba(255, 255, 255, 0.04)',
  'rgba(241, 243, 244, 0.24)': '#333333',
};

/**
 * Panel del correo abierto: Google lo deja en esquema claro (blanco) dentro de sus temas oscuros.
 * Es el único ancla por clase del tema; si Google la cambia, el panel vuelve a verse blanco.
 */
export const PANE_SELECTOR = '.nH.iY';

/** Cuerpo de cada correo dentro del panel: se queda en blanco, como lo diseñó su remitente. */
export const MESSAGE_BODY_SELECTOR = '.a3s';

/** Fondo del panel: el gris de las tarjetas de Sísifo (lista de correos). */
const PANE_SURFACE = '#2b2b2b';

/** Variables Material 3 del panel (sin el prefijo --gm3-sys-color-) → Sísifo. */
export const PANE_SYS_COLORS: Readonly<Record<string, string>> = {
  background: PANE_SURFACE,
  surface: PANE_SURFACE,
  'surface-container-lowest': '#262626',
  'surface-container-low': '#2e2e2e',
  'surface-container': '#313131',
  'surface-container-high': '#383838',
  'surface-container-highest': '#3c3c3c',
  'surface-variant': '#3c3c3c',
  'on-surface': '#e2e2e2',
  'on-background': '#e2e2e2',
  'on-surface-variant': '#a8a8a8',
  outline: '#6a6a6a',
  'outline-variant': '#3a3a3a',
  primary: '#b0a4fa',
  'secondary-container': '#3b3561',
  'on-secondary-container': '#e8e4ff',
};

/**
 * Colores fijos de esquema claro (valor de getPropertyValue) → Sísifo. El guion los reescribe
 * solo dentro del panel y fuera del cuerpo del correo, en la hoja PANE_STYLE_ID.
 */
export const PANE_REMAP: Readonly<Record<'color' | 'background-color', Readonly<Record<string, string>>>> = {
  color: {
    'rgb(0, 0, 0)': '#e2e2e2',
    'rgb(31, 31, 31)': '#e2e2e2',
    'rgb(32, 33, 36)': '#e2e2e2',
    'rgb(34, 34, 34)': '#e2e2e2',
    'rgb(60, 64, 67)': '#a8a8a8',
    'rgb(68, 71, 70)': '#a8a8a8',
    'rgb(94, 94, 94)': '#a8a8a8',
    'rgb(95, 99, 104)': '#a8a8a8',
  },
  'background-color': {
    'rgb(255, 255, 255)': PANE_SURFACE,
    'rgb(225, 227, 225)': '#3c3c3c',
    'rgb(242, 246, 252)': '#313131',
  },
};

/** id del <style> que genera el guion con las reglas del panel. */
export const PANE_STYLE_ID = 'sisifo-gmail-pane';

const toRgbTriplet = (hex: string): string =>
  [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)).join(',');

const paneVariables = Object.entries(PANE_SYS_COLORS)
  .map(
    ([key, value]) =>
      `--gm3-sys-color-${key}: ${value} !important; --gm3-sys-color-${key}-rgb: ${toRgbTriplet(value)} !important;`,
  )
  .join(' ');

/**
 * Hoja que se inserta desde Electron: lo que vive en hojas de otro dominio (buscador, no
 * modificable por guion), el panel del correo abierto y el botón Redactar.
 */
export const THEME_CSS = [
  'header[role=banner] form[role=search]:not(:focus-within) { background-color: #333333 !important; }',
  `${PANE_SELECTOR} { background-color: ${PANE_SURFACE} !important; color-scheme: dark; ` +
    `--cv-colored-label-bg-color: #3c3c3c; --cv-colored-label-text-color: #c8c8c8; ${paneVariables} }`,
  `${PANE_SELECTOR} ${MESSAGE_BODY_SELECTOR} { background-color: #ffffff; color: #222222; color-scheme: light; }`,
  '.z0 > .L3 { background-color: #3c3c3c !important; color: #e2e2e2 !important; }',
  '.z0 > .L3::before { filter: invert(1) brightness(1.6); }',
].join('\n');

/**
 * Guion autoejecutable que aplica el tema en la página; devuelve el número de cambios.
 * Recorre las hojas por valor, salta las ilegibles y se reengancha a las hojas nuevas.
 */
export const THEME_SCRIPT = `(() => {
  const DARK = ${JSON.stringify(GOOGLE_DARK_SURFACE)};
  const SYS = ${JSON.stringify(SYS_COLORS)};
  const CLASSIC = ${JSON.stringify(CLASSIC_BACKGROUNDS)};
  const PANE_REMAP = ${JSON.stringify(PANE_REMAP)};
  const PANE_ID = ${JSON.stringify(PANE_STYLE_ID)};
  const PANE_SCOPE = ${JSON.stringify(PANE_SELECTOR)};
  const BODY = ${JSON.stringify(MESSAGE_BODY_SELECTOR)};
  const toRgb = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)).join(',');

  const writePane = (groups) => {
    const css = Object.keys(groups).map((key) => {
      const [property, value] = key.split('|');
      return PANE_SCOPE + ' :is(' + groups[key].join(', ') + '):not(' + BODY + ', ' + BODY + ' *) { ' +
        property + ': ' + value + ' !important; }';
    }).join('\\n');
    let style = document.getElementById(PANE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = PANE_ID;
      document.head.append(style);
    }
    if (style.textContent !== css) style.textContent = css;
  };

  const apply = () => {
    let changes = 0;
    const groups = {};
    const collect = (rule) => {
      const selector = rule.selectorText;
      if (!selector || selector.includes('::')) return;
      for (const property of Object.keys(PANE_REMAP)) {
        const target = PANE_REMAP[property][rule.style.getPropertyValue(property)];
        if (target === undefined) continue;
        const key = property + '|' + target;
        (groups[key] = groups[key] || []).push(selector);
      }
    };
    const visit = (rules) => {
      for (const rule of Array.from(rules)) {
        if (rule.cssRules) visit(rule.cssRules);
        const style = rule.style;
        if (!style) continue;
        if (style.getPropertyValue('--gm3-sys-color-surface').trim() === DARK) {
          for (const key of Object.keys(SYS)) {
            const name = '--gm3-sys-color-' + key;
            if (style.getPropertyValue(name).trim() !== '') {
              style.setProperty(name, SYS[key]);
              changes += 1;
              const rgbName = name + '-rgb';
              if (style.getPropertyValue(rgbName).trim() !== '') {
                style.setProperty(rgbName, toRgb(SYS[key]));
              }
            }
          }
        }
        const background = style.getPropertyValue('background-color');
        if (Object.prototype.hasOwnProperty.call(CLASSIC, background)) {
          style.setProperty('background-color', CLASSIC[background], style.getPropertyPriority('background-color'));
          changes += 1;
        }
        collect(rule);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      if (sheet.ownerNode && sheet.ownerNode.id === PANE_ID) continue;
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (error) {
        continue;
      }
      visit(rules);
    }
    writePane(groups);
    return changes;
  };

  if (window.__sisifoGmailTheme) return window.__sisifoGmailTheme.apply();

  const first = apply();
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      apply();
    });
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node.nodeType !== 1 || node.id === PANE_ID) continue;
        if (node.tagName === 'STYLE') schedule();
        else if (node.tagName === 'LINK' && node.rel === 'stylesheet') node.addEventListener('load', () => apply());
      }
    }
  });
  observer.observe(document.head, { childList: true });
  window.__sisifoGmailTheme = { apply, observer };
  return first;
})();`;

/**
 * Guion que devuelve true si la página tiene esquema oscuro de Google (tema compatible) o el
 * tema de Sísifo ya aplicado.
 */
export const THEME_PROBE_SCRIPT = `(() => {
  const DARK = ${JSON.stringify(GOOGLE_DARK_SURFACE)};
  const SURFACE = ${JSON.stringify(SISIFO_SURFACE)};
  const CLASSIC = ${JSON.stringify(CLASSIC_BACKGROUNDS)};
  const backgrounds = new Set([...Object.keys(CLASSIC), ...Object.values(CLASSIC)]);

  const visit = (rules) => {
    for (const rule of Array.from(rules)) {
      if (rule.cssRules && visit(rule.cssRules)) return true;
      const style = rule.style;
      if (!style) continue;
      const surface = style.getPropertyValue('--gm3-sys-color-surface').trim();
      if (surface === DARK || surface === SURFACE) return true;
      if (backgrounds.has(style.getPropertyValue('background-color'))) return true;
    }
    return false;
  };

  for (const sheet of Array.from(document.styleSheets)) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch (error) {
      continue;
    }
    if (visit(rules)) return true;
  }
  return false;
})();`;

/** Valor leído de ajustes → ContentTheme; cualquier otro valor → null. */
export function parseContentTheme(value: unknown): ContentTheme | null {
  return value === 'sisifo' || value === 'google' ? value : null;
}
