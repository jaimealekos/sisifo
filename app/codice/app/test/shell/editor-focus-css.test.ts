import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/shell/shell.css', import.meta.url), 'utf8');

test('shell.css: el área del editor en la nota se ensancha --s-2 por cada lado', () => {
  assert.match(css, /\.note-scroll \.cm-editor\s*\{[^}]*margin-left:\s*calc\(-1 \* var\(--s-2\)\)[^}]*margin-right:\s*calc\(-1 \* var\(--s-2\)\)/s);
});

test('shell.css: el contenido del editor en la nota lleva --s-2 de relleno', () => {
  const rule = /\.note-scroll \.cm-editor \.cm-content\s*\{([^}]*)\}/s.exec(css);
  assert.ok(rule, 'falta la regla .note-scroll .cm-editor .cm-content');
  for (const side of ['left', 'right', 'top']) {
    assert.ok((rule[1] ?? '').includes(`padding-${side}: var(--s-2);`), `falta padding-${side}: var(--s-2)`);
  }
});

test('shell.css: el filo de luz de la nota se recoloca a left -2px', () => {
  assert.match(css, /\.note-scroll \.cm-editor::before\s*\{[^}]*left:\s*-2px/s);
});
