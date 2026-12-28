// Pruebas de la elección de tema (Opciones y bienvenida).
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeChoice } from '../src/ThemeChoice.tsx';

afterEach(cleanup);

test('ThemeChoice: dos radios Claro y Oscuro, marca en el elegido', () => {
  const changes: string[] = [];
  const { container } = render(<ThemeChoice value="dark" onChange={(value) => changes.push(value)} />);
  const light = screen.getByRole('radio', { name: 'Claro' }) as HTMLInputElement;
  const dark = screen.getByRole('radio', { name: 'Oscuro' }) as HTMLInputElement;
  assert.equal(light.checked, false);
  assert.equal(dark.checked, true);
  assert.equal(container.querySelectorAll('.theme-mark').length, 1);
  assert.ok(container.querySelector('.theme-card.is-selected .theme-mark'));
  fireEvent.click(light);
  assert.deepEqual(changes, ['light']);
});

test('ThemeChoice: la miniatura lleva los colores de cada modo como variables locales', () => {
  const { container } = render(<ThemeChoice value="light" onChange={() => {}} />);
  const previews = [...container.querySelectorAll<HTMLElement>('.theme-preview')];
  assert.equal(previews.length, 2);
  assert.equal(previews[0]?.style.getPropertyValue('--preview-bg'), '#f2eee5');
  assert.equal(previews[1]?.style.getPropertyValue('--preview-bg'), '#202020');
});

test('ThemeChoice: en claro aparece la nota del correo', () => {
  const { rerender } = render(<ThemeChoice value="dark" onChange={() => {}} />);
  assert.equal(screen.queryByText('El correo usa sus colores normales.'), null);
  rerender(<ThemeChoice value="light" onChange={() => {}} />);
  assert.equal(screen.getByText('El correo usa sus colores normales.').textContent, 'El correo usa sus colores normales.');
});
