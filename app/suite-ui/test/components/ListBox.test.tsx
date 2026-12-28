import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ListBox } from '../../src/components/index.ts';

afterEach(cleanup);

interface Option {
  id: string;
  label: string;
}

const options: Option[] = [
  { id: 'a', label: 'Alfa' },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
];

function renderList(over: Partial<Parameters<typeof ListBox<Option>>[0]> = {}) {
  return render(
    <ListBox
      label="Opciones"
      items={options}
      selectedIndex={0}
      onSelect={() => {}}
      render={(item) => item.label}
      {...over}
    />,
  );
}

test('ListBox: clic selecciona el índice pulsado', () => {
  const selected: number[] = [];
  renderList({ onSelect: (i) => selected.push(i) });
  fireEvent.click(screen.getAllByRole('option')[2]!);
  assert.deepEqual(selected, [2]);
});

test('ListBox: flecha abajo mueve el foco e Intro activa', () => {
  const activated: number[] = [];
  renderList({ onActivate: (i) => activated.push(i) });
  const list = screen.getByRole('listbox');
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  const rows = screen.getAllByRole('option');
  assert.equal(document.activeElement, rows[1]);
  fireEvent.keyDown(list, { key: 'Enter' });
  assert.deepEqual(activated, [1]);
});

test('ListBox: si la lista se acorta sigue habiendo una fila con tabindex 0', () => {
  const { rerender } = renderList();
  const rows = screen.getAllByRole('option');
  fireEvent.focus(rows[rows.length - 1]!);
  rerender(
    <ListBox
      label="Opciones"
      items={[{ id: 'a', label: 'Alfa' }]}
      selectedIndex={0}
      onSelect={() => {}}
      render={(item) => item.label}
    />,
  );
  const focusable = screen.getAllByRole('option').filter((row) => row.getAttribute('tabindex') === '0');
  assert.equal(focusable.length, 1);
});
