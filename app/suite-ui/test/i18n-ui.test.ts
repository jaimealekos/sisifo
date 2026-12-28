// Pruebas del idioma de @suite/ui: inglés con parámetros y vuelta al castellano.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../src/i18n/index.ts';
import { t } from '../src/i18n/ui.ts';

afterEach(() => setLanguage('es'));

test('@suite/ui en inglés traduce textos con parámetros y vuelve al castellano', () => {
  setLanguage('en');
  assert.equal(
    t(
      'Línea {line}: «{prop}» no se puede cambiar desde un tema. Usa una de las variables de la lista de Ajustes → Apariencia.',
      { line: 4, prop: 'color' },
    ),
    'Line 4: “color” cannot be changed from a theme. Use one of the variables in the Settings → Appearance list.',
  );
  setLanguage('es');
  assert.equal(t('Cerrar aviso'), 'Cerrar aviso');
});
