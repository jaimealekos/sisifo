// Pruebas del diálogo de importación de un .ics abierto desde Windows.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { OpenTargetPreview } from '../../src/platform.ts';
import { App } from '../../src/App.tsx';
import { NOW, TZ, at, calendar, makeApi, snapshot, type FakeApi } from './support.ts';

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

const PREVIEW: OpenTargetPreview = {
  path: 'C:/tmp/agenda.ics',
  filename: 'agenda.ics',
  events: [
    {
      uid: 'u-nueva@example.com',
      title: 'Revisión',
      start: at(2026, 10, 15, 10),
      end: at(2026, 10, 15, 11),
      allDay: false,
      recurring: false,
      duplicate: false,
    },
    {
      uid: 'u-repetida@example.com',
      title: 'Cena',
      start: at(2026, 10, 16, 21),
      end: at(2026, 10, 16, 22),
      allDay: false,
      recurring: true,
      duplicate: true,
    },
  ],
};

test('open-target enseña los eventos y solo calendarios editables; importa solo al confirmar', async () => {
  const fake = setup({
    snapshot: snapshot({
      calendars: [
        calendar({ id: 'trabajo', name: 'Trabajo' }),
        calendar({ id: 'compartido', name: 'Compartido', readOnly: true }),
      ],
    }),
    occurrences: [],
  });
  render(<App />);
  assert.ok(await screen.findByText('Trabajo'));
  await waitFor(() => assert.equal(fake.rendererReadyCalls, 1));

  fake.emitCommand({ type: 'open-target', preview: PREVIEW });

  const dialog = await screen.findByRole('dialog', { name: 'Importar eventos' });
  assert.ok(within(dialog).getByText('Revisión'));
  assert.ok(within(dialog).getByText('Cena'));
  assert.ok(within(dialog).getByText('Ya está en Memento'));
  assert.ok(within(dialog).getByText(/agenda\.ics/));

  const select = within(dialog).getByLabelText('Calendario') as HTMLSelectElement;
  assert.equal(select.value, 'trabajo');
  assert.deepEqual([...select.options].map((option) => option.textContent), ['Trabajo']);
  assert.equal(fake.importTargetCalls.length, 0);

  fireEvent.click(within(dialog).getByRole('button', { name: 'Importar' }));
  await waitFor(() => assert.equal(fake.importTargetCalls.length, 1));
  assert.deepEqual(fake.importTargetCalls[0], {
    calendarId: 'trabajo',
    filePath: 'C:/tmp/agenda.ics',
    skipUids: ['u-repetida@example.com'],
  });
  await waitFor(() => assert.equal(fake.openTargetDoneCalls, 1));
  assert.ok(await screen.findByText('1 evento importado.'));
  assert.equal(screen.queryByRole('dialog', { name: 'Importar eventos' }), null);
});

test('open-target: Escape cierra sin importar y avisa de que se ha cerrado', async () => {
  const fake = setup({ snapshot: snapshot(), occurrences: [] });
  render(<App />);
  assert.ok(await screen.findByText('Trabajo'));

  fake.emitCommand({ type: 'open-target', preview: PREVIEW });
  const dialog = await screen.findByRole('dialog', { name: 'Importar eventos' });
  fireEvent.keyDown(dialog, { key: 'Escape' });

  await waitFor(() => assert.equal(fake.openTargetDoneCalls, 1));
  assert.equal(fake.importTargetCalls.length, 0);
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Importar eventos' }), null));
});

test('open-target sin calendarios editables lo dice y no deja importar', async () => {
  const fake = setup({
    snapshot: snapshot({ calendars: [calendar({ readOnly: true, name: 'Festivos' })] }),
    occurrences: [],
  });
  render(<App />);
  assert.ok(await screen.findByText('Festivos'));

  fake.emitCommand({ type: 'open-target', preview: PREVIEW });
  const dialog = await screen.findByRole('dialog', { name: 'Importar eventos' });
  assert.ok(within(dialog).getByText('No hay ningún calendario donde importar.'));
  assert.equal((within(dialog).getByRole('button', { name: 'Importar' }) as HTMLButtonElement).disabled, true);
});

test('open-target no se cierra con la importación en curso', async () => {
  const fake = setup({ snapshot: snapshot({ calendars: [calendar({ id: 'trabajo', name: 'Trabajo' })] }), occurrences: [] });
  let finish!: (count: number) => void;
  fake.api.importTarget = () => new Promise<number>((resolve) => (finish = resolve));
  render(<App />);
  await waitFor(() => assert.equal(fake.rendererReadyCalls, 1));
  fake.emitCommand({ type: 'open-target', preview: PREVIEW });
  const dialog = await screen.findByRole('dialog', { name: 'Importar eventos' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Importar' }));
  const cancel = within(dialog).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement;
  await waitFor(() => assert.equal(cancel.disabled, true));
  fireEvent.keyDown(dialog, { key: 'Escape' });
  assert.equal(fake.openTargetDoneCalls, 0);
  assert.ok(screen.getByRole('dialog', { name: 'Importar eventos' }));

  finish(1);
  await waitFor(() => assert.equal(fake.openTargetDoneCalls, 1));
});
