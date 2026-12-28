import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Toggle } from '../../src/components/index.ts';

afterEach(cleanup);

test('Toggle: refleja el estado y la descripción', () => {
  render(<Toggle label="Corrector" description="Subraya los errores" checked={false} onChange={() => {}} />);
  const input = screen.getByRole('checkbox', { name: /Corrector/ });
  assert.equal((input as HTMLInputElement).checked, false);
  assert.ok(screen.getByText('Subraya los errores'));
});

test('Toggle: al pulsar devuelve el nuevo estado', () => {
  const changes: boolean[] = [];
  render(<Toggle label="Corrector" checked={false} onChange={(v) => changes.push(v)} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /Corrector/ }));
  assert.deepEqual(changes, [true]);
});
