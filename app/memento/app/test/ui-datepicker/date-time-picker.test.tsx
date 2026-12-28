import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc } from '@memento/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DateTimeField, type DateRange } from '../../src/datepicker/index.ts';

const MADRID = 'Europe/Madrid';

function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, MADRID);
}

const NOW = at(2026, 10, 14, 10, 0);

function field(value: DateRange, onChange: (next: DateRange) => void, onCommit?: (next: DateRange) => void) {
  return (
    <DateTimeField
      variant="row"
      value={value}
      tz={MADRID}
      now={NOW}
      weekNumbers={false}
      onChange={onChange}
      onCommit={onCommit}
    />
  );
}

afterEach(cleanup);

test('DateTimeField abre con foco en el día elegido; ← no elige; Intro sí', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  const changed: DateRange[] = [];
  render(field(original, (next) => changed.push(next)));

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  const dialog = screen.getByRole('dialog', { name: 'Fecha y hora del evento' });
  assert.ok(dialog);

  const ninth = screen.getByRole('gridcell', { name: /viernes, 9 de octubre de 2026/ });
  assert.equal(document.activeElement, ninth);

  fireEvent.keyDown(ninth, { key: 'ArrowLeft' });
  assert.equal(changed.length, 0, 'mover el foco no elige');
  assert.match(document.activeElement?.getAttribute('aria-label') ?? '', /jueves, 8 de octubre de 2026/);

  fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
  assert.equal(changed.length, 1);
  assert.equal(changed[0]!.start, at(2026, 10, 8, 10, 0));
  assert.equal(changed[0]!.end, at(2026, 10, 8, 11, 0));
});

test('DateTimeField: Esc revierte y devuelve el foco al disparador', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  const changed: DateRange[] = [];
  let committed = 0;
  render(field(original, (next) => changed.push(next), () => { committed += 1; }));

  const trigger = screen.getByRole('button', { name: /Fecha y hora/ });
  fireEvent.click(trigger);

  const tenth = screen.getByRole('gridcell', { name: /sábado, 10 de octubre de 2026/ });
  fireEvent.click(tenth);
  assert.equal(changed.at(-1)!.start, at(2026, 10, 10, 10, 0));

  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  assert.equal(screen.queryByRole('dialog', { name: 'Fecha y hora del evento' }), null);
  assert.equal(changed.at(-1)!.start, at(2026, 10, 9, 10, 0));
  assert.equal(committed, 0);
  assert.equal(document.activeElement, trigger);
});

test('DateTimeField: clic fuera acepta', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  let committed: DateRange | null = null;
  render(field(original, () => {}, (next) => { committed = next; }));

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  fireEvent.mouseDown(document.body);
  assert.notEqual(committed, null);
  assert.equal(screen.queryByRole('dialog', { name: 'Fecha y hora del evento' }), null);
});

test('DateTimeField: Tab cicla dentro del popover', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  render(field(original, () => {}));

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  const dialog = screen.getByRole('dialog', { name: 'Fecha y hora del evento' });
  const listo = within(dialog).getByRole('button', { name: 'Listo' });
  listo.focus();
  fireEvent.keyDown(listo, { key: 'Tab' });
  assert.equal(document.activeElement?.getAttribute('role'), 'tab');
});

test('Las pestañas cambian con ← → y activan al momento', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  render(field(original, () => {}));

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  const inicio = screen.getByRole('tab', { name: /^Inicio/ });
  const fin = screen.getByRole('tab', { name: /^Fin/ });

  fireEvent.keyDown(inicio, { key: 'ArrowRight' });
  assert.equal(fin.getAttribute('aria-selected'), 'true');
  assert.equal(document.activeElement, fin);

  fireEvent.keyDown(fin, { key: 'ArrowLeft' });
  assert.equal(inicio.getAttribute('aria-selected'), 'true');
  assert.equal(document.activeElement, inicio);
});

