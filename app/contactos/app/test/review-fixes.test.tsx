// Correcciones de la revisión: una prueba por punto.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ContactFields } from '@contactos/core';
import type { Snapshot } from '../src/platform.ts';
import { App } from '../src/App.tsx';
import { ContactList } from '../src/list/ContactList.tsx';
import { ContactEditor } from '../src/editor/ContactEditor.tsx';
import { ContactCard } from '../src/card/ContactCard.tsx';
import { buildEntries } from '../src/list/grouping.ts';
import { account, book, carddavCaps, contact, graphCaps, makeApi, settings, snapshot } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.contactos;
  document.documentElement.className = '';
});

async function renderApp(snap: Snapshot) {
  const fake = makeApi(snap);
  window.contactos = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Contactos' });
  await act(async () => {});
  return fake;
}

function clickProvider(name: string) {
  const button = screen
    .getAllByRole('button')
    .find((candidate) => candidate.querySelector('.provider-name')?.textContent === name);
  assert.ok(button, `no está el proveedor ${name}`);
  fireEvent.click(button);
}

async function renderNoAccounts(settingsPatch: Partial<ReturnType<typeof settings>> = {}) {
  const fake = makeApi(
    snapshot({
      accounts: [],
      books: [],
      contacts: [],
      settings: settings(settingsPatch),
    }),
  );
  window.contactos = fake.api;
  render(<App />);
  await screen.findByText('Tus contactos');
  await act(async () => {});
  return fake;
}

// 1. La lista no se vuelve a la ficha elegida al desplazarse.
test('1: al desplazar la lista no vuelve al contacto elegido y al cambiar de contacto sí lo revela', () => {
  const contacts = Array.from({ length: 120 }, (_, index) =>
    contact('book1', `c${index}`, { givenName: `Nombre ${String(index).padStart(3, '0')}` }),
  );
  const entries = buildEntries(contacts, [book()], [account()], 'given');
  const props = {
    entries,
    showAccount: false,
    query: '',
    onQueryChange: () => {},
    onSelect: () => {},
  };
  const { rerender } = render(<ContactList {...props} selectedKey={entries[0]!.key} />);
  const viewport = screen.getByRole('listbox', { name: 'Contactos' });
  const target = 56 * 50;
  viewport.scrollTop = target;
  fireEvent.scroll(viewport);
  assert.equal(viewport.scrollTop, target);

  rerender(<ContactList {...props} selectedKey={entries[90]!.key} />);
  assert.ok(screen.getByRole('option', { name: /Nombre 090/ }));
  assert.notEqual(viewport.scrollTop, target);
});

// 2. Grupos guarda el texto crudo y reparte al salir o al guardar.
test('2: el campo de grupos admite coma y espacios y reparte al guardar', async () => {
  const full = book({ id: 'full', capabilities: carddavCaps() });
  let saved: ContactFields | null = null;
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
      onCancel={() => {}}
    />,
  );
  const input = screen.getByLabelText('Grupos') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'Mis amigos, ' } });
  assert.equal(input.value, 'Mis amigos, ');
  fireEvent.change(input, { target: { value: 'Mis amigos, Colegas' } });
  assert.equal(input.value, 'Mis amigos, Colegas');
  fireEvent.blur(input);
  assert.equal(input.value, 'Mis amigos, Colegas');

  fireEvent.change(input, { target: { value: 'Mis amigos, Colegas, ' } });
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.ok(saved !== null));
  assert.deepEqual(saved!.groups, ['Mis amigos', 'Colegas']);
});

// 3. Fusión a tres bandas al guardar y aviso de choques.
test('3: guardar no sube un teléfono viejo si el servidor lo cambió mientras se edita el nombre', async () => {
  const initial = snapshot({
    contacts: [
      contact('book1', 'c1', {
        givenName: 'Ana',
        phones: [{ value: '111', kind: 'mobile', label: null }],
      }),
    ],
  });
  const fake = await renderApp(initial);
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre');
  fireEvent.change(name, { target: { value: 'Ana Nueva' } });

  act(() => {
    fake.emitSnapshot(
      snapshot({
        contacts: [
          contact('book1', 'c1', {
            givenName: 'Ana',
            phones: [{ value: '222', kind: 'mobile', label: null }],
          }),
        ],
      }),
    );
  });
  await act(async () => {});
  fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(fake.updateCalls.length, 1));
  assert.equal(fake.updateCalls[0]!.fields.givenName, 'Ana Nueva');
  assert.equal(fake.updateCalls[0]!.fields.phones[0]!.value, '222');
});

