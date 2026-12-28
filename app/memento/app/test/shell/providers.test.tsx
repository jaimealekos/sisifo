// Pruebas de calendar-providers en la interfaz.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AppSnapshot } from '@memento/core';
import { App } from '../../src/App.tsx';
import { ConflictNotice } from '../../src/shell/ConflictNotice.tsx';
import { PasswordPrompt } from '../../src/shell/PasswordPrompt.tsx';
import {
  NOW,
  account,
  conflict,
  discovered,
  makeApi,
  snapshot,
  type FakeApi,
} from './support.ts';

const REAL_NOW = Date.now;

afterEach(() => {
  cleanup();
  Date.now = REAL_NOW;
  document.body.className = '';
  document.getElementById('memento-calendars')?.remove();
  document.getElementById('codice-theme')?.remove();
  window.memento = undefined as unknown as typeof window.memento;
});

function setup(options: Parameters<typeof makeApi>[0]): FakeApi {
  Date.now = () => NOW;
  const fake = makeApi(options);
  window.memento = fake.api;
  return fake;
}

function firstRunSnapshot(): AppSnapshot {
  return snapshot({ accounts: [], calendars: [], needsPassword: [] });
}

test('criterio 6: FirstRun muestra los campos de cada proveedor y Google sin ID ofrece «Solo ver»', async () => {
  setup({ snapshot: firstRunSnapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  assert.ok(screen.getByText('Elige dónde tienes tu calendario.'));

  fireEvent.click(screen.getByRole('button', { name: 'Google Calendar' }));
  assert.ok(screen.getByRole('button', { name: 'Solo ver' }));
  assert.ok(screen.getByRole('button', { name: 'Ver y editar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));

  fireEvent.click(screen.getByRole('button', { name: 'iCloud' }));
  assert.ok(screen.getByLabelText('Correo'));
  assert.ok(screen.getByLabelText('Contraseña'));
  assert.equal(screen.queryByLabelText('Servidor'), null);
  assert.match(screen.getByText(/Usa una contraseña de app/).textContent ?? '', /account\.apple\.com/);
  const helpLink = screen.getByRole('link', { name: 'Más información' });
  assert.equal(helpLink.getAttribute('href'), 'https://account.apple.com');
  assert.equal(helpLink.getAttribute('target'), '_blank');
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));

  fireEvent.click(screen.getByRole('button', { name: 'Nextcloud' }));
  assert.ok(screen.getByLabelText('Usuario'));
  assert.ok(screen.getByLabelText('Contraseña'));
  assert.ok(screen.getByLabelText('Servidor'));
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));

  fireEvent.click(screen.getByRole('button', { name: 'Zoho Calendar' }));
  assert.ok(screen.getByLabelText('Correo'));
  assert.equal(screen.queryByLabelText('Servidor'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Servidor' }));
  assert.ok(screen.getByLabelText('Servidor'));
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));

  fireEvent.click(screen.getByRole('button', { name: 'Fastmail' }));
  assert.ok(screen.getByLabelText('Correo'));
  assert.ok(screen.getByLabelText('Contraseña'));
  assert.equal(screen.queryByLabelText('Servidor'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));

  fireEvent.click(screen.getByRole('button', { name: 'Otro servidor CalDAV' }));
  assert.ok(screen.getByLabelText('Usuario'));
  assert.ok(screen.getByLabelText('Contraseña'));
  assert.ok(screen.getByLabelText('Servidor'));
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));

  fireEvent.click(screen.getByRole('button', { name: 'Solo ver un calendario (.ics)' }));
  assert.ok(screen.getByLabelText('Dirección'));
  assert.ok(screen.getByLabelText('Nombre'));
});

