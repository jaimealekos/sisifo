import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IconPicker } from '../../src/dialogs/index.ts';

afterEach(cleanup);

test('IconPicker: escribir calendar, ↓ e Intro elige calendar', () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current="star" onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  const search = screen.getByRole('textbox');
  fireEvent.change(search, { target: { value: 'calendar' } });
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  assert.deepEqual(picked, ['calendar']);
});

test('IconPicker: se abre en la pestaña del valor actual y cambia de pestaña', () => {
  render(<IconPicker folder="Recetas" current="star" onPick={() => {}} onClose={() => {}} />);
  assert.equal(screen.getByRole('tab', { name: 'Iconos' }).getAttribute('aria-selected'), 'true');
  assert.equal(screen.getByRole('tab', { name: 'Emoji' }).getAttribute('aria-selected'), 'false');

  fireEvent.click(screen.getByRole('tab', { name: 'Emoji' }));
  assert.equal(screen.getByRole('tab', { name: 'Emoji' }).getAttribute('aria-selected'), 'true');
  assert.equal(screen.getByRole('tab', { name: 'Iconos' }).getAttribute('aria-selected'), 'false');
});

test('IconPicker: elegir color cambia el valor de un icono ya elegido', () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current="star" onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Rojo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Elegir' }));
  assert.deepEqual(picked, ['star:red']);
});

test('IconPicker: «Quitar icono» con current star llama a onPick(null)', () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current="star" onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Quitar icono' }));
  assert.deepEqual(picked, [null]);
});

test('IconPicker: con current null «Quitar icono» está desactivado', () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current={null} onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  assert.equal(screen.getByRole('button', { name: 'Quitar icono' }).hasAttribute('disabled'), true);
  assert.equal(picked.length, 0);
});

test('IconPicker: doble clic en una celda elige y cierra', () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current="star" onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'calendar' } });
  fireEvent.doubleClick(screen.getByRole('option', { name: 'calendar' }));
  assert.deepEqual(picked, ['calendar']);
});

test('IconPicker: «Elegir» se desactiva si no hay selección, aunque haya icono actual', () => {
  render(<IconPicker folder="Recetas" current="star" onPick={() => {}} onClose={() => {}} />);
  const choose = () => screen.getByRole('button', { name: 'Elegir' });
  assert.equal(choose().hasAttribute('disabled'), true);

  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'cal' } });
  assert.equal(choose().hasAttribute('disabled'), true, 'escribir con icono puesto no debe borrarlo');

  fireEvent.click(screen.getByRole('tab', { name: 'Emoji' }));
  assert.equal(choose().hasAttribute('disabled'), true, 'cambiar de pestaña sin elegir no borra');
});

test('IconPicker: la pestaña Emoji carga, agrupa y elige un ZWJ entero', async () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current={null} onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  await screen.findByText('Caras y emociones');

  const search = screen.getByRole('textbox');
  fireEvent.change(search, { target: { value: 'familia: hombre, mujer, niño' } });
  assert.equal(screen.queryByText('Caras y emociones') === null, true, 'con búsqueda no hay cabeceras');
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  assert.deepEqual(picked, ['👨‍👩‍👦']);
});

test('IconPicker: elige un emoji con selector de variación entero', async () => {
  const picked: (string | null)[] = [];
  render(<IconPicker folder="Recetas" current={null} onPick={(icon) => picked.push(icon)} onClose={() => {}} />);
  await screen.findByText('Caras y emociones');

  const search = screen.getByRole('textbox');
  fireEvent.change(search, { target: { value: 'cruz latina' } });
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  assert.deepEqual(picked, ['✝️']);
});
