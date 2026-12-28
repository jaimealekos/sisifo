import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createTranslator, language, languageFrom, locale, setLanguage } from '../src/i18n/index.ts';

const t = createTranslator({ Abrir: 'Open', 'Quedan {n} de {total}': '{n} of {total} left' });

afterEach(() => setLanguage('es'));

test('por defecto sale el castellano, con sus parámetros', () => {
  assert.equal(language(), 'es');
  assert.equal(locale(), 'es-ES');
  assert.equal(t('Abrir'), 'Abrir');
  assert.equal(t('Quedan {n} de {total}', { n: 2, total: 5 }), 'Quedan 2 de 5');
});

test('en inglés sale el diccionario; sin traducción, el castellano', () => {
  setLanguage('en');
  assert.equal(locale(), 'en-GB');
  assert.equal(t('Abrir'), 'Open');
  assert.equal(t('Quedan {n} de {total}', { n: 2, total: 5 }), '2 of 5 left');
  assert.equal(t('Cerrar'), 'Cerrar');
});

test('un parámetro que falta se deja a la vista y su valor no se vuelve a interpretar', () => {
  assert.equal(t('Quedan {n} de {total}', { n: '{total}' }), 'Quedan {total} de {total}');
});

test('languageFrom: español de cualquier país es castellano; lo demás, inglés', () => {
  for (const tag of ['es', 'es-ES', 'ES-mx', 'es-419']) assert.equal(languageFrom(tag), 'es');
  for (const tag of ['en-US', 'fr', 'est', '', undefined]) assert.equal(languageFrom(tag), 'en');
});

test('en una página, el idioma queda declarado en <html lang>', (context) => {
  const page = globalThis as { document?: unknown };
  const previous = page.document;
  context.after(() => {
    page.document = previous;
  });
  const documentElement = { lang: 'es' };
  page.document = { documentElement };
  setLanguage('en');
  assert.equal(documentElement.lang, 'en');
});
