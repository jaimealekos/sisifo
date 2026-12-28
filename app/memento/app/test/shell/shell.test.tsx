// Pruebas de ui-shell con un `window.memento` falso en memoria.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { startOfWeek } from '@memento/core';
import { App } from '../../src/App.tsx';
import {
  NOW,
  TZ,
  at,
  calendar,
  draft,
  makeApi,
  occurrence,
  snapshot,
  zohoCalendars,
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

test('criterio 1: pinta columna, mes y mini-mes; pulsar 2 pide la semana', async () => {
  const events = [
    occurrence({ key: 'a', title: 'Reunión', start: at(2026, 10, 9, 9), end: at(2026, 10, 9, 10) }),
    occurrence({ key: 'b', title: 'Comida', start: at(2026, 10, 14, 13), end: at(2026, 10, 14, 14) }),
  ];
  const fake = setup({ snapshot: snapshot({ calendars: zohoCalendars() }), occurrences: events });

  render(<App />);

  assert.ok(await screen.findByRole('navigation', { name: 'Calendarios' }));
  assert.ok(screen.getByLabelText('Vista mes'));
  assert.ok(screen.getByRole('grid', { name: /Mini calendario/ }));
  assert.equal(screen.getAllByRole('checkbox').length, 8);

  await waitFor(() => assert.ok(fake.occurrenceCalls.length >= 1));

  fireEvent.keyDown(document, { key: '2' });

  const weekStart = startOfWeek(NOW, TZ);
  await waitFor(() => assert.ok(fake.occurrenceCalls.some((range) => range.start === weekStart)));
});

test('criterio 2: mover una serie pregunta el alcance, «Solo este» mueve y Ctrl+Z deshace', async () => {
  const serie = occurrence({
    key: 'repetido',
    title: 'Reunión semanal',
    href: 'serie.ics',
    recurrenceId: '20261014T080000Z',
    isRecurring: true,
    start: at(2026, 10, 14, 10),
    end: at(2026, 10, 14, 11),
  });
  const fake = setup({ snapshot: snapshot(), occurrences: [serie], draft: draft() });

  render(<App />);

  const chip = await screen.findByRole('button', { name: /Reunión semanal/ });
  Object.defineProperty(chip, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 22) });

  fireEvent.pointerDown(chip, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 200, clientY: 0, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 200, clientY: 0, pointerId: 1 });

  assert.ok(await screen.findByRole('alertdialog', { name: 'Este evento se repite' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

  await waitFor(() => assert.equal(fake.moveCalls.length, 1));
  assert.equal(fake.moveCalls[0]?.mode, 'single');
  assert.deepEqual(fake.moveCalls[0]?.ref, { calendarId: 'trabajo', href: 'serie.ics', recurrenceId: '20261014T080000Z' });

  assert.ok(await screen.findByRole('button', { name: 'Deshacer' }));

  fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
  await waitFor(() => assert.equal(fake.undoCount, 1));
});

test('criterio 3: onSnapshot con un calendario nuevo repinta y pide ocurrencias otra vez', async () => {
  const base = snapshot({ calendars: [calendar()] });
  const fake = setup({ snapshot: base, occurrences: [] });

  render(<App />);
  assert.ok(await screen.findByText('Trabajo'));

  const before = fake.occurrenceCalls.length;
  fake.emit(snapshot({ calendars: [calendar(), calendar({ id: 'familia', name: 'Familia', color: '#14d962' })] }));

  assert.ok(await screen.findByText('Familia'));
  await waitFor(() => assert.ok(fake.occurrenceCalls.length > before));
});

test('criterio 4: el modo sigue prefers-color-scheme y Ajustes no ofrece selector', async () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  try {
    setup({ snapshot: snapshot(), occurrences: [] });

    render(<App />);
    assert.ok(await screen.findByLabelText('Vista mes'));

    await waitFor(() => assert.ok(document.body.classList.contains('theme-dark')));
    const style = document.getElementById('memento-calendars');
    assert.ok(style);
    assert.match(style.textContent ?? '', /body\.theme-dark/);

    fireEvent.keyDown(document, { key: ',', ctrlKey: true });
    assert.ok(await screen.findByRole('dialog', { name: 'Ajustes' }));
    assert.equal(screen.queryByRole('radiogroup', { name: 'Modo' }), null);
  } finally {
    window.matchMedia = original;
  }
});

test('criterio 5a: snapshot sin calendarios muestra el primer arranque', async () => {
  setup({ snapshot: snapshot({ accounts: [], calendars: [], needsPassword: [] }), occurrences: [] });

  render(<App />);

  assert.ok(await screen.findByRole('heading', { name: 'Tu agenda' }));
});

test('criterio 5b: snapshot con needsPassword muestra el diálogo de contraseña', async () => {
  setup({ snapshot: snapshot({ needsPassword: ['a'] }), occurrences: [] });

  render(<App />);

  assert.ok(await screen.findByRole('dialog', { name: /Entra en/ }));
});

test('criterio 6: un error de updateEvent se muestra en un aviso de error', async () => {
  const evento = occurrence({ key: 'evento', title: 'Revisión', start: at(2026, 10, 9, 17, 30), end: at(2026, 10, 9, 18, 30) });
  setup({
    snapshot: snapshot(),
    occurrences: [evento],
    draft: draft({ title: 'Revisión', start: evento.start, end: evento.end }),
    updateError: new Error('El servidor no responde. Inténtalo de nuevo.'),
  });

  render(<App />);

  const chip = await screen.findByRole('button', { name: /Revisión/ });
  fireEvent.click(chip);
  assert.ok(await screen.findByRole('dialog', { name: 'Revisión' }));

  fireEvent.click(screen.getByRole('button', { name: /Editar/ }));
  assert.ok(await screen.findByRole('dialog', { name: 'Editar evento' }));

  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  assert.ok(await screen.findByText('El servidor no responde. Inténtalo de nuevo.'));
});
