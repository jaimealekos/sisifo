// Pruebas de la colocación de la ventana al arrancar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReachable, MIN_VISIBLE_WIDTH, placeWindow } from '../src/window-placement.ts';

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const second = { x: 1920, y: 0, width: 2560, height: 1400 };

test('una posición guardada dentro de una pantalla se conserva', () => {
  const state = { x: 2100, y: 100, width: 1207, height: 763, maximized: true };
  assert.deepEqual(placeWindow(state, [primary, second], primary), state);
});

test('una posición en un monitor que ya no está se centra en la principal', () => {
  const state = { x: 5170, y: 0, width: 1207, height: 763, maximized: true };
  assert.deepEqual(placeWindow(state, [primary], primary), {
    x: 357, y: 139, width: 1207, height: 763, maximized: true,
  });
});

test('sin posición guardada se centra', () => {
  const placed = placeWindow({ width: 824, height: 560, maximized: false }, [primary], primary);
  assert.deepEqual(placed, { x: 548, y: 240, width: 824, height: 560, maximized: false });
});

test('al centrar, el tamaño no pasa del área de trabajo', () => {
  const placed = placeWindow({ x: -9000, y: 0, width: 3000, height: 2000, maximized: false }, [primary], primary);
  assert.deepEqual(placed, { x: 0, y: 0, width: 1920, height: 1040, maximized: false });
});

test('la barra de título por encima del área de trabajo no es alcanzable', () => {
  assert.equal(isReachable({ x: 100, y: -200, width: 800, height: 600 }, [primary]), false);
});

test('basta con que asome el mínimo de la barra de título', () => {
  const x = primary.width - MIN_VISIBLE_WIDTH;
  assert.equal(isReachable({ x, y: 10, width: 800, height: 600 }, [primary]), true);
  assert.equal(isReachable({ x: x + 1, y: 10, width: 800, height: 600 }, [primary]), false);
});

test('la barra de título pegada al borde inferior no es alcanzable', () => {
  assert.equal(isReachable({ x: 100, y: primary.height - 10, width: 800, height: 600 }, [primary]), false);
});