test('3: si los dos lados cambian el mismo campo se guarda la fusión y se avisa del choque', async () => {
  const initial = snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana' })],
  });
  const fake = await renderApp(initial);
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre');
  fireEvent.change(name, { target: { value: 'Ana mía' } });

  act(() => {
    fake.emitSnapshot(snapshot({ contacts: [contact('book1', 'c1', { givenName: 'Ana servidor' })] }));
  });
  await act(async () => {});
  fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(fake.updateCalls.length, 1));
  assert.equal(fake.updateCalls[0]!.fields.givenName, 'Ana mía');
  assert.ok(
    await screen.findByText(/Se guardaron los cambios, pero estos campos también cambiaron en el servidor: Nombre\./),
  );
});

// 4. El editor conserva la ficha capturada y sigue el id nuevo.
test('4: ocultar la libreta o borrar el contacto en el servidor no desmonta el editor', async () => {
  const initial = snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana' })],
  });
  const fake = await renderApp(initial);
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre') as HTMLInputElement;
  fireEvent.change(name, { target: { value: 'Borrador' } });

  act(() => {
    fake.emitSnapshot(
      snapshot({
        books: [book({ visible: false })],
        contacts: [contact('book1', 'c1', { givenName: 'Ana' })],
      }),
    );
  });
  await act(async () => {});
  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, 'Borrador');

  act(() => {
    fake.emitSnapshot(snapshot({ contacts: [] }));
  });
  await act(async () => {});
  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, 'Borrador');
});

test('4: si la subida cambia el remoteId, el editor sigue el id nuevo sin perder el borrador', async () => {
  const initial = snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana' })],
  });
  const fake = await renderApp(initial);
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre');
  fireEvent.change(name, { target: { value: 'Borrador' } });

  act(() => {
    fake.emitSnapshot(snapshot({ contacts: [contact('book1', 'c2', { givenName: 'Ana' })] }));
  });
  await act(async () => {});
  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, 'Borrador');
  fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(fake.updateCalls.length, 1));
  assert.equal(fake.updateCalls[0]!.remoteId, 'c2');
  assert.equal(fake.updateCalls[0]!.fields.givenName, 'Borrador');
});

test('4: tras crear un contacto, la selección sigue el remoteId nuevo al subir el alta', async () => {
  const fake = await renderApp(snapshot({ contacts: [] }));
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo contacto (Ctrl+N)' }));
  const name = screen.getByLabelText('Nombre');
  fireEvent.change(name, { target: { value: 'Nueva' } });
  fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(fake.createCalls.length, 1));
  const created = fake.current().contacts[0]!;
  assert.equal(created.remoteId, 'new-1');
  assert.ok(screen.getByRole('heading', { level: 2, name: 'Nueva' }));

  act(() => {
    fake.emitSnapshot({ ...fake.current(), contacts: [contact('book1', 'server-1', { givenName: 'Nueva' })] });
  });
  await act(async () => {});
  assert.ok(screen.getByRole('heading', { level: 2, name: 'Nueva' }));
  assert.equal(screen.queryByText('Elige un contacto.'), null);
});

// 5. Preguntar antes de descartar cambios al pedir otro contacto o uno nuevo.
test('5: Nuevo durante una edición con cambios pregunta antes de descartar', async () => {
  const fake = await renderApp(
    snapshot({
      contacts: [contact('book1', 'c1', { givenName: 'Ana' })],
    }),
  );
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre') as HTMLInputElement;
  fireEvent.change(name, { target: { value: 'Borrador' } });

  fireEvent.click(screen.getByRole('button', { name: 'Nuevo contacto (Ctrl+N)' }));
  const dialog = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, 'Borrador');

  act(() => {
    fake.emitCommand('new-contact');
  });
  const second = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.click(within(second).getByRole('button', { name: 'Descartar' }));
  await waitFor(() => assert.ok(screen.getByRole('form', { name: 'Nuevo contacto' })));
  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, '');
});

