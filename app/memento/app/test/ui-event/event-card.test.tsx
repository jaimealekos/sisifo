import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EventCard } from '../../src/event/index.ts';
import { MADRID, at, calendar, occurrence, rect } from './support.ts';

afterEach(cleanup);

test('EventCard de un calendario de solo lectura no muestra Editar, Duplicar ni Eliminar', () => {
  render(
    <EventCard
      occurrence={occurrence({ start: at(2026, 10, 9, 17, 30), end: at(2026, 10, 9, 18, 30), title: 'Revisión' })}
      calendar={calendar({ readOnly: true })}
      tz={MADRID}
      anchorRect={rect()}
      onEdit={() => {}}
      onDuplicate={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
  );

  assert.equal(screen.queryByRole('button', { name: /Editar/ }), null);
  assert.equal(screen.queryByRole('button', { name: /Duplicar/ }), null);
  assert.equal(screen.queryByRole('button', { name: /Eliminar/ }), null);
  assert.ok(screen.getByRole('dialog', { name: 'Revisión' }));
});

test('EventCard editable muestra Editar, Duplicar y Eliminar, y Esc cierra', () => {
  let closed = 0;
  render(
    <EventCard
      occurrence={occurrence({ start: at(2026, 10, 9, 17, 30), end: at(2026, 10, 9, 18, 30), title: 'Revisión' })}
      calendar={calendar()}
      tz={MADRID}
      anchorRect={rect()}
      onEdit={() => {}}
      onDuplicate={() => {}}
      onDelete={() => {}}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  assert.ok(screen.getByRole('button', { name: /Editar/ }));
  assert.ok(screen.getByRole('button', { name: /Duplicar/ }));
  assert.ok(screen.getByRole('button', { name: /Eliminar/ }));
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  assert.equal(closed, 1);
});

test('EventCard: Duplicar llama a onDuplicate', () => {
  let duplicated = 0;
  render(
    <EventCard
      occurrence={occurrence({ start: at(2026, 10, 9, 17, 30), end: at(2026, 10, 9, 18, 30), title: 'Revisión' })}
      calendar={calendar()}
      tz={MADRID}
      anchorRect={rect()}
      onEdit={() => {}}
      onDuplicate={() => {
        duplicated += 1;
      }}
      onDelete={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: /Duplicar/ }));
  assert.equal(duplicated, 1);
});

test('EventCard muestra la insignia de cancelado, avisos y repetición', () => {
  render(
    <EventCard
      occurrence={occurrence({
        start: at(2026, 10, 9, 17, 30),
        end: at(2026, 10, 9, 18, 30),
        title: 'Revisión',
        status: 'cancelled',
        isRecurring: true,
        alarms: [{ minutesBefore: 10 }],
      })}
      calendar={calendar()}
      tz={MADRID}
      anchorRect={rect()}
      onEdit={() => {}}
      onDuplicate={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
  );

  assert.ok(screen.getByText('Cancelado'));
  assert.ok(screen.getByText(/10 min antes/));
});
