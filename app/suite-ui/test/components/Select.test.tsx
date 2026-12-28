import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Select } from '../../src/components/index.ts';

afterEach(cleanup);

const options = [
  { value: 'dark', label: 'Oscuro' },
  { value: 'light', label: 'Claro' },
] as const;

test('Select: muestra la etiqueta y las opciones', () => {
  render(<Select label="Modo" value="dark" options={[...options]} onChange={() => {}} />);
  const select = screen.getByLabelText('Modo');
  assert.equal(select.querySelectorAll('option').length, 2);
});

test('Select: al cambiar devuelve el valor elegido', () => {
  const changes: string[] = [];
  render(<Select label="Modo" value="dark" options={[...options]} onChange={(v) => changes.push(v)} />);
  fireEvent.change(screen.getByLabelText('Modo'), { target: { value: 'light' } });
  assert.deepEqual(changes, ['light']);
});
