import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { ConfirmDelete } from '../../src/dialogs/index.ts';

afterEach(cleanup);

test('ConfirmDelete: una carpeta con 1 nota usa el singular', () => {
  render(
    <ConfirmDelete name="Recetas" kind="folder" noteCount={1} onConfirm={() => {}} onClose={() => {}} />,
  );
  assert.ok(screen.getByText('¿Eliminar la carpeta «Recetas» y su 1 nota?'));
});

test('ConfirmDelete: una carpeta con 12 notas usa el plural', () => {
  render(
    <ConfirmDelete name="Recetas" kind="folder" noteCount={12} onConfirm={() => {}} onClose={() => {}} />,
  );
  assert.ok(screen.getByText('¿Eliminar la carpeta «Recetas» y sus 12 notas?'));
});

test('ConfirmDelete: el foco inicial está en «Cancelar»', () => {
  render(
    <ConfirmDelete name="Fabada asturiana" kind="file" onConfirm={() => {}} onClose={() => {}} />,
  );
  const cancel = screen.getByRole('button', { name: 'Cancelar' });
  assert.equal(document.activeElement, cancel);
});
