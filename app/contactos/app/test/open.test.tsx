// Lo que la suite pide abrir: un contacto encontrado y un `.vcf` de Windows.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { contact, makeApi, snapshot } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.contactos;
});

function fakeApi() {
  const fake = makeApi(snapshot({
    contacts: [
      contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' }),
      contact('book1', 'c2', { givenName: 'Íñigo', familyName: 'Peña' }),
    ],
  }));
  window.contactos = fake.api;
  return fake;
}

test('un contacto pedido antes de montarse la pantalla se enseña al montarse', async () => {
  const fake = fakeApi();
  fake.openRequests.push({ type: 'contact', bookId: 'book1', remoteId: 'c2' });
  render(<App />);
  await screen.findByRole('heading', { level: 2, name: 'Íñigo Peña' });
});

test('abrir un contacto quita el filtro que lo escondía; si ya no existe, lo dice', async () => {
  const fake = fakeApi();
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Buscar contactos'), { target: { value: 'ana' } });
  fake.openRequests.push({ type: 'contact', bookId: 'book1', remoteId: 'c2' });
  await act(async () => fake.emitCommand('open'));
  await screen.findByRole('heading', { level: 2, name: 'Íñigo Peña' });
  assert.ok(screen.getByRole('option', { name: 'Íñigo Peña' }));

  fake.openRequests.push({ type: 'contact', bookId: 'book1', remoteId: 'borrado' });
  await act(async () => fake.emitCommand('open'));
  await screen.findByText('El contacto ya no existe.');
});

test('dos .vcf seguidos: se pregunta por uno y después por el otro; cancelar no importa', async () => {
  const fake = fakeApi();
  render(<App />);
  await screen.findByRole('listbox', { name: 'Contactos' });
  fake.openRequests.push(
    { type: 'vcf', id: 'f1', file: 'uno.vcf', names: ['Olga', 'Raúl'], skipped: 0 },
    { type: 'vcf', id: 'f2', file: 'dos.vcf', names: ['Eva'], skipped: 1 },
  );
  await act(async () => fake.emitCommand('open'));
  const first = await screen.findByRole('dialog');
  assert.ok(within(first).getByText('«uno.vcf» trae 2 contactos.'));
  assert.deepEqual(fake.openedCalls, []);
  fireEvent.click(within(first).getByRole('button', { name: 'Importar' }));
  await screen.findByText('«dos.vcf» trae 1 contacto.');
  assert.deepEqual(fake.openedCalls, [{ id: 'f1', bookId: 'book1' }]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => assert.equal(screen.queryByRole('dialog'), null));
  assert.equal(fake.openedCalls.length, 1);
});