test('La pestaña «Fin» muestra la duración y el error de rango', () => {
  const short: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 30), allDay: false };
  const { unmount } = render(field(short, () => {}));
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  assert.ok(screen.getByText('Fin · 1 h 30 min'));
  unmount();

  const inverted: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 9, 0), allDay: false };
  render(field(inverted, () => {}));
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  const fin = screen.getByRole('tab', { name: /^Fin/ });
  assert.ok(fin.classList.contains('is-error'));
  assert.ok(fin.querySelector('.dp-tab-error-icon'));
});

test('El error de rango usa «fecha» cuando es todo el día', () => {
  const inverted: DateRange = { start: at(2026, 10, 10, 0, 0), end: at(2026, 10, 9, 0, 0), allDay: true };
  render(field(inverted, () => {}));
  assert.ok(screen.getByText('La fecha de fin es anterior a la de inicio. Cambia una de las dos.'));
});

test('La región sr-only anuncia el resumen tras 300 ms', async () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  render(field(original, () => {}));
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));

  const region = () => document.querySelector('.sr-only[aria-live="polite"]');
  assert.equal(region()?.textContent, '');
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.match(region()?.textContent ?? '', /Inicio .*9 de octubre.*10:00\. Fin 11:00\./);
});

test('Modo single: sin pestañas, una sola fecha y end = start', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 10, 0), allDay: false };
  const changed: DateRange[] = [];
  render(
    <DateTimeField
      variant="field"
      mode="single"
      value={original}
      tz={MADRID}
      now={NOW}
      weekNumbers={false}
      onChange={(next) => changed.push(next)}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: /^Fecha:/ }));
  assert.equal(screen.queryByRole('tab'), null);

  fireEvent.click(screen.getByRole('gridcell', { name: /sábado, 10 de octubre de 2026/ }));
  assert.equal(changed.at(-1)!.start, at(2026, 10, 10, 10, 0));
  assert.equal(changed.at(-1)!.end, at(2026, 10, 10, 10, 0));
});

test('Modo single: «Todo el día» deja solo la fecha con end = start', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 10, 0), allDay: false };
  const changed: DateRange[] = [];
  render(
    <DateTimeField
      variant="field"
      mode="single"
      value={original}
      tz={MADRID}
      now={NOW}
      weekNumbers={false}
      onChange={(next) => changed.push(next)}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: /^Fecha:/ }));
  fireEvent.click(screen.getByLabelText('Todo el día'));
  assert.equal(changed.at(-1)!.allDay, true);
  assert.equal(changed.at(-1)!.start, at(2026, 10, 9, 0, 0));
  assert.equal(changed.at(-1)!.end, changed.at(-1)!.start);
});

test('Ventana estrecha: una columna de 276 px', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  const previous = window.innerWidth;
  window.innerWidth = 400;
  try {
    render(field(original, () => {}));
    fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
    const dialog = screen.getByRole('dialog', { name: 'Fecha y hora del evento' });
    assert.equal(dialog.style.width, '276px');
  } finally {
    window.innerWidth = previous;
  }
});

test('Si no cabe arriba ni abajo, limita la altura al lado con más espacio', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  const previous = window.innerHeight;
  window.innerHeight = 150;
  try {
    render(field(original, () => {}));
    fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
    const dialog = screen.getByRole('dialog', { name: 'Fecha y hora del evento' });
    assert.notEqual(dialog.style.maxHeight, '');
  } finally {
    window.innerHeight = previous;
  }
});

test('En «Fin» los días anteriores al inicio están desactivados y Intro no los elige', () => {
  const original: DateRange = { start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 11, 0), allDay: false };
  const changed: DateRange[] = [];
  render(field(original, (next) => changed.push(next)));

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  fireEvent.click(screen.getByRole('tab', { name: /^Fin/ }));

  const eighth = screen.getByRole('gridcell', { name: /jueves, 8 de octubre de 2026/ });
  assert.equal(eighth.getAttribute('aria-disabled'), 'true');

  fireEvent.keyDown(screen.getByRole('gridcell', { name: /viernes, 9 de octubre de 2026/ }), { key: 'ArrowLeft' });
  assert.equal(document.activeElement, eighth);
  fireEvent.keyDown(eighth, { key: 'Enter' });
  assert.equal(changed.length, 0);
});
