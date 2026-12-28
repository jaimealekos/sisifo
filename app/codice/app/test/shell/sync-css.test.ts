import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/shell/views/sync/sync.css', import.meta.url), 'utf8');

test('sync.css no contiene colores literales', () => {
  assert.equal(/#/.test(css), false, 'no debe haber hexadecimales ni selectores de id');
  assert.equal(/rgb\(/.test(css), false);
  assert.equal(/hsl\(/.test(css), false);
});

test('sync.css: el latido de las teselas pendientes solo con .is-syncing', () => {
  assert.match(css, /\.sync-map\.is-syncing \.sync-tile\.is-pending\s*\{[^}]*animation/);
  assert.doesNotMatch(css, /^\.sync-tile\.is-pending\s*\{[^}]*animation/m);
});

test('sync.css: disposición móvil por debajo de 600 px', () => {
  assert.match(css, /@media \(max-width: 600px\)/);
  assert.match(css, /\.sync-health\s*\{[^}]*flex-wrap/);
});
