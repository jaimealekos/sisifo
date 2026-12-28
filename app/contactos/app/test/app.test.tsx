// Criterios 2, 3, 4, 6 y 7: búsqueda, borrador estable, lista virtual, solo lectura y accesibilidad.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { account, book, carddavCaps, contact, makeApi, snapshot } from './support.ts';
import type { Snapshot } from '../src/platform.ts';

afterEach(() => {
  cleanup();
  delete window.contactos;
  document.documentElement.className = '';
});

async function renderSnapshot(snap: Snapshot) {
  const fake = makeApi(snap);
  window.contactos = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Contactos' });
  await act(async () => {});
  return fake;
}

test('criterio 2: buscar «pena» encuentra «Íñigo Peña» y borrar la búsqueda conserva la selección', async () => {
  const snap = snapshot({
    contacts: [
      contact('book1', 'c1', { givenName: 'Íñigo', familyName: 'Peña' }),
      contact('book1', 'c2', { givenName: 'Ana', familyName: 'Gómez' }),
    ],
  });
  await renderSnapshot(snap);

  fireEvent.click(screen.getByRole('option', { name: 'Íñigo Peña' }));
  const search = screen.getByLabelText('Buscar contactos');
  fireEvent.change(search, { target: { value: 'pena' } });

  assert.ok(screen.getByRole('option', { name: /Íñigo Peña/ }));
  assert.equal(screen.queryByRole('option', { name: /Ana Gómez/ }), null);

  fireEvent.change(search, { target: { value: '' } });
  const option = screen.getByRole('option', { name: 'Íñigo Peña' });
  assert.equal(option.getAttribute('aria-selected'), 'true');
  assert.ok(screen.getByRole('heading', { level: 2, name: 'Íñigo Peña' }));
});

test('criterio 3: un snapshot durante la edición no cambia el borrador', async () => {
  const initial = snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' })],
  });
  const fake = await renderSnapshot(initial);

  fireEvent.click(screen.getByRole('option', { name: 'Ana Gómez' }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const nameInput = screen.getByLabelText('Nombre') as HTMLInputElement;
  assert.equal(nameInput.value, 'Ana');
  fireEvent.change(nameInput, { target: { value: 'Ana editada' } });

  act(() => {
    fake.emitSnapshot(
      snapshot({
        contacts: [contact('book1', 'c1', { givenName: 'Cambiada', familyName: 'Gómez' })],
      }),
    );
  });
  await act(async () => {});

  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, 'Ana editada');
});

test('criterio 4: 5.000 contactos dejan menos de 60 filas en el DOM', async () => {
  const contacts = Array.from({ length: 5000 }, (_, index) =>
    contact('book1', `c${index}`, {
      givenName: `Nombre ${String(index).padStart(4, '0')}`,
      familyName: 'Prueba',
    }),
  );
  await renderSnapshot(snapshot({ contacts }));
  await screen.findByRole('option', { name: /Nombre 0000/ });
  const rows = document.querySelectorAll('[role="option"]').length;
  assert.ok(rows > 0, 'debe haber filas visibles');
  assert.ok(rows < 60, `filas en el DOM: ${rows}`);
});

test('criterio 6: libreta de solo lectura sin acciones de escritura, tampoco por teclado', async () => {
  const snap = snapshot({
    books: [book({ id: 'book1', capabilities: carddavCaps({ readOnly: true }) })],
    contacts: [contact('book1', 'c1', { givenName: 'Ana' })],
  });
  await renderSnapshot(snap);

  fireEvent.click(screen.getByRole('option', { name: 'Ana' }));
  assert.ok(screen.getByText('Esta libreta es de solo lectura'));
  assert.equal(screen.queryByRole('button', { name: 'Editar' }), null);
  assert.equal(screen.queryByRole('button', { name: 'Eliminar' }), null);

  fireEvent.keyDown(window, { key: 'F2' });
  fireEvent.keyDown(window, { key: 'Delete' });
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  await act(async () => {});

  assert.equal(screen.queryByLabelText('Editar contacto'), null);
  assert.equal(screen.queryByText('Eliminar contacto'), null);
  assert.equal(screen.queryByLabelText('Nuevo contacto'), null);
});

