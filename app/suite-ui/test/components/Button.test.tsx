import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Button } from '../../src/components/index.ts';

afterEach(cleanup);

test('Button loading: aria-busy, icono loader y loadingText, y no llama a onClick', () => {
  let clicks = 0;
  render(
    <Button variant="primary" loading loadingText="Creando…" onClick={() => (clicks += 1)}>
      Crear
    </Button>,
  );
  const button = screen.getByRole('button');
  assert.equal(button.getAttribute('aria-busy'), 'true');
  assert.match(button.textContent ?? '', /Creando/);
  assert.ok(button.querySelector('svg'));
  fireEvent.click(button);
  assert.equal(clicks, 0);
});

test('Button disabled no llama a onClick', () => {
  let clicks = 0;
  render(
    <Button variant="secondary" disabled onClick={() => (clicks += 1)}>
      Enviar
    </Button>,
  );
  fireEvent.click(screen.getByRole('button'));
  assert.equal(clicks, 0);
});
