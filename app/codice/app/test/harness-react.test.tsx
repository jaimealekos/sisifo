import './support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, screen } from '@testing-library/react';
import { Greeting } from './support/greeting.tsx';

test('el arnés traduce JSX y monta React sobre happy-dom', () => {
  render(<Greeting name="Codice" />);
  assert.equal(screen.getByRole('heading').textContent, 'Hola, Codice');
});
