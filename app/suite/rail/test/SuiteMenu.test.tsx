// Pruebas del criterio de aceptación del menú de Sísifo.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SuiteMenu } from '../src/SuiteMenu.tsx';

afterEach(cleanup);

function renderMenu(over: {
  onSearch?: () => void;
  onOptions?: () => void;
  onQuit?: () => void;
  onOverlay?: (on: boolean) => void;
  onClose?: () => void;
} = {}) {
  const overlays: boolean[] = [];
  const closes: number[] = [];
  const utils = render(
    <SuiteMenu
      anchor={{ x: 60, y: 700 }}
      onSearch={over.onSearch ?? (() => {})}
      onOptions={over.onOptions ?? (() => {})}
      onQuit={over.onQuit ?? (() => {})}
      onOverlay={over.onOverlay ?? ((on) => overlays.push(on))}
      onClose={over.onClose ?? (() => closes.push(1))}
    />,
  );
  return { ...utils, overlays, closes };
}

test('SuiteMenu: «Buscar en todo» con Alt+0 es el primero y avisa', () => {
  let searches = 0;
  renderMenu({ onSearch: () => (searches += 1) });
  const items = screen.getAllByRole('menuitem');
  assert.match(items[0]?.textContent ?? '', /Buscar en todo/);
  assert.match(items[0]?.textContent ?? '', /Alt\+0/);
  fireEvent.click(items[0]!);
  assert.equal(searches, 1);
});

test('SuiteMenu: al abrirse activa el modo superpuesto y al cerrarse lo desactiva', () => {
  const { unmount, overlays } = renderMenu();
  assert.deepEqual(overlays, [true]);
  unmount();
  assert.deepEqual(overlays, [true, false]);
});

test('SuiteMenu: ofrece «Opciones» y «Salir» separados, sin «Acerca de»', () => {
  renderMenu();
  assert.ok(screen.getByRole('menuitem', { name: 'Opciones' }));
  assert.equal(screen.queryByRole('menuitem', { name: 'Acerca de Sísifo' }), null);
  assert.ok(screen.getByRole('menuitem', { name: 'Salir' }));
  assert.ok(screen.getByRole('separator'));
});

test('SuiteMenu: «Salir» avisa y cierra el menú', () => {
  let quits = 0;
  const { closes } = renderMenu({ onQuit: () => (quits += 1) });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Salir' }));
  assert.equal(quits, 1);
  assert.equal(closes.length, 1);
});

test('SuiteMenu: Esc cierra el menú', () => {
  const { closes } = renderMenu();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  assert.equal(closes.length, 1);
});

test('SuiteMenu: «Opciones» avisa y cierra el menú', () => {
  let opened = 0;
  const { closes } = renderMenu({ onOptions: () => (opened += 1) });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Opciones' }));
  assert.equal(opened, 1);
  assert.equal(closes.length, 1);
});
