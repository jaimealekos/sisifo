// Idioma: con «en» los textos visibles con parámetros salen en inglés y se restaura el castellano.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { setLanguage } from '../../../suite-ui/src/i18n/index.ts';
import { checkFolder } from '../src/host/tasks-file.ts';

afterEach(() => {
  setLanguage('es');
});

test('con idioma inglés el aviso de carpeta incluye la carpeta traducido', async () => {
  setLanguage('en');
  try {
    const file = fileURLToPath(import.meta.url);
    const message = await checkFolder(file);
    assert.ok(message !== null);
    assert.match(message, /^The folder “.*” does not exist or is not available\./);
    assert.ok(message.includes(file));
  } finally {
    setLanguage('es');
  }
});
