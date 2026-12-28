import '../support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTheme, parseTheme, resolveMode, type ParsedTheme } from '../../src/theme/index.ts';

function reset(): void {
  document.body.className = '';
  for (const style of document.querySelectorAll('#codice-theme')) style.remove();
}

function theme(dark: Record<string, string> = {}, light: Record<string, string> = {}): ParsedTheme {
  return { dark, light, issues: [], fatal: null };
}

test('applyTheme pone la clase del modo y crea un solo style', () => {
  reset();
  applyTheme(document, 'dark', theme({ accent: '#111111' }));
  assert.equal(document.body.classList.contains('theme-dark'), true);
  applyTheme(document, 'dark', theme({ accent: '#111111' }));
  const styles = document.querySelectorAll('#codice-theme');
  assert.equal(styles.length, 1);
  assert.match(styles[0]?.textContent ?? '', /body\.theme-dark\{--accent:#111111;\}/);
});

test('applyTheme cambia de modo sin dejar las dos clases', () => {
  reset();
  applyTheme(document, 'dark', theme({}, {}));
  applyTheme(document, 'light', theme({}, { accent: '#222222' }));
  assert.equal(document.body.classList.contains('theme-dark'), false);
  assert.equal(document.body.classList.contains('theme-light'), true);
  assert.match(document.querySelector('#codice-theme')?.textContent ?? '', /body\.theme-light\{--accent:#222222;\}/);
});

test('applyTheme con null deja el style vacío y mantiene la clase', () => {
  reset();
  applyTheme(document, 'dark', theme({ accent: '#111111' }));
  applyTheme(document, 'dark', null);
  assert.equal(document.querySelector('#codice-theme')?.textContent, '');
  assert.equal(document.body.classList.contains('theme-dark'), true);
});

test('resolveMode resuelve system', () => {
  assert.equal(resolveMode('dark', false), 'dark');
  assert.equal(resolveMode('light', true), 'light');
  assert.equal(resolveMode('system', true), 'dark');
  assert.equal(resolveMode('system', false), 'light');
});

test('applyTheme escribe solo el hex canónico, nunca el texto original', () => {
  reset();
  const parsed = parseTheme('.theme-dark { --accent: rgb(1 2 3); --text-normal: hsl(0 100% 50% / 50%); }');
  applyTheme(document, 'dark', parsed);
  const css = document.querySelector('#codice-theme')?.textContent ?? '';
  assert.match(css, /body\.theme-dark\{--accent:#010203;--text-normal:#ff000080;\}/);
  const declarations = css.replace(/^body\.theme-(dark|light)\{/, '').replace(/\}$/, '').split(';');
  for (const declaration of declarations) {
    if (declaration === '') continue;
    assert.match(declaration, /^--[a-z0-9-]+:#[0-9a-f]{6,8}$/, declaration);
  }
});

test('applyTheme descarta valores no convertibles aunque lleguen en un ParsedTheme', () => {
  reset();
  applyTheme(document, 'dark', theme({ accent: '} body { background: red }' }));
  const css = document.querySelector('#codice-theme')?.textContent ?? '';
  assert.equal(css.includes('background'), false);
  assert.equal(css.includes('red'), false);
});

test('applyTheme ignora las claves que no están en THEME_TOKENS', () => {
  reset();
  applyTheme(document, 'dark', theme({ 'x{}body{background:red}': '#ff0000' }));
  const css = document.querySelector('#codice-theme')?.textContent ?? '';
  assert.equal(css.includes('background'), false);
  assert.equal(css.includes('red'), false);
});
