import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePath } from '@codice/core';

test('el paquete app resuelve @codice/core', () => {
  assert.equal(typeof normalizePath, 'function');
});
