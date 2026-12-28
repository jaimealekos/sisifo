// Punto 17: las pestañas de cuenta limitan su ancho para que cedan antes las largas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('cada pestaña de cuenta tiene un tope de ancho acotado', () => {
  const cssPath = fileURLToPath(new URL('../src/gmail.css', import.meta.url));
  const css = readFileSync(cssPath, 'utf8');
  const block = /\.gmail-tab\s*\{([^}]*)\}/.exec(css);
  assert.ok(block !== null);
  const maxWidth = /max-width:\s*(\d+)px/.exec(block[1] ?? '');
  assert.ok(maxWidth !== null, 'falta max-width en .gmail-tab');
  const value = Number.parseInt(maxWidth[1] ?? '', 10);
  assert.ok(value > 0 && value <= 160, `max-width de pestaña demasiado grande: ${value}px`);
});
