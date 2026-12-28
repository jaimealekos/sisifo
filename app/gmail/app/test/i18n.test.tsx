// Idioma: con «en» los textos visibles salen en inglés y se restaura el castellano.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { setLanguage } from '@suite/ui';
import { StatusPanel } from '../src/StatusPanel.tsx';

afterEach(() => {
  setLanguage('es');
  cleanup();
});

test('con idioma inglés los textos con parámetros salen traducidos', () => {
  setLanguage('en');
  try {
    render(<StatusPanel phase="failed" error="fallo" providerName="Gmail" onRetry={() => {}} />);
    assert.ok(screen.getByText('Could not open Gmail'));
    assert.ok(screen.getByRole('button', { name: 'Retry' }));
  } finally {
    setLanguage('es');
  }
});
