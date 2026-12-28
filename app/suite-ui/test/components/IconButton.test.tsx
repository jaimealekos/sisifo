import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { IconButton } from '../../src/components/index.ts';

afterEach(cleanup);

test('IconButton usa label y shortcut en aria-label y title', () => {
  render(<IconButton icon="terminal" label="Paleta de comandos" shortcut="Ctrl+P" />);
  const button = screen.getByRole('button');
  assert.equal(button.getAttribute('aria-label'), 'Paleta de comandos (Ctrl+P)');
  assert.equal(button.getAttribute('title'), 'Paleta de comandos (Ctrl+P)');
});

test('IconButton sin shortcut usa solo label', () => {
  render(<IconButton icon="settings" label="Ajustes" />);
  assert.equal(screen.getByRole('button').getAttribute('aria-label'), 'Ajustes');
});
