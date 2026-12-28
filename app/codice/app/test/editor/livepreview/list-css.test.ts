import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../../src/editor/livepreview/livepreview.css', import.meta.url), 'utf8');

test('livepreview.css: .cm-list-line cuelga con padding-left y text-indent negativo coherentes', () => {
  const rule = /\.cm-content \.cm-line\.cm-list-line\s*\{([^}]*)\}/s.exec(css);
  assert.ok(rule, 'falta la regla .cm-list-line');
  const body = rule[1]!;
  assert.match(body, /--list-marker-w:\s*[\d.]+em/);
  assert.match(body, /--list-indent-w:\s*[\d.]+em/);
  const padding = /padding-left:\s*([^;]+);/.exec(body);
  const indent = /text-indent:\s*([^;]+);/.exec(body);
  assert.ok(padding && indent, 'faltan padding-left o text-indent');
  assert.ok(padding[1]!.includes('var(--list-marker-w)'), 'padding-left debe incluir --list-marker-w');
  assert.ok(padding[1]!.includes('var(--list-level'), 'padding-left debe depender del nivel');
  assert.ok(indent[1]!.includes('var(--list-marker-w)') && /-\s*1\s*\*|-var\(/.test(indent[1]!), 'text-indent debe ser el negativo de --list-marker-w');
});

test('livepreview.css: la viñeta ocupa el ancho fijo del marcador', () => {
  assert.match(css, /\.cm-list-bullet\s*\{[^}]*display:\s*inline-block[^}]*width:\s*var\(--list-marker-w/s);
});
