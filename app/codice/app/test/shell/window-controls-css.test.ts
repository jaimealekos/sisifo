import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/shell/shell.css', import.meta.url), 'utf8');

test('shell.css: los controles de ventana quedan fuera de la región de arrastre', () => {
  assert.match(css, /\.window-controls\s*\{[^}]*no-drag/s);
  assert.match(css, /\.winctl\s*\{[^}]*no-drag/s);
});

test('shell.css: botones de ventana de 46 px de ancho y alto de la barra', () => {
  assert.match(css, /\.winctl\s*\{[^}]*width:\s*var\(--winctl-w\)/s);
  assert.match(css, /\.winctl\s*\{[^}]*height:\s*var\(--tab-bar-h\)/s);
});

test('shell.css: cerrar con el puntero encima usa el rojo del sistema', () => {
  assert.match(
    css,
    /\.winctl-close:hover\s*\{[^}]*background:\s*var\(--winctl-close-bg\)[^}]*color:\s*var\(--winctl-close-text\)/s,
  );
});
