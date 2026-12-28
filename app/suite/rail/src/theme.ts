// Aplica al rail el mensaje de tema del proceso principal (diseño §6.2): cambio instantáneo,
// sin transición, quitando las variables del mensaje anterior que ya no llegan.

import type { RailTheme } from '../../src/suite-preload.ts';

/** Variables puestas por el último mensaje, por documento. */
const appliedVars = new WeakMap<Document, readonly string[]>();

/** Aplica `{mode, vars}` a `<body>`; corta las transiciones con `is-retheming` dos fotogramas. */
export function applyRailTheme(doc: Document, theme: RailTheme): void {
  const html = doc.documentElement;
  html.classList.add('is-retheming');

  const body = doc.body;
  body.classList.toggle('theme-dark', theme.mode === 'dark');
  body.classList.toggle('theme-light', theme.mode === 'light');

  const names = Object.keys(theme.vars);
  const previous = appliedVars.get(doc) ?? [];
  for (const name of previous) {
    if (!names.includes(name)) body.style.removeProperty(name);
  }
  for (const [name, value] of Object.entries(theme.vars)) body.style.setProperty(name, value);
  appliedVars.set(doc, names);

  const win = doc.defaultView;
  win?.requestAnimationFrame(() => win.requestAnimationFrame(() => html.classList.remove('is-retheming')));
}