test('5: elegir otra ficha durante una edición con cambios pregunta antes de descartar', async () => {
  await renderApp(
    snapshot({
      contacts: [
        contact('book1', 'c1', { givenName: 'Ana' }),
        contact('book1', 'c2', { givenName: 'Bea' }),
      ],
    }),
  );
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre') as HTMLInputElement;
  fireEvent.change(name, { target: { value: 'Borrador' } });

  fireEvent.click(screen.getByRole('option', { name: /Bea/ }));
  const dialog = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  assert.equal((screen.getByLabelText('Nombre') as HTMLInputElement).value, 'Borrador');

  fireEvent.click(screen.getByRole('option', { name: /Bea/ }));
  const second = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.click(within(second).getByRole('button', { name: 'Descartar' }));
  await waitFor(() => assert.ok(screen.getByRole('heading', { level: 2, name: 'Bea' })));
  assert.equal(screen.queryByLabelText('Nombre'), null);
});

// 6. Tipos permitidos y por defecto según libreta y campo.
test('6: en Graph una web nace de trabajo y una dirección no ofrece mobile', () => {
  const graph = book({ id: 'graph', capabilities: graphCaps() });
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[graph]}
      accounts={[account()]}
      initialBookId="graph"
      onSave={async () => {}}
      onCancel={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Añadir web' }));
  const webKind = screen.getByLabelText('Etiqueta de Web 1') as HTMLSelectElement;
  assert.equal(webKind.value, 'work');
  assert.deepEqual([...webKind.options].map((option) => option.value), ['work']);

  fireEvent.click(screen.getByRole('button', { name: 'Añadir dirección' }));
  const addressKind = screen.getByLabelText('Tipo de dirección 1') as HTMLSelectElement;
  assert.ok(![...addressKind.options].some((option) => option.value === 'mobile'));
  assert.ok(['home', 'work', 'other'].includes(addressKind.value));
});

// 7. Escape del diálogo no burbujea y el foco entra en el formulario.
test('7: Escape en «¿Descartar?» cierra el diálogo sin reabrirlo', async () => {
  await renderApp(snapshot({ contacts: [contact('book1', 'c1', { givenName: 'Ana' })] }));
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  const name = screen.getByLabelText('Nombre');
  fireEvent.change(name, { target: { value: 'Borrador' } });
  fireEvent.keyDown(name, { key: 'Escape' });
  const dialog = await screen.findByRole('dialog', { name: '¿Descartar cambios?' });
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: '¿Descartar cambios?' }), null));
  assert.ok(screen.getByLabelText('Nombre'));
});

test('7: tras F2 y Ctrl+N el foco entra en el primer campo del formulario', async () => {
  await renderApp(snapshot({ contacts: [contact('book1', 'c1', { givenName: 'Ana' })] }));
  fireEvent.click(screen.getByRole('option', { name: /Ana/ }));
  fireEvent.keyDown(window, { key: 'F2' });
  const name = await screen.findByLabelText('Nombre');
  await waitFor(() => assert.equal(document.activeElement, name));
  fireEvent.keyDown(name, { key: 'Escape' });
  await waitFor(() => assert.equal(screen.queryByLabelText('Nombre'), null));

  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  const bookField = await screen.findByLabelText('Libreta');
  await waitFor(() => assert.equal(document.activeElement, bookField));
});

// 8. Validar el cumpleaños antes de guardar.
test('8: con solo el día no se guarda y se muestra un mensaje', async () => {
  const full = book({ id: 'full', capabilities: carddavCaps() });
  let saves = 0;
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[full]}
      accounts={[account()]}
      initialBookId="full"
      onSave={async () => {
        saves += 1;
      }}
      onCancel={() => {}}
    />,
  );
  const day = screen.getByLabelText('Día');
  fireEvent.change(day, { target: { value: '15' } });
  fireEvent.keyDown(day, { key: 'Enter', ctrlKey: true });
  await act(async () => {});
  assert.equal(saves, 0);
  assert.match(screen.getByRole('alert').textContent ?? '', /día y mes/i);
});

