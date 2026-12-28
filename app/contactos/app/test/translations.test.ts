// Criterio 8: las traducciones de contactos/app/src no tienen problemas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error el comprobador es un script .mjs sin declaraciones de tipos
import { checkPackage } from '../../../scripts/check-translations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('criterio 8: check-translations no encuentra problemas en contactos/app/src', () => {
  const result = checkPackage('contactos/app/src', ROOT) as {
    problems: string[];
    errors: string[];
    keys: number;
  };
  assert.ok(result.keys > 0);
  assert.deepEqual(result.problems, []);
});
