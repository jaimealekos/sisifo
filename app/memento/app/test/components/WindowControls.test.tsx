import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WindowControls } from '../../src/components/index.ts';
import type { WindowAction } from '../../src/platform.ts';

afterEach(cleanup);

test('WindowControls: los tres botones llaman a onAction con su acción', () => {
  const actions: WindowAction[] = [];
  render(<WindowControls maximized={false} onAction={(action) => actions.push(action)} />);
  fireEvent.click(screen.getByLabelText('Minimizar'));
  fireEvent.click(screen.getByLabelText('Maximizar'));
  fireEvent.click(screen.getByLabelText('Cerrar'));
  assert.deepEqual(actions, ['minimize', 'maximize', 'close']);
});

test('WindowControls: alterna el icono entre square y copy según maximized', () => {
  const { container, rerender } = render(<WindowControls maximized={false} onAction={() => {}} />);
  assert.ok(container.querySelector('.lucide-square'), 'sin maximizar usa square');
  assert.equal(container.querySelector('.lucide-copy'), null);

  rerender(<WindowControls maximized onAction={() => {}} />);
  assert.ok(container.querySelector('.lucide-copy'), 'maximizada usa copy');
  assert.equal(container.querySelector('.lucide-square'), null);
});
