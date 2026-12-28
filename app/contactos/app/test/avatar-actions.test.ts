// Iniciales, tono estable del avatar y enlaces de la ficha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initials, toneOf } from '../src/list/avatar.ts';
import { formatAddress, formatBirthday, mailtoUrl, mapUrl, telUrl, webUrl } from '../src/card/actions.ts';

test('iniciales de un nombre y tono estable', () => {
  assert.equal(initials('Íñigo Peña'), 'IP');
  assert.equal(initials('Ana'), 'A');
  assert.equal(initials('   '), '?');
  assert.equal(toneOf('Íñigo Peña'), toneOf('Íñigo Peña'));
  assert.ok(toneOf('Íñigo Peña') >= 0 && toneOf('Íñigo Peña') < 6);
});

test('correo, teléfono, web y mapa generan sus enlaces', () => {
  assert.equal(mailtoUrl(' yo@example.com '), 'mailto:yo@example.com');
  assert.equal(telUrl('+34 600 12 34 56'), 'tel:+34600123456');
  assert.equal(webUrl('example.com'), 'https://example.com');
  assert.equal(webUrl('http://example.com'), 'http://example.com');
  assert.equal(
    mapUrl('Calle Mayor 1, Madrid'),
    'https://www.openstreetmap.org/search?query=Calle%20Mayor%201%2C%20Madrid',
  );
});

test('dirección y cumpleaños se formatean en una línea', () => {
  const address = {
    street: 'Calle Mayor 1',
    city: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    country: 'España',
    kind: 'home' as const,
    label: null,
  };
  assert.equal(formatAddress(address), 'Calle Mayor 1, 28001 Madrid, Madrid, España');
  assert.equal(formatBirthday({ year: 1980, month: 5, day: 3 }), '03/05/1980');
  assert.equal(formatBirthday({ year: null, month: 5, day: 3 }), '03/05');
});
