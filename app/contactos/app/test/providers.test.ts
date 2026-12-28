// Criterio 5: cada proveedor declara sus campos y Google/Microsoft sin ID muestran pasos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GOOGLE_CLIENT_STEPS,
  MICROSOFT_CLIENT_STEPS,
  PROVIDERS,
  clientIdConfigured,
  clientIdSteps,
  providerById,
  resolveServer,
  validateCardDav,
} from '../src/accounts/providers.ts';
import { settings } from './support.ts';

test('cada proveedor CardDAV muestra los campos que necesita', () => {
  const icloud = providerById('icloud');
  assert.deepEqual(icloud.fields, ['username', 'password']);
  assert.equal(icloud.server, 'https://contacts.icloud.com/');
  const nextcloud = providerById('nextcloud');
  assert.deepEqual(nextcloud.fields, ['server', 'username', 'password']);
  assert.equal(nextcloud.askServer, true);
  const carddav = providerById('carddav');
  assert.deepEqual(carddav.fields, ['server', 'username', 'password']);
  assert.equal(PROVIDERS.length, 8);
});

test('iCloud, Fastmail y Zoho explican la contraseña de aplicación', () => {
  for (const id of ['icloud', 'fastmail', 'zoho'] as const) {
    assert.match(providerById(id).help, /contraseña de aplicación/i, id);
  }
});

test('Google y Microsoft sin ID de cliente tienen pasos y Microsoft pide localhost/oauth', () => {
  const google = providerById('google');
  const microsoft = providerById('microsoft');
  assert.equal(clientIdConfigured(google, settings()), false);
  assert.equal(clientIdSteps(google), GOOGLE_CLIENT_STEPS);
  assert.ok(GOOGLE_CLIENT_STEPS.some((step) => step.link?.url.includes('people.googleapis.com')));
  assert.equal(clientIdConfigured(microsoft, settings({ microsoftClientId: 'abc' })), true);
  assert.equal(clientIdSteps(microsoft), MICROSOFT_CLIENT_STEPS);
  assert.ok(MICROSOFT_CLIENT_STEPS.some((step) => step.text.includes('http://localhost/oauth')));
  assert.ok(MICROSOFT_CLIENT_STEPS.some((step) => step.text.includes('Aplicaciones móviles y de escritorio')));
});

test('valida los campos CardDAV y resuelve el servidor fijo o escrito', () => {
  const icloud = providerById('icloud');
  assert.equal(validateCardDav(icloud, { server: '', username: '', password: '' }), 'Escribe el correo.');
  assert.equal(validateCardDav(icloud, { server: '', username: 'mal', password: 'x' }), 'Ese correo no es válido. Revisa que sea como nombre@dominio.com.');
  assert.equal(validateCardDav(icloud, { server: '', username: 'yo@example.com', password: '' }), 'Escribe la contraseña.');
  assert.equal(validateCardDav(icloud, { server: '', username: 'yo@example.com', password: 'x' }), null);
  assert.equal(resolveServer(icloud, ''), 'https://contacts.icloud.com/');

  const nextcloud = providerById('nextcloud');
  assert.equal(validateCardDav(nextcloud, { server: '', username: 'yo', password: 'x' }), 'Escribe el servidor.');
  assert.equal(validateCardDav(nextcloud, { server: 'ftp://nube', username: 'yo', password: 'x' }), 'La dirección del servidor debe empezar por https://.');
  assert.equal(validateCardDav(nextcloud, { server: 'https://nube.example', username: 'yo', password: 'x' }), null);
  assert.equal(resolveServer(nextcloud, ' https://nube.example '), 'https://nube.example');
});