test('8: en Graph no se guarda un cumpleaños sin año; con año o en CardDAV sin año sí', async () => {
  const graph = book({ id: 'graph', capabilities: graphCaps() });
  let graphSaves = 0;
  const graphRender = render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[graph]}
      accounts={[account()]}
      initialBookId="graph"
      onSave={async () => {
        graphSaves += 1;
      }}
      onCancel={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Día'), { target: { value: '15' } });
  fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '6' } });
  fireEvent.keyDown(screen.getByLabelText('Día'), { key: 'Enter', ctrlKey: true });
  await act(async () => {});
  assert.equal(graphSaves, 0);
  assert.match(screen.getByRole('alert').textContent ?? '', /año/i);

  fireEvent.change(screen.getByLabelText('Año'), { target: { value: '2000' } });
  fireEvent.keyDown(screen.getByLabelText('Día'), { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(graphSaves, 1));
  graphRender.unmount();

  const dav = book({ id: 'dav', capabilities: carddavCaps() });
  let davSaves = 0;
  render(
    <ContactEditor
      mode="new"
      contact={null}
      books={[dav]}
      accounts={[account()]}
      initialBookId="dav"
      onSave={async () => {
        davSaves += 1;
      }}
      onCancel={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Día'), { target: { value: '15' } });
  fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '6' } });
  fireEvent.keyDown(screen.getByLabelText('Día'), { key: 'Enter', ctrlKey: true });
  await waitFor(() => assert.equal(davSaves, 1));
});

