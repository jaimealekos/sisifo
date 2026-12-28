// Idioma: con «en» los textos visibles salen en inglés y se restaura el castellano.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { setLanguage } from '@suite/ui';
import { Header } from '../src/shell/Header.tsx';

afterEach(() => {
  setLanguage('es');
  cleanup();
});

test('con idioma inglés los textos con parámetros salen traducidos', () => {
  setLanguage('en');
  try {
    render(
      <Header
        title="D:\\Tareas\\tareas.md"
        pending={3}
        maximized={false}
        menuOpen={false}
        onMenuOpenChange={() => {}}
        onMenuSelect={() => {}}
        onWindowControl={() => {}}
      />,
    );
    assert.ok(screen.getByText('Tasks'));
    assert.ok(screen.getByText('3 pending'));
  } finally {
    setLanguage('es');
  }
});
