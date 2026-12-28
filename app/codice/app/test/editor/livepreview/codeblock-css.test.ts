import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const live = readFileSync(new URL('../../../src/editor/livepreview/livepreview.css', import.meta.url), 'utf8');
const reader = readFileSync(new URL('../../../src/markdown/reader.css', import.meta.url), 'utf8');

test('reader.css: el bloque de código usa 16 px de relleno', () => {
  assert.match(reader, /\.markdown-reader pre\.code-block\s*\{[^}]*padding:\s*16px/s);
});

test('livepreview.css: las líneas de bloque de código usan el relleno lateral del lector', () => {
  assert.match(live, /\.cm-line\.cm-codeblock\s*\{[^}]*padding-left:\s*16px/s);
  assert.match(live, /\.cm-line\.cm-codeblock\s*\{[^}]*padding-right:\s*16px/s);
});
