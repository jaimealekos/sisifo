// Pruebas de semana y día.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CalendarView } from '../../src/views/index.ts';
import { at, occurrence, viewProps } from './support.ts';

afterEach(cleanup);

test('CalendarView semana: arrastrar 1 h hacia abajo llama a onMove con +60 min', () => {
  const moves: Array<{ start: number; end: number }> = [];
  const event = occurrence({ key: 'week', title: 'Reunión', start: at(2026, 10, 8, 10), end: at(2026, 10, 8, 11) });

  render(
    <CalendarView
      {...viewProps({
        view: 'week',
        anchor: at(2026, 10, 9, 12),
        occurrences: [event],
        onMove: (_o, start, end) => moves.push({ start, end }),
      })}
    />,
  );

  const block = screen.getByRole('button', { name: /Reunión/ });
  Object.defineProperty(block, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 48) });

  fireEvent.pointerDown(block, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 0, clientY: 48, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 0, clientY: 48, pointerId: 1 });

  assert.deepEqual(moves, [{ start: at(2026, 10, 8, 11), end: at(2026, 10, 8, 12) }]);
});

test('CalendarView semana: redimensionar por el asa inferior alarga el evento', () => {
  const moves: Array<{ start: number; end: number }> = [];
  const event = occurrence({ key: 'resize', title: 'Reunión', start: at(2026, 10, 8, 10), end: at(2026, 10, 8, 11) });

  render(
    <CalendarView
      {...viewProps({
        view: 'week',
        anchor: at(2026, 10, 9, 12),
        occurrences: [event],
        onMove: (_o, start, end) => moves.push({ start, end }),
      })}
    />,
  );

  const block = screen.getByRole('button', { name: /Reunión/ });
  const wrap = block.closest('.ev-block-wrap');
  assert.ok(wrap instanceof HTMLElement);
  const handle = wrap.querySelector('.ev-handle-bottom');
  assert.ok(handle instanceof HTMLElement);
  Object.defineProperty(handle, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 100, 6) });

  fireEvent.pointerDown(handle, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 0, clientY: 48, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 0, clientY: 48, pointerId: 1 });

  assert.deepEqual(moves, [{ start: at(2026, 10, 8, 10), end: at(2026, 10, 8, 12) }]);
});

test('CalendarView semana: la franja de todo el día coloca los eventos en carriles', () => {
  const events = [
    occurrence({ key: 'a', allDay: true, title: 'Vacaciones', start: at(2026, 10, 5), end: at(2026, 10, 8) }),
    occurrence({ key: 'b', allDay: true, title: 'Congreso', start: at(2026, 10, 6), end: at(2026, 10, 7) }),
  ];

  render(
    <CalendarView {...viewProps({ view: 'week', anchor: at(2026, 10, 9, 12), occurrences: events })} />,
  );

  const vacaciones = screen.getByRole('button', { name: /Vacaciones/ });
  const congreso = screen.getByRole('button', { name: /Congreso/ });
  assert.equal(vacaciones.style.gridColumn, '1 / span 3');
  assert.equal(congreso.style.gridColumn, '2 / span 1');
  assert.equal(vacaciones.style.gridRow, '1');
  assert.equal(congreso.style.gridRow, '2');
});

test('CalendarView día: doble clic a las 10:07 llama a onCreate(10:00, 11:00, false, rect)', () => {
  const created: Array<{ start: number; end: number; allDay: boolean; rect: DOMRect }> = [];

  render(
    <CalendarView
      {...viewProps({
        view: 'day',
        anchor: at(2026, 10, 9, 12),
        onCreate: (start, end, allDay, anchorRect) => created.push({ start, end, allDay, rect: anchorRect }),
      })}
    />,
  );

  const grid = screen.getByRole('grid');
  Object.defineProperty(grid, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 800, 1152) });
  grid.scrollTop = 0;

  fireEvent.doubleClick(grid, { clientX: 100, clientY: 486 });

  assert.equal(created.length, 1);
  assert.equal(created[0]!.start, at(2026, 10, 9, 10, 0));
  assert.equal(created[0]!.end, at(2026, 10, 9, 11, 0));
  assert.equal(created[0]!.allDay, false);
  assert.ok(created[0]!.rect instanceof DOMRect);
});
