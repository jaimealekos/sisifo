import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/shell/shell.css', import.meta.url), 'utf8');

test('shell.css: .note-scroll cabe exactamente en .note-view (border-box)', () => {
  assert.match(css, /\.note-scroll\s*\{[^}]*box-sizing:\s*border-box/s);
});

test('shell.css: .note-view usa overflow clip para que nunca se desplace', () => {
  const rule = /\.note-view\s*\{([^}]*)\}/s.exec(css);
  assert.ok(rule, 'falta la regla .note-view');
  assert.match(rule[1] ?? '', /overflow:\s*clip/);
  assert.doesNotMatch(rule[1] ?? '', /overflow:\s*hidden/);
});