// 9. Google sin cuentas permite corregir el ID y poner el secreto.
test('9: con ID configurado se puede corregir el ID y poner el secreto de Google', async () => {
  const fake = await renderNoAccounts({ googleClientId: 'malo' });
  clickProvider('Google');
  const idInput = (await screen.findByLabelText('ID de cliente')) as HTMLInputElement;
  assert.equal(idInput.value, 'malo');
  const secret = screen.getByLabelText('Secreto de cliente de Google');
  fireEvent.change(idInput, { target: { value: 'bueno' } });
  fireEvent.change(secret, { target: { value: 'secreto' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar ID de cliente' }));
  await waitFor(() => assert.equal(fake.settingsCalls.length, 1));
  assert.deepEqual(fake.settingsCalls[0], { googleClientId: 'bueno', googleClientSecret: 'secreto' });
});

test('9: sin ID de cliente el formulario de Google ofrece también el secreto', async () => {
  const fake = await renderNoAccounts();
  clickProvider('Google');
  const idInput = await screen.findByLabelText('ID de cliente');
  const secret = screen.getByLabelText('Secreto de cliente de Google');
  fireEvent.change(idInput, { target: { value: 'nuevo' } });
  fireEvent.change(secret, { target: { value: 'secreto' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar ID de cliente' }));
  await waitFor(() => assert.equal(fake.settingsCalls.length, 1));
  assert.deepEqual(fake.settingsCalls[0], { googleClientId: 'nuevo', googleClientSecret: 'secreto' });
});

// 10. El tema también corre en la bienvenida.
test('10: la bienvenida sin cuentas aplica el tema', async () => {
  await renderNoAccounts();
  assert.ok(
    document.documentElement.classList.contains('theme-dark')
      || document.documentElement.classList.contains('theme-light'),
  );
});

// 11. Quitar cuenta con confirmación y descartar pending.failed.
test('11: quitar una cuenta pide confirmación y explica qué se pierde', async () => {
  const fake = await renderApp(snapshot());
  fireEvent.click(screen.getByRole('button', { name: 'Quitar cuenta yo@example.com' }));
  const dialog = await screen.findByRole('dialog', { name: 'Quitar cuenta' });
  assert.match(dialog.textContent ?? '', /yo@example\.com/);
  assert.match(dialog.textContent ?? '', /copia local/i);
  assert.match(dialog.textContent ?? '', /No se borra nada del servicio/i);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar cuenta' }));
  await waitFor(() => assert.deepEqual(fake.removeAccountCalls, ['acc1']));
});

test('11: un cambio que no se pudo subir abre su ficha y no borra el contacto', async () => {
  const fake = await renderApp(
    snapshot({
      contacts: [
        contact('book1', 'c1', { givenName: 'Ana' }, { pending: { state: 'failed', message: 'No se pudo subir.' } }),
      ],
    }),
  );
  assert.equal(screen.queryByRole('button', { name: 'Descartar' }), null);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  await screen.findByRole('button', { name: 'Editar' });
  assert.equal(fake.removeCalls.length, 0);
});

// 12. En un alta no se dice «Se conserva sin cambios» de lo que se recorta.
test('12: en un alta no aparece la sección de valores conservados al cambiar a una libreta limitada', () => {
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
  assert.equal(screen.queryByText('Se conserva sin cambios'), null);
});

// 13. Menores.
test('13: «Copiado» no pasa a otra ficha', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => {} },
  });
  try {
    const contacts = [
      contact('book1', 'c1', {
        givenName: 'Ana',
        emails: [{ value: 'ana@example.com', kind: 'work', label: null }],
      }),
      contact('book1', 'c2', {
        givenName: 'Bea',
        emails: [{ value: 'bea@example.com', kind: 'work', label: null }],
      }),
    ];
    const fake = makeApi(snapshot({ contacts }));
    const entries = buildEntries(contacts, [book()], [account()], 'given');
    const ana = entries.find((entry) => entry.name === 'Ana')!;
    const bea = entries.find((entry) => entry.name === 'Bea')!;
    const props = { api: fake.api, onEdit: () => {}, onDelete: () => {}, onBack: () => {} };
    const { rerender } = render(<ContactCard {...props} entry={ana} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar ana@example.com' }));
    assert.ok(await screen.findByText('Copiado.'));
    rerender(<ContactCard {...props} entry={bea} />);
    await waitFor(() => assert.equal(screen.queryByText('Copiado.'), null));
  } finally {
    if (original === undefined) delete (navigator as unknown as Record<string, unknown>)['clipboard'];
    else Object.defineProperty(navigator, 'clipboard', original);
  }
});

test('13: cancelar un permiso y reintentarlo no mezcla las respuestas', async () => {
  const fake = await renderNoAccounts({ googleClientId: 'cliente-propio' });
  clickProvider('Google');
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar en el navegador' }));
  await screen.findByText('Termina en el navegador');
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => assert.equal(fake.cancelOAuthCount(), 1));
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar en el navegador' }));
  await waitFor(() => assert.equal(fake.oauthCalls.length, 2));
  assert.ok(await screen.findByText('Termina en el navegador'));

  fake.finishOAuth();
  await act(async () => {});
  assert.ok(screen.getByText('Termina en el navegador'));

  fake.finishOAuth();
  await act(async () => {});
  assert.equal(screen.queryByText('Termina en el navegador'), null);
});

test('13: Ajustes no lanza dos importaciones seguidas', async () => {
  const fake = await renderApp(snapshot());
  fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
  const importButton = await screen.findByRole('button', { name: 'Importar .vcf' });
  fireEvent.click(importButton);
  fireEvent.click(importButton);
  await act(async () => {});
  assert.equal(fake.importCalls.length, 1);
});

test('13: los errores de Ajustes se ven dentro del modal', async () => {
  const fake = await renderApp(snapshot());
  fake.api.updateSettings = async () => {
    throw new Error('No se pudo guardar el ajuste.');
  };
  fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
  const dialog = await screen.findByRole('dialog', { name: 'Ajustes' });
  const input = within(dialog).getByLabelText('ID de cliente de Google');
  fireEvent.change(input, { target: { value: 'otro' } });
  fireEvent.blur(input);
  assert.ok(await within(dialog).findByText('No se pudo guardar el ajuste.'));
});

test('13: el lateral cerrado en pantalla estrecha no es enfocable', async () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width: 899px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  try {
    await renderApp(snapshot());
    const sidebar = document.querySelector('.contacts-sidebar');
    assert.ok(sidebar !== null);
    await waitFor(() => assert.equal(sidebar.hasAttribute('inert'), true));
    fireEvent.click(screen.getByRole('button', { name: 'Menú' }));
    await waitFor(() => assert.equal(sidebar.hasAttribute('inert'), false));
  } finally {
    window.matchMedia = original;
  }
});
