// Criterio 5: cada proveedor muestra sus campos y Google/Microsoft sin ID muestran los pasos.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, settings, snapshot } from './support.ts';
import { PROVIDERS, providerById } from '../src/accounts/providers.ts';

afterEach(() => {
  cleanup();
  delete window.contactos;
});

function clickProvider(name: string) {
  const button = screen
    .getAllByRole('button')
    .find((candidate) => candidate.querySelector('.provider-name')?.textContent === name);
  assert.ok(button, `no está el proveedor ${name}`);
  fireEvent.click(button);
}

async function renderNoAccounts(partial: { googleClientId?: string } = {}) {
  const fake = makeApi(
    snapshot({
      accounts: [],
      books: [],
      contacts: [],
      settings: settings({ googleClientId: partial.googleClientId ?? '' }),
    }),
  );
  window.contactos = fake.api;
  render(<App />);
  await screen.findByText('Tus contactos');
  await act(async () => {});
  return fake;
}

test('criterio 5: sin cuentas se ve «Tus contactos», la lista de proveedores y el de Google pide ID con pasos', async () => {
  await renderNoAccounts();
  assert.equal(screen.getAllByRole('button').filter((b) => b.querySelector('.provider-name')).length, PROVIDERS.length);

  clickProvider('Google');
  assert.ok(await screen.findByText('Habilita People API'));
  assert.ok(screen.getByRole('link', { name: 'Abrir People API' }));
  assert.ok(screen.getByLabelText('ID de cliente'));
  assert.ok(screen.getByRole('button', { name: 'Guardar ID de cliente' }));

  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
  clickProvider('Microsoft');
  assert.ok(await screen.findByText(/escribe http:\/\/localhost\/oauth/));
});

test('criterio 5: cada proveedor CardDAV muestra sus campos y los que lo necesitan explican la contraseña de aplicación', async () => {
  await renderNoAccounts();
  for (const provider of PROVIDERS.filter((candidate) => candidate.kind === 'carddav')) {
    clickProvider(provider.name);
    await screen.findByRole('heading', { name: provider.name === 'Otro servidor CardDAV' ? 'Otro servidor CardDAV' : provider.name });
    if (provider.fields.includes('server')) assert.ok(screen.getByLabelText('Servidor'), provider.id);
    else assert.equal(screen.queryByLabelText('Servidor'), null, provider.id);
    assert.ok(screen.getByLabelText(provider.userLabel === 'Correo' ? 'Correo' : 'Usuario'), provider.id);
    assert.ok(screen.getByLabelText('Contraseña'), provider.id);
    if (provider.id === 'icloud' || provider.id === 'fastmail' || provider.id === 'zoho') {
      assert.match(screen.getByText(/contraseña de aplicación/i).textContent ?? '', /contraseña de aplicación/i);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
  }
});

test('con ID de cliente se pide permiso en el navegador y «Cancelar» cancela', async () => {
  const fake = await renderNoAccounts({ googleClientId: 'cliente-propio' });
  clickProvider('Google');
  // Los pasos y el aviso siguen a la vista con un ID ya guardado: puede ser de un tipo que no sirve.
  assert.ok(await screen.findByText(/Uno de tipo «Aplicación web» no sirve/));
  assert.ok(screen.getByText(/redirect_uri_mismatch/));
  assert.ok(await screen.findByRole('button', { name: 'Continuar en el navegador' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continuar en el navegador' }));
  assert.ok(await screen.findByText('Termina en el navegador'));
  assert.deepEqual(fake.oauthCalls, ['google']);
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => assert.equal(fake.cancelOAuthCount(), 1));
  assert.ok(await screen.findByRole('button', { name: 'Continuar en el navegador' }));
});

test('CardDAV valida y llama a addCardDav con el servidor resuelto', async () => {
  const fake = await renderNoAccounts();
  clickProvider(providerById('icloud').name);
  const email = screen.getByLabelText('Correo');
  const password = screen.getByLabelText('Contraseña');
  fireEvent.change(email, { target: { value: 'yo@example.com' } });
  fireEvent.change(password, { target: { value: 'clave-de-app' } });
  fireEvent.click(screen.getByRole('button', { name: 'Conectar' }));

  await waitFor(() => assert.equal(fake.cardDavCalls.length, 1));
  assert.deepEqual(fake.cardDavCalls[0], {
    provider: 'icloud',
    server: 'https://contacts.icloud.com/',
    username: 'yo@example.com',
    password: 'clave-de-app',
  });
});
