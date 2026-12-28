// Pruebas de las correcciones de ui-shell (app/FIX-UISHELL.md).
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Occurrence } from '@memento/core';
import { App } from '../../src/App.tsx';
import {
  NOW,
  at,
  account,
  calendar,
  conflict,
  discovered,
  draft,
  makeApi,
  occurrence,
  settings,
  snapshot,
  syncStatus,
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

/** Suelta un fichero sin depender de `DataTransfer` del DOM. */
function dropFile(target: EventTarget, file: File): void {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } });
  target.dispatchEvent(event);
}

test('descarta las ocurrencias que llegan fuera de orden', async () => {
  const resolvers: Array<(list: Occurrence[]) => void> = [];
  setup({
    snapshot: snapshot(),
    occurrences: () =>
      new Promise<Occurrence[]>((resolve) => {
        resolvers.push(resolve);
      }),
  });

  render(<App />);
  assert.ok(await screen.findByLabelText('Vista mes'));
  await waitFor(() => assert.equal(resolvers.length, 1));

  fireEvent.keyDown(document, { key: '2' });
  await waitFor(() => assert.ok(resolvers.length >= 2));

  const weekEvent = occurrence({ key: 'w', title: 'SoloSemana', start: at(2026, 10, 9, 9), end: at(2026, 10, 9, 10) });
  const monthEvent = occurrence({ key: 'm', title: 'SoloMes', start: at(2026, 10, 20, 9), end: at(2026, 10, 20, 10) });

  resolvers[resolvers.length - 1]!([weekEvent]);
  assert.ok(await screen.findByText('SoloSemana'));

  resolvers[0]!([monthEvent]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(screen.queryByText('SoloMes'), null);
});

test('editar una serie abre ScopeDialog y aplica el modo elegido', async () => {
  const serie = occurrence({
    key: 'serie',
    title: 'Serie',
    href: 'serie.ics',
    recurrenceId: '20261014T080000Z',
    isRecurring: true,
    start: at(2026, 10, 14, 10),
    end: at(2026, 10, 14, 11),
  });
  const fake = setup({ snapshot: snapshot(), occurrences: [serie], draft: draft({ title: 'Serie', start: serie.start, end: serie.end }) });

  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /Serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));

  assert.ok(await screen.findByRole('dialog', { name: 'Editar evento' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  assert.ok(await screen.findByRole('alertdialog', { name: 'Este evento se repite' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

  await waitFor(() => assert.equal(fake.updateCalls.length, 1));
  assert.equal(fake.updateCalls[0]?.mode, 'single');
});

test('borrar una serie abre ScopeDialog y aplica el modo elegido', async () => {
  const serie = occurrence({
    key: 'serie',
    title: 'Serie',
    href: 'serie.ics',
    recurrenceId: '20261014T080000Z',
    isRecurring: true,
    start: at(2026, 10, 14, 10),
    end: at(2026, 10, 14, 11),
  });
  const fake = setup({ snapshot: snapshot(), occurrences: [serie], draft: draft() });

  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /Serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Eliminar/ }));

  assert.ok(await screen.findByRole('alertdialog', { name: 'Este evento se repite' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));

  await waitFor(() => assert.equal(fake.deleteCalls.length, 1));
  assert.equal(fake.deleteCalls[0]?.mode, 'single');
});

test('los atajos de una tecla respetan los modificadores y Re/Av Pág cambian de periodo', async () => {
  const fake = setup({ snapshot: snapshot(), occurrences: [] });

  render(<App />);
  assert.ok(await screen.findByLabelText('Vista mes'));
  const before = fake.occurrenceCalls.length;

  fireEvent.keyDown(document, { key: 'ArrowRight', ctrlKey: true });
  fireEvent.keyDown(document, { key: '2', ctrlKey: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.occurrenceCalls.length, before);

  fireEvent.keyDown(document, { key: 'PageDown' });
  assert.ok(await screen.findByLabelText(/Noviembre de 2026/));

  fireEvent.keyDown(document, { key: 'PageUp' });
  assert.ok(await screen.findByLabelText(/Octubre de 2026/));
});

test('soltar un .ics usa pathForFile y no duplica la importación', async () => {
  const fake = setup({
    snapshot: snapshot({ calendars: [calendar()] }),
    occurrences: [],
    pathForFile: (file) => `C:/tmp/${file.name}`,
  });

  render(<App />);
  assert.ok(await screen.findByText('Trabajo'));

  const file = new File(['x'], 'agenda.ics', { type: 'text/calendar' });
  const row = document.querySelector('.cal-row');
  assert.ok(row !== null);
  dropFile(row, file);

  await waitFor(() => assert.equal(fake.importIcsCalls.length, 1));
  assert.deepEqual(fake.importIcsCalls[0], { calendarId: 'trabajo', filePath: 'C:/tmp/agenda.ics' });

  dropFile(window, file);
  await waitFor(() => assert.equal(fake.importIcsCalls.length, 2));
  assert.deepEqual(fake.importIcsCalls[1], { calendarId: 'trabajo', filePath: 'C:/tmp/agenda.ics' });
});

test('el intervalo de sincronización se valida entre 1 y 120', async () => {
  const fake = setup({ snapshot: snapshot(), occurrences: [] });

  render(<App />);
  assert.ok(await screen.findByLabelText('Vista mes'));
  fireEvent.keyDown(document, { key: ',', ctrlKey: true });
  assert.ok(await screen.findByRole('dialog', { name: 'Ajustes' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Sincronización' }));

  const input = screen.getByLabelText('Intervalo');
  fireEvent.change(input, { target: { value: '0' } });
  fireEvent.blur(input);
  assert.ok(await screen.findByText('Escribe un número entre 1 y 120.'));
  assert.equal(fake.updateSettingsCalls.filter((patch) => 'syncIntervalMinutes' in patch).length, 0);

  fireEvent.change(input, { target: { value: '120' } });
  fireEvent.blur(input);
  await waitFor(() => assert.deepEqual(fake.updateSettingsCalls.at(-1), { syncIntervalMinutes: 120 }));
});

test('el diálogo de needsPassword llama a setAccountPassword', async () => {
  const fake = setup({ snapshot: snapshot({ needsPassword: ['a'] }), occurrences: [] });

  render(<App />);
  const dialog = await screen.findByRole('dialog', { name: /Entra en/ });
  fireEvent.change(within(dialog).getByLabelText('Contraseña'), { target: { value: 'secreta' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Entrar' }));

  await waitFor(() => assert.deepEqual(fake.passwordCalls, [{ accountId: 'a', password: 'secreta' }]));
});

test('cancelar el diálogo de needsPassword lo descarta en esta sesión', async () => {
  const fake = setup({ snapshot: snapshot({ needsPassword: ['a'] }), occurrences: [] });

  render(<App />);
  const dialog = await screen.findByRole('dialog', { name: /Entra en/ });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: /Entra en/ }), null));

  fake.emit(snapshot({ needsPassword: ['a'] }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(screen.queryByRole('dialog', { name: /Entra en/ }), null);
});

test('los conflictos se reaplican o se descartan', async () => {
  const fake = setup({
    snapshot: snapshot({ sync: syncStatus({ conflicts: [conflict({ id: 'c1' })] }) }),
    occurrences: [],
  });

  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Resolver' }));
  assert.ok(await screen.findByRole('dialog', { name: 'Este evento cambió en dos sitios' }));

  fireEvent.click(screen.getByRole('button', { name: 'Reaplicar mi cambio' }));
  fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

  await waitFor(() => assert.deepEqual(fake.reapplyCalls, ['c1']));
  assert.deepEqual(fake.dismissCalls, ['c1']);
});

test('onCommand atiende sync, today, new-event y open-event', async () => {
  const recordatorio = occurrence({
    key: 'rec',
    title: 'Recordatorio',
    href: 'r.ics',
    start: at(2026, 10, 20, 9),
    end: at(2026, 10, 20, 10),
  });
  const fake = setup({ snapshot: snapshot(), occurrences: [recordatorio] });

  render(<App />);
  assert.ok(await screen.findByLabelText('Vista mes'));
  await waitFor(() => assert.ok(fake.occurrenceCalls.length >= 1));

  fake.emitCommand('sync');
  await waitFor(() => assert.equal(fake.syncCount, 1));

  fireEvent.keyDown(document, { key: 'PageDown' });
  assert.ok(await screen.findByLabelText(/Noviembre de 2026/));
  fake.emitCommand('today');
  assert.ok(await screen.findByLabelText(/Octubre de 2026/));

  fake.emitCommand('new-event');
  assert.ok(await screen.findByRole('dialog', { name: 'Nuevo evento' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Nuevo evento' }), null));

  fake.emitCommand({ type: 'open-event', ref: { calendarId: 'trabajo', href: 'r.ics', recurrenceId: null } });
  assert.ok(await screen.findByRole('dialog', { name: 'Recordatorio' }));
  assert.ok(screen.getByLabelText(/Octubre de 2026/));
});

test('Google en AddCalendar espera la autorización, lista y añade', async () => {
  const googleList = [discovered({ url: 'https://google.example/uno/', name: 'Personal' })];
  let resolveAccount!: (list: typeof googleList) => void;
  const fake = setup({
    snapshot: snapshot({
      settings: settings({ googleClientId: 'id', googleClientSecret: 'secreto' }),
      accounts: [account(), account({ id: 'g1', kind: 'google', label: 'me@gmail.com', username: 'me@gmail.com' })],
      calendars: [calendar()],
    }),
    occurrences: [],
    addGoogleAccount: () => new Promise((resolve) => (resolveAccount = resolve)),
  });

  render(<App />);
  assert.ok(await screen.findByText('Trabajo'));
  fireEvent.click(screen.getByRole('button', { name: 'Añadir calendario' }));
  const dialog = await screen.findByRole('dialog', { name: 'Añadir calendario' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Google Calendar' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar en el navegador' }));
  assert.ok(await within(dialog).findByText('Esperando la autorización en el navegador…'));

  resolveAccount(googleList);
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Personal' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Añadir 1 calendario' }));

  await waitFor(() => assert.equal(fake.googleAddCalls.length, 1));
  assert.equal(fake.googleAddCalls[0]?.accountId, 'g1');
  assert.deepEqual(fake.googleAddCalls[0]?.calendars.map((entry) => entry.name), ['Personal']);
});

test('Google sin ID de cliente ofrece «Solo ver» y «Ver y editar» abre Ajustes', async () => {
  setup({ snapshot: snapshot({ settings: settings({ googleClientId: null }), calendars: [calendar()] }), occurrences: [] });

  render(<App />);
  assert.ok(await screen.findByText('Trabajo'));
  fireEvent.click(screen.getByRole('button', { name: 'Añadir calendario' }));
  const dialog = await screen.findByRole('dialog', { name: 'Añadir calendario' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Google Calendar' }));
  assert.ok(within(dialog).getByRole('button', { name: 'Solo ver' }));
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Ver y editar' }));

  assert.ok(await screen.findByRole('dialog', { name: 'Ajustes' }));
  assert.equal(screen.queryByRole('dialog', { name: 'Añadir calendario' }), null);
});
