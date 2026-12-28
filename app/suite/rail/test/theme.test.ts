// Pruebas del criterio de aceptación de theme.ts.
import './support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyRailTheme } from '../src/theme.ts';

test('theme.ts: pone el modo, las variables nuevas y quita las viejas', () => {
  const body = document.body;
  applyRailTheme(document, { mode: 'light', vars: { '--bg-primary': '#ffffff', '--accent': '#6650e0' } });

  assert.equal(body.classList.contains('theme-light'), true);
  assert.equal(body.classList.contains('theme-dark'), false);
  assert.equal(body.style.getPropertyValue('--bg-primary'), '#ffffff');
  assert.equal(body.style.getPropertyValue('--accent'), '#6650e0');
  assert.equal(document.documentElement.classList.contains('is-retheming'), true);

  applyRailTheme(document, { mode: 'dark', vars: { '--bg-primary': '#202020' } });
  assert.equal(body.style.getPropertyValue('--accent'), '');
  assert.equal(body.style.getPropertyValue('--bg-primary'), '#202020');
  assert.equal(body.classList.contains('theme-dark'), true);
});
