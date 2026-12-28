// Pruebas de la vista mes.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MonthView } from '../../src/views/MonthView.tsx';
import { at, calendar, occurrence, viewProps } from './support.ts';

afterEach(cleanup);

test('MonthView: el día de hoy marca el cuadrado y conserva el círculo del número', () => {
  render(<MonthView {...viewProps()} />);

  const cell = document.querySelector('.month-day.is-today');
  assert.ok(cell instanceof HTMLElement, 'hoy debe llevar la clase is-today');
  assert.equal(cell.getAttribute('aria-current'), 'date');
  assert.ok(!cell.classList.contains('is-weekend'), 'hoy es viernes, no fin de semana');

  const circle = cell.querySelector('.month-day-num');
  assert.ok(circle instanceof HTMLElement, 'el cuadrado de hoy mantiene el círculo');
  assert.equal(circle.textContent, '9');
});

test('MonthView: octubre 2026 con barras multi-día y «+3 más» donde no caben', () => {
  const occurrences = [
    occurrence({ key: 'iso', allDay: true, title: 'Auditoría ISO 27001', start: at(2026, 10, 5), end: at(2026, 10, 8) }),
    ...[9, 10, 11, 12, 14, 15, 16].map((hour, index) =>
      occurrence({
        key: `cita-${index}`,
        title: `Cita ${index}`,
        start: at(2026, 10, 14, hour),
        end: at(2026, 10, 14, hour + 1),
      }),
    ),
  ];

  render(<MonthView {...viewProps({ occurrences })} maxLanes={5} />);

  assert.ok(document.querySelector('.ev-bar'), 'debe haber barras multi-día');
  const more = screen.getByText('+3 más');
  assert.match(more.getAttribute('aria-label') ?? '', /3 eventos más el miércoles, 14 de octubre/);
});

test('MonthView: una barra que termina en domingo no sobresale de la última columna', () => {
  const bar = occurrence({
    key: 'semana',
    allDay: true,
    title: 'Semana completa',
    start: at(2026, 10, 5),
    end: at(2026, 10, 12),
  });

  render(<MonthView {...viewProps({ occurrences: [bar] })} maxLanes={5} />);

  const chip = screen.getByRole('button', { name: /Semana completa/ });
  const col = Number(chip.dataset.col);
  const span = Number(chip.dataset.span);
  assert.equal(col, 0);
  assert.equal(span, 7);
  assert.equal(chip.classList.contains('cont-r'), false);
  assert.ok(col + span <= 7, 'la barra no puede salir de la columna del domingo');
  assert.equal(chip.style.right, 'calc(0% + 4px)');
  assert.equal(chip.style.left, 'calc(0% + 4px)');
});

test('MonthView: arrastrar del 14 al 16 llama a onMove con +2 días y la misma hora', () => {
  const moves: Array<{ start: number; end: number }> = [];
  const event = occurrence({ key: 'drag', title: 'Reunión', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 11) });

  render(<MonthView {...viewProps({ occurrences: [event], onMove: (_o, start, end) => moves.push({ start, end }) })} />);

  const chip = screen.getByRole('button', { name: /Reunión/ });
  Object.defineProperty(chip, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 22) });

  fireEvent.pointerDown(chip, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 200, clientY: 0, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 200, clientY: 0, pointerId: 1 });

  assert.deepEqual(moves, [{ start: at(2026, 10, 16, 10), end: at(2026, 10, 16, 11) }]);
});

test('MonthView: un evento de solo lectura no inicia arrastre', () => {
  const moves: number[] = [];
  const readOnlyCalendar = calendar({ readOnly: true });
  const event = occurrence({
    key: 'ro',
    title: 'Solo lectura',
    start: at(2026, 10, 14, 10),
    end: at(2026, 10, 14, 11),
    readOnly: true,
  });

  render(
    <MonthView
      {...viewProps({
        occurrences: [event],
        calendars: new Map([['trabajo', readOnlyCalendar]]),
        onMove: (_o, start) => moves.push(start),
      })}
    />,
  );

  const chip = screen.getByRole('button', { name: /Solo lectura/ });
  assert.equal(chip.dataset.readonly, 'true');
  Object.defineProperty(chip, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 22) });

  fireEvent.pointerDown(chip, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 200, clientY: 0, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 200, clientY: 0, pointerId: 1 });

  assert.deepEqual(moves, []);
});

test('MonthView: doble clic en una celda crea un evento de día entero', () => {
  const created: Array<{ start: number; end: number; allDay: boolean }> = [];
  render(
    <MonthView
      {...viewProps({ onCreate: (start, end, allDay) => created.push({ start, end, allDay }) })}
      maxLanes={5}
    />,
  );

  const num = screen.getByRole('button', { name: 'miércoles, 14 de octubre de 2026' });
  const cell = num.closest('.month-day');
  assert.ok(cell instanceof HTMLElement);
  fireEvent.doubleClick(cell);

  assert.deepEqual(created, [{ start: at(2026, 10, 14), end: at(2026, 10, 15), allDay: true }]);
});

