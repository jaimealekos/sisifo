import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EditMode } from '@memento/core';
import { ScopeDialog } from '../../src/event/index.ts';

afterEach(cleanup);

test('ScopeDialog ofrece las tres opciones y devuelve el modo elegido', () => {
  let picked: EditMode | null = null;
  render(
    <ScopeDialog
      action="edit"
      onPick={(mode) => {
        picked = mode;
      }}
      onCancel={() => {}}
    />,
  );

  assert.ok(screen.getByText('Solo este'));
  assert.ok(screen.getByText('Este y los siguientes'));
  assert.ok(screen.getByText('Todos'));

  fireEvent.click(screen.getByRole('radio', { name: 'Todos' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
  assert.equal(picked, 'all');
});

test('ScopeDialog al eliminar usa el botón «Eliminar»', () => {
  let picked: EditMode | null = null;
  render(
    <ScopeDialog
      action="delete"
      onPick={(mode) => {
        picked = mode;
      }}
      onCancel={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('radio', { name: 'Este y los siguientes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
  assert.equal(picked, 'following');
});