function accessibleName(element: Element): string {
  const aria = element.getAttribute('aria-label');
  if (aria !== null && aria.trim() !== '') return aria.trim();
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy !== null) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    if (text !== '') return text;
  }
  if (element.id !== '') {
    for (const label of document.querySelectorAll('label[for]')) {
      if (label.getAttribute('for') === element.id && (label.textContent ?? '').trim() !== '') {
        return label.textContent!.trim();
      }
    }
  }
  const wrapping = element.closest('label');
  if (wrapping !== null && (wrapping.textContent ?? '').trim() !== '') return wrapping.textContent!.trim();
  return (element.textContent ?? '').trim();
}

test('criterio 7: todos los controles tienen nombre accesible y se llega con el teclado', async () => {
  const snap = snapshot({
    contacts: [
      contact('book1', 'c1', {
        givenName: 'Ana',
        familyName: 'Gómez',
        emails: [{ value: 'ana@example.com', kind: 'home', label: null }],
        phones: [{ value: '600123456', kind: 'mobile', label: null }],
      }),
      contact('book1', 'c2', { givenName: 'Bea', familyName: 'Ruiz' }),
    ],
  });
  await renderSnapshot(snap);
  fireEvent.click(screen.getByRole('option', { name: /Ana Gómez/ }));

  const controls = [
    ...document.querySelectorAll('button, input, select, textarea, a[href], [role="listbox"], [role="option"]'),
  ];
  assert.ok(controls.length > 0);
  for (const control of controls) {
    assert.notEqual(accessibleName(control), '', `sin nombre accesible: ${control.outerHTML.slice(0, 120)}`);
    if (control.getAttribute('role') === 'option') continue;
    const disabled = (control as HTMLButtonElement).disabled === true;
    assert.ok(disabled || (control as HTMLElement).tabIndex >= 0, `no se llega con el teclado: ${control.outerHTML.slice(0, 120)}`);
  }

  fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
  const search = screen.getByLabelText('Buscar contactos');
  assert.equal(document.activeElement, search);

  const listbox = screen.getByRole('listbox', { name: 'Contactos' });
  listbox.focus();
  fireEvent.keyDown(listbox, { key: 'ArrowDown' });
  fireEvent.keyDown(listbox, { key: 'ArrowDown' });
  await waitFor(() =>
    assert.equal(screen.getByRole('option', { name: /Bea Ruiz/ }).getAttribute('aria-selected'), 'true'),
  );
  fireEvent.keyDown(listbox, { key: 'Home' });
  await waitFor(() =>
    assert.equal(screen.getByRole('option', { name: /Ana Gómez/ }).getAttribute('aria-selected'), 'true'),
  );
  fireEvent.keyDown(listbox, { key: 'b' });
  await waitFor(() =>
    assert.equal(screen.getByRole('option', { name: /Bea Ruiz/ }).getAttribute('aria-selected'), 'true'),
  );
});

test('los atajos Ctrl+N, F2, Supr y Ctrl+R funcionan y Escape pide confirmación si hay cambios', async () => {
  const fake = await renderSnapshot(
    snapshot({
      accounts: [account({ label: 'yo@example.com' })],
      books: [book({ id: 'book1', name: 'Personal' })],
      contacts: [contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' })],
    }),
  );

  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  await waitFor(() => assert.equal(fake.syncCalls(), 1));

  fireEvent.click(screen.getByRole('option', { name: 'Ana Gómez' }));
  fireEvent.keyDown(window, { key: 'F2' });
  const nameInput = (await screen.findByLabelText('Nombre')) as HTMLInputElement;
  fireEvent.change(nameInput, { target: { value: 'Otra' } });
  fireEvent.keyDown(nameInput, { key: 'Escape' });
  const dialog = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  assert.ok(screen.getByLabelText('Nombre'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  const secondDialog = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.click(within(secondDialog).getByRole('button', { name: 'Descartar' }));
  assert.equal(screen.queryByLabelText('Nombre'), null);

  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  assert.ok(await screen.findByRole('form', { name: 'Nuevo contacto' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

  fireEvent.click(screen.getByRole('option', { name: 'Ana Gómez' }));
  fireEvent.keyDown(window, { key: 'Delete' });
  const deleteDialog = await screen.findByRole('dialog', { name: 'Eliminar contacto' });
  assert.match(deleteDialog.textContent ?? '', /yo@example\.com/);
  fireEvent.click(within(deleteDialog).getByRole('button', { name: 'Eliminar' }));
  await waitFor(() => assert.equal(fake.removeCalls.length, 1));
});
