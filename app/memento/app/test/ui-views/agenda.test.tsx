// Pruebas de la vista agenda.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { CalendarView } from '../../src/views/index.ts';
import { at, calendar, occurrence, viewProps } from './support.ts';

afterEach(cleanup);

test('Agenda: sin eventos en el rango muestra el estado vacío', () => {
  render(<CalendarView {...viewProps({ view: 'agenda', anchor: at(2026, 10, 9, 12), now: at(2026, 10, 20, 12) })} />);
  assert.ok(screen.getByText('No hay eventos en los próximos 30 días.'));
});

test('Agenda: agrupa por día y muestra la cabecera de hoy', () => {
  const event = occurrence({ key: 'a', title: 'Revisión trimestral', start: at(2026, 10, 9, 9, 30), end: at(2026, 10, 9, 10, 30) });
  render(<CalendarView {...viewProps({ view: 'agenda', occurrences: [event] })} />);

  assert.ok(screen.getByText('Revisión trimestral'));
  assert.ok(screen.getByText('Hoy'));
});

test('Agenda: la fila destacada lleva el tinte, sin punto y lo anuncia', () => {
  const event = occurrence({ key: 'a', title: 'Revisión', start: at(2026, 10, 9, 9, 30), end: at(2026, 10, 9, 10, 30) });
  render(
    <CalendarView
      {...viewProps({
        view: 'agenda',
        occurrences: [event],
        calendars: new Map([['trabajo', calendar({ highlighted: true })]]),
      })}
    />,
  );

  const row = screen.getByRole('button', { name: /Revisión/ });
  assert.ok(row.classList.contains('agenda-row'));
  assert.ok(row.classList.contains('is-highlighted'));
  assert.ok(row.querySelector('.agenda-dot'), 'el punto sigue en el DOM (se oculta por CSS)');
  assert.match(row.getAttribute('aria-label') ?? '', /calendario Trabajo, destacado/);
});