test('el botón de mostrar contraseña alterna el tipo del campo', async () => {
  setup({ snapshot: firstRunSnapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fireEvent.click(screen.getByRole('button', { name: 'iCloud' }));
  const password = screen.getByLabelText('Contraseña');
  assert.equal(password.getAttribute('type'), 'password');
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
  assert.equal(password.getAttribute('type'), 'text');
  assert.ok(screen.getByRole('button', { name: 'Ocultar contraseña' }));
});

test('FirstRun: una búsqueda vacía en iCloud muestra el mensaje de iCloud, no el de Zoho ni «Servidor»', async () => {
  const fake = setup({
    snapshot: firstRunSnapshot(),
    occurrences: [],
    discoverCalDav: async () => [],
  });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fireEvent.click(screen.getByRole('button', { name: 'iCloud' }));
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'ana@icloud.com' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'p' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar calendarios' }));

  const message = await screen.findByText(/No se encontraron calendarios en iCloud/);
  assert.doesNotMatch(message.textContent ?? '', /Zoho|Servidor/);
  assert.equal(fake.discoverCalls.length, 1);
});

test('FirstRun: Google sin ID valida la dirección .ics antes de suscribir', async () => {
  const fake = setup({ snapshot: firstRunSnapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fireEvent.click(screen.getByRole('button', { name: 'Google Calendar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Solo ver' }));
  fireEvent.change(screen.getByLabelText('Dirección secreta en formato iCal'), {
    target: { value: 'ftp://calendar.google.com/x.ics' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Añadir calendario' }));

  assert.ok(await screen.findByText(/Debe empezar por https:\/\/ o webcal:\/\//));
  assert.equal(fake.icsCalls.length, 0);
});

test('FirstRun: tras buscar, los calendarios llegan marcados y añade los elegidos', async () => {
  const list = [
    discovered({ url: 'https://caldav.icloud.com/1/', name: 'Uno' }),
    discovered({ url: 'https://caldav.icloud.com/2/', name: 'Dos' }),
  ];
  const fake = setup({
    snapshot: firstRunSnapshot(),
    occurrences: [],
    discoverCalDav: async () => list,
  });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fireEvent.click(screen.getByRole('button', { name: 'iCloud' }));
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'ana@icloud.com' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'app-pass' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar calendarios' }));

  assert.ok(await screen.findByRole('checkbox', { name: 'Uno' }));
  assert.equal((screen.getByRole('checkbox', { name: 'Uno' }) as HTMLInputElement).checked, true);
  assert.equal((screen.getByRole('checkbox', { name: 'Dos' }) as HTMLInputElement).checked, true);
  assert.equal(fake.discoverCalls[0]?.urls[0], 'https://caldav.icloud.com/');

  fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 calendarios' }));
  await waitFor(() => assert.equal(fake.addCalDavCalls.length, 1));
  assert.equal(fake.addCalDavCalls[0]?.username, 'ana@icloud.com');
  assert.deepEqual(fake.addCalDavCalls[0]?.calendars.map((calendar) => calendar.name), ['Uno', 'Dos']);
});

test('AddCalendar: los calendarios descubiertos llegan sin marcar y completa la dirección de Nextcloud', async () => {
  const list = [
    discovered({ url: 'https://nube.ejemplo.com/remote.php/dav/a/', name: 'Uno' }),
    discovered({ url: 'https://nube.ejemplo.com/remote.php/dav/b/', name: 'Dos' }),
  ];
  const fake = setup({
    snapshot: snapshot(),
    occurrences: [],
    discoverCalDav: async () => list,
  });
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Añadir calendario' }));
  const dialog = await screen.findByRole('dialog', { name: 'Añadir calendario' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nextcloud' }));
  fireEvent.change(within(dialog).getByLabelText('Servidor'), { target: { value: 'nube.ejemplo.com' } });
  fireEvent.change(within(dialog).getByLabelText('Usuario'), { target: { value: 'ana' } });
  fireEvent.change(within(dialog).getByLabelText('Contraseña'), { target: { value: 'p' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Buscar calendarios' }));

  assert.ok(await within(dialog).findByRole('checkbox', { name: 'Uno' }));
  assert.equal((within(dialog).getByRole('checkbox', { name: 'Uno' }) as HTMLInputElement).checked, false);
  assert.equal((within(dialog).getByRole('checkbox', { name: 'Dos' }) as HTMLInputElement).checked, false);
  assert.equal(fake.discoverCalls[0]?.urls[0], 'https://nube.ejemplo.com/remote.php/dav/');
});

test('AddCalendar: una búsqueda vacía muestra el mensaje del proveedor sin hablar de Zoho', async () => {
  setup({ snapshot: snapshot(), occurrences: [], discoverCalDav: async () => [] });
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Añadir calendario' }));
  const dialog = await screen.findByRole('dialog', { name: 'Añadir calendario' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nextcloud' }));
  fireEvent.change(within(dialog).getByLabelText('Servidor'), { target: { value: 'nube.ejemplo.com' } });
  fireEvent.change(within(dialog).getByLabelText('Usuario'), { target: { value: 'ana' } });
  fireEvent.change(within(dialog).getByLabelText('Contraseña'), { target: { value: 'p' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Buscar calendarios' }));

  assert.ok(await within(dialog).findByText(/No se encontraron calendarios en Nextcloud/));
  assert.doesNotMatch(dialog.textContent ?? '', /Zoho/);
});

test('FirstRun: Google sin ID «Solo ver» suscribe la dirección iCal', async () => {
  const fake = setup({ snapshot: firstRunSnapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fireEvent.click(screen.getByRole('button', { name: 'Google Calendar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Solo ver' }));
  fireEvent.change(screen.getByLabelText('Dirección secreta en formato iCal'), {
    target: { value: 'https://calendar.google.com/calendar/ical/x/basic.ics' },
  });
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Personal' } });
  fireEvent.click(screen.getByRole('button', { name: 'Añadir calendario' }));

  await waitFor(() => assert.equal(fake.icsCalls.length, 1));
  assert.deepEqual(fake.icsCalls[0], {
    url: 'https://calendar.google.com/calendar/ical/x/basic.ics',
    name: 'Personal',
  });
});

test('FirstRun: «Ver y editar» de Google abre Ajustes', async () => {
  setup({ snapshot: firstRunSnapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fireEvent.click(screen.getByRole('button', { name: 'Google Calendar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ver y editar' }));
  assert.ok(await screen.findByRole('dialog', { name: 'Ajustes' }));
});

test('onCommand add-calendar abre el Modal si no es primer arranque', async () => {
  const fake = setup({ snapshot: snapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByText('Trabajo'));
  fake.emitCommand('add-calendar');
  assert.ok(await screen.findByRole('dialog', { name: 'Añadir calendario' }));
});

test('onCommand add-calendar no abre el Modal encima de FirstRun', async () => {
  const fake = setup({ snapshot: firstRunSnapshot(), occurrences: [] });
  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
  fake.emitCommand('add-calendar');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(screen.queryByRole('dialog', { name: 'Añadir calendario' }), null);
});

test('onCommand add-calendar llegado antes de cargar los datos se atiende al cargar', async () => {
  let resolveSnapshot!: (value: AppSnapshot) => void;
  const pending = new Promise<AppSnapshot>((resolve) => {
    resolveSnapshot = resolve;
  });
  const fake = setup({
    snapshot: snapshot(),
    getSnapshot: () => pending,
    occurrences: [],
  });
  render(<App />);

  fake.emitCommand('add-calendar');
  assert.equal(screen.queryByRole('dialog', { name: 'Añadir calendario' }), null);
  resolveSnapshot(snapshot());
  assert.ok(await screen.findByRole('dialog', { name: 'Añadir calendario' }));
});

test('PasswordPrompt y ConflictNotice hablan del servidor, no de Zoho', () => {
  render(
    <>
      <PasswordPrompt
        account={account()}
        missing={false}
        onSubmit={() => {}}
        onCancel={() => {}}
      />
      <ConflictNotice
        conflicts={[conflict()]}
        onReapply={() => {}}
        onDismiss={() => {}}
        onClose={() => {}}
      />
    </>,
  );
  assert.match(screen.getByText(/ha rechazado la contraseña guardada/).textContent ?? '', /El servidor/);
  assert.match(screen.getByText(/se modificó en este equipo/).textContent ?? '', /el servidor/);
  assert.equal((document.body.textContent ?? '').includes('Zoho'), false);
});
