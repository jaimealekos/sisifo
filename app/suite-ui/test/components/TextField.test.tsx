import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TextField } from '../../src/components/index.ts';

afterEach(cleanup);

test('TextField con error marca aria-invalid y describe el mensaje visible', () => {
  render(<TextField label="Nombre" value="" onChange={() => {}} error="Escribe un nombre" />);
  const input = screen.getByLabelText('Nombre');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  const describedBy = input.getAttribute('aria-describedby');
  assert.ok(describedBy);
  const message = document.getElementById(describedBy);
  assert.ok(message);
  assert.match(message.textContent ?? '', /Escribe un nombre/);
});

test('type password marca el input como contraseña', () => {
  render(<TextField label="Contraseña" value="" type="password" onChange={() => {}} />);
  const input = screen.getByLabelText('Contraseña') as HTMLInputElement;
  assert.equal(input.type, 'password');
  assert.equal(input.getAttribute('autocomplete'), 'current-password');
});

test('Intro llama a onSubmit y Esc a onCancel', () => {
  let submitted = 0;
  let cancelled = 0;
  render(
    <TextField
      label="Título"
      value="uno"
      onChange={() => {}}
      onSubmit={() => (submitted += 1)}
      onCancel={() => (cancelled += 1)}
    />,
  );
  const input = screen.getByLabelText('Título');
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.equal(submitted, 1);
  fireEvent.keyDown(input, { key: 'Escape' });
  assert.equal(cancelled, 1);
});
