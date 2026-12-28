import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Menu, type MenuItem } from '../../src/components/index.ts';

afterEach(cleanup);

const items: MenuItem[] = [
  { id: 'a', label: 'Abrir' },
  { id: 'b', label: 'Guardar', disabled: true },
  { id: 'c', label: 'Cerrar' },
  { id: 'd', label: 'Eliminar' },
];

test('Menu: dos abajo y Intro selecciona el segundo habilitado saltando el desactivado', () => {
  const selected: string[] = [];
  render(<Menu items={items} anchor={{ x: 10, y: 10 }} onSelect={(id) => selected.push(id)} onClose={() => {}} />);
  const menu = screen.getByRole('menu');
  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  fireEvent.keyDown(menu, { key: 'Enter' });
  assert.deepEqual(selected, ['c']);
});

test('Menu: Esc llama a onClose', () => {
  let closed = 0;
  render(<Menu items={items} anchor={{ x: 10, y: 10 }} onSelect={() => {}} onClose={() => (closed += 1)} />);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  assert.equal(closed, 1);
});

test('Menu: aria-activedescendant sigue al elemento activo', () => {
  render(<Menu items={items} anchor={{ x: 10, y: 10 }} onSelect={() => {}} onClose={() => {}} />);
  const menu = screen.getByRole('menu');
  assert.equal(menu.getAttribute('aria-activedescendant'), null);
  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  const activeId = menu.getAttribute('aria-activedescendant');
  assert.ok(activeId);
  const active = document.getElementById(activeId);
  assert.equal(active?.getAttribute('role'), 'menuitem');
  assert.match(active?.textContent ?? '', /Cerrar/);
});

test('Menu: el div intermedio no se anuncia y checked usa menuitemcheckbox', () => {
  const checkable: MenuItem[] = [
    { id: 'a', label: 'Ver', checked: true },
    { id: 'b', label: 'Ocultar', checked: false },
  ];
  render(<Menu items={checkable} anchor={{ x: 10, y: 10 }} onSelect={() => {}} onClose={() => {}} />);
  const menu = screen.getByRole('menu');
  assert.equal(menu.querySelectorAll('[role="none"]').length, checkable.length);
  assert.equal(screen.getByRole('menuitemcheckbox', { name: 'Ver' }).getAttribute('aria-checked'), 'true');
  assert.ok(screen.getByRole('menuitemcheckbox', { name: 'Ocultar' }));
});