test('MonthView: el fantasma aparece al pasar el umbral y Esc cancela', () => {
  const moves: number[] = [];
  const event = occurrence({ key: 'esc', title: 'Reunión', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 11) });
  render(
    <MonthView
      {...viewProps({ occurrences: [event], onMove: (_o, start) => moves.push(start) })}
      maxLanes={5}
    />,
  );

  const chip = screen.getByRole('button', { name: /Reunión/ });
  Object.defineProperty(chip, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 22) });

  fireEvent.pointerDown(chip, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 100, clientY: 0, pointerId: 1 });

  assert.ok(chip.classList.contains('is-dragging'));
  const ghost = document.querySelector('.ev-ghost');
  assert.ok(ghost !== null);
  assert.match(ghost.textContent ?? '', /→/);

  fireEvent.keyDown(document, { key: 'Escape' });
  assert.equal(document.querySelector('.ev-ghost'), null);

  fireEvent.pointerUp(document, { clientX: 100, clientY: 0, pointerId: 1 });
  assert.deepEqual(moves, []);
});

test('MonthView: soltar en el mismo sitio no llama a onMove', () => {
  const moves: number[] = [];
  const event = occurrence({ key: 'same', title: 'Reunión', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 11) });
  render(
    <MonthView
      {...viewProps({ occurrences: [event], onMove: (_o, start) => moves.push(start) })}
      maxLanes={5}
    />,
  );

  const chip = screen.getByRole('button', { name: /Reunión/ });
  Object.defineProperty(chip, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 22) });

  fireEvent.pointerDown(chip, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 200, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 0, clientY: 0, pointerId: 1 });

  assert.deepEqual(moves, []);
});

test('MonthView: arrastrar en vertical cambia de semana (dy)', () => {
  const moves: Array<{ start: number; end: number }> = [];
  const event = occurrence({ key: 'week', title: 'Reunión', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 11) });
  render(
    <MonthView
      {...viewProps({ occurrences: [event], onMove: (_o, start, end) => moves.push({ start, end }) })}
      maxLanes={5}
    />,
  );

  const week = document.querySelector('.month-week');
  assert.ok(week instanceof HTMLElement);
  Object.defineProperty(week, 'clientHeight', { value: 100 });

  const chip = screen.getByRole('button', { name: /Reunión/ });
  Object.defineProperty(chip, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 22) });

  fireEvent.pointerDown(chip, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 0, clientY: 200, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 0, clientY: 200, pointerId: 1 });

  assert.deepEqual(moves, [{ start: at(2026, 10, 28, 10), end: at(2026, 10, 28, 11) }]);
});

test('MonthView: la fila de un calendario destacado es una cápsula sin punto y lo anuncia', () => {
  const event = occurrence({ key: 'destacado', title: 'Cita', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 11) });
  render(
    <MonthView
      {...viewProps({
        occurrences: [event],
        calendars: new Map([['trabajo', calendar({ highlighted: true })]]),
      })}
      maxLanes={5}
    />,
  );

  const chip = screen.getByRole('button', { name: /Cita/ });
  assert.ok(chip.classList.contains('ev-row'));
  assert.ok(chip.classList.contains('is-highlighted'));
  assert.equal(chip.querySelector('.ev-dot'), null);
  assert.match(chip.getAttribute('aria-label') ?? '', /calendario Trabajo, destacado/);
});

test('MonthView: un destacado tardío no se pliega en «+N más»', () => {
  const events = [9, 10, 11].map((hour) =>
    occurrence({
      key: `e${hour}`,
      title: `Cita ${hour}`,
      start: at(2026, 10, 14, hour),
      end: at(2026, 10, 14, hour + 1),
    }),
  );
  events.push(
    occurrence({
      key: 'e12',
      calendarId: 'destacado',
      title: 'Cita 12',
      start: at(2026, 10, 14, 12),
      end: at(2026, 10, 14, 13),
    }),
  );
  render(
    <MonthView
      {...viewProps({
        occurrences: events,
        calendars: new Map([
          ['trabajo', calendar()],
          ['destacado', calendar({ id: 'destacado', name: 'Destacado', highlighted: true })],
        ]),
      })}
      maxLanes={3}
    />,
  );

  assert.ok(screen.getByRole('button', { name: /Cita 12/ }), 'la cita destacada debe estar visible');
  assert.equal(screen.getByText('+2 más').textContent, '+2 más');
});
