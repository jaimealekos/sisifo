// Criterio 1 en el editor (Graph frente a CardDAV), aviso al cambiar de libreta y Ctrl+Intro.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ContactFields } from '@contactos/core';
import { ContactEditor } from '../src/editor/ContactEditor.tsx';
import { account, book, carddavCaps, contact, fields, graphCaps } from './support.ts';
import { buildEntries } from '../src/list/grouping.ts';

afterEach(() => cleanup());

test('criterio 1: Graph admite tres correos como máximo y no ofrece etiqueta de correo', () => {
  const graphBook = book({ id: 'graph', capabilities: graphCaps() });
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[graphBook]}
      accounts={[account()]}
      initialBookId="graph"
      onSave={async () => {}}
      onCancel={() => {}}
    />,
  );
  const add = () => fireEvent.click(screen.getByRole('button', { name: 'Añadir correo' }));
  add();
  add();
  add();
  assert.ok(screen.getByLabelText('Correo 1'));
  assert.ok(screen.getByLabelText('Correo 3'));
  assert.equal(screen.queryByLabelText('Correo 4'), null);
  assert.equal(screen.queryByLabelText('Etiqueta de Correo 1'), null);
  assert.equal((screen.getByRole('button', { name: 'Añadir correo' }) as HTMLButtonElement).disabled, true);
  assert.ok(screen.getByText('Máximo 3 correos.'));
});

test('criterio 1: CardDAV no tiene límite de correos y ofrece etiqueta', () => {
  const davBook = book({ id: 'dav', capabilities: carddavCaps() });
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[davBook]}
      accounts={[account()]}
      initialBookId="dav"
      onSave={async () => {}}
      onCancel={() => {}}
    />,
  );
  for (let index = 0; index < 4; index += 1) {
    fireEvent.click(screen.getByRole('button', { name: 'Añadir correo' }));
  }
  assert.ok(screen.getByLabelText('Correo 4'));
  assert.ok(screen.getByLabelText('Etiqueta de Correo 1'));
  assert.equal((screen.getByRole('button', { name: 'Añadir correo' }) as HTMLButtonElement).disabled, false);
});

test('un valor que la libreta no guarda se ve en el editor y no se ofrece como campo editable', () => {
  const limited = book({
    id: 'graph',
    capabilities: graphCaps({ fields: ['givenName', 'familyName', 'emails'] }),
  });
  const entry = buildEntries(
    [contact('graph', 'c1', { givenName: 'Ana', nickname: 'Anita', notes: 'nota' })],
    [limited],
    [account()],
    'given',
  )[0]!;
  render(
    <ContactEditor
      mode="edit"
      contact={entry}
      books={[limited]}
      accounts={[account()]}
      initialBookId="graph"
      onSave={async () => {}}
      onCancel={() => {}}
    />,
  );
  assert.ok(screen.getByText('Valores que esta libreta no guarda'));
  assert.ok(screen.getByText('Anita'));
  assert.ok(screen.getByText('nota'));
  assert.equal(screen.queryByLabelText('Apodo'), null);
  assert.equal(screen.queryByLabelText('Notas'), null);
});

test('cambiar de libreta avisa de los campos que se perderían', () => {
  const full = book({ id: 'full', name: 'Completa', capabilities: carddavCaps() });
  const limited = book({
    id: 'limited',
    name: 'Limitada',
    capabilities: graphCaps({ fields: ['givenName', 'emails'] }),
  });
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[full, limited]}
      accounts={[account()]}
      initialBookId="full"
      onSave={async () => {}}
      onCancel={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Apodo'), { target: { value: 'Anita' } });
  fireEvent.change(screen.getByLabelText('Libreta'), { target: { value: 'limited' } });
  assert.ok(screen.getByText('Al cambiar de libreta se perderían estos campos: Apodo.'));
});

test('Ctrl+Intro guarda el borrador y Escape sin cambios cancela sin preguntar', async () => {
  const full = book({ id: 'full', capabilities: carddavCaps() });
  let saved: ContactFields | null = null;
  let canceled = 0;
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[full]}
      accounts={[account()]}
      initialBookId="full"
      onSave={async (_bookId, next) => {
        saved = next;
      }}
      onCancel={() => {
        canceled += 1;
      }}
    />,
  );
  const name = screen.getByLabelText('Nombre');
  fireEvent.keyDown(name, { key: 'Escape' });
  assert.equal(canceled, 1);
  assert.equal(screen.queryByRole('dialog', { name: '¿Descartar cambios?' }), null);

  fireEvent.change(name, { target: { value: 'Nueva' } });
  fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(saved?.givenName, 'Nueva'));
});

test('el editor ignora la etiqueta del correo si la libreta no la guarda aunque el contacto la tenga', () => {
  const graphBook = book({ id: 'graph', capabilities: graphCaps() });
  const entry = buildEntries(
    [
      contact('graph', 'c1', {
        givenName: 'Ana',
        emails: [fields({ emails: [{ value: 'ana@example.com', kind: 'work', label: null }] }).emails[0]!],
      }),
    ],
    [graphBook],
    [account()],
    'given',
  )[0]!;
  render(
    <ContactEditor
      mode="edit"
      contact={entry}
      books={[graphBook]}
      accounts={[account()]}
      initialBookId="graph"
      onSave={async () => {}}
      onCancel={() => {}}
    />,
  );
  assert.ok(screen.getByLabelText('Correo 1'));
  assert.equal(screen.queryByLabelText('Etiqueta de Correo 1'), null);
});
