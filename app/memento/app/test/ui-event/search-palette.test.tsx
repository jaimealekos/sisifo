import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Occurrence } from '@memento/core';
import { SearchPalette } from '../../src/event/index.ts';
import { MADRID, at, calendar, occurrence } from './support.ts';

afterEach(cleanup);

const RESULTS: Occurrence[] = [
  occurrence({ key: 'a', title: 'Reunión de equipo', start: at(2026, 10, 9, 9, 30), end: at(2026, 10, 9, 10, 30) }),
  occurrence({ key: 'b', title: 'Reunión con Ana', start: at(2026, 10, 10, 11, 0), end: at(2026, 10, 10, 12, 0) }),
];

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
}

test('SearchPalette: Enter sobre el segundo resultado llama a onPick con ese', async () => {
  let picked: Occurrence | null = null;
  render(
    <SearchPalette
      search={async (q) => (q === '' ? [] : RESULTS)}
      calendars={new Map([['p', calendar()]])}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onPick={(value) => {
        picked = value;
      }}
      onClose={() => {}}
    />,
  );

  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'reunión' } });
  await settle();

  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.equal(picked, RESULTS[1]);
});

test('SearchPalette: Esc llama a onClose', () => {
  let closed = 0;
  render(
    <SearchPalette
      search={async () => []}
      calendars={new Map()}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onPick={() => {}}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
  assert.equal(closed, 1);
});

test('SearchPalette: agrupa los resultados en Próximos y Pasados', async () => {
  const now = at(2026, 10, 8, 12, 0);
  const found: Occurrence[] = [
    occurrence({ key: 'next', title: 'Cena', start: at(2026, 10, 9, 21, 0), end: at(2026, 10, 9, 22, 0) }),
    occurrence({ key: 'past', title: 'Café', start: at(2026, 10, 6, 9, 0), end: at(2026, 10, 6, 10, 0) }),
  ];
  render(
    <SearchPalette
      search={async () => found}
      calendars={new Map([['p', calendar()]])}
      tz={MADRID}
      now={now}
      onPick={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'a' } });
  await settle();
  assert.ok(screen.getByText('Próximos'));
  assert.ok(screen.getByText('Pasados'));
});

test('SearchPalette: resalta coincidencias sin distinguir tildes', async () => {
  render(
    <SearchPalette
      search={async () => [occurrence({ key: 'a', title: 'Reunión', start: at(2026, 10, 9, 9, 0), end: at(2026, 10, 9, 10, 0) })]}
      calendars={new Map([['p', calendar()]])}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onPick={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'reunion' } });
  await settle();
  assert.ok(screen.getByText('Reunión'));
});
