// Pruebas del estado de la ventana: solo la parte pura (`fitWindow`), sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitWindow, MIN_HEIGHT, MIN_VISIBLE, MIN_WIDTH, type DisplayBounds } from '../src/window-state.ts';

const primary: DisplayBounds = { x: 0, y: 0, width: 1920, height: 1080 };
const secondary: DisplayBounds = { x: 1920, y: 0, width: 1600, height: 900 };

test('una posición fuera de todas las pantallas se centra en la principal', () => {
  const result = fitWindow(
    { width: 1280, height: 820, x: 9999, y: 9999, maximized: false },
    [primary, secondary],
    primary,
  );
  assert.equal(result.x, Math.round((primary.width - 1280) / 2));
  assert.equal(result.y, Math.round((primary.height - 820) / 2));
});

test('una posición en una pantalla secundaria se conserva', () => {
  const state = { width: 1280, height: 820, x: 2000, y: 100, maximized: false };
  assert.deepEqual(fitWindow(state, [primary, secondary], primary), state);
});

test('un tamaño menor que el mínimo se eleva al mínimo', () => {
  const result = fitWindow({ width: 400, height: 300, x: 10, y: 10, maximized: false }, [primary], primary);
  assert.equal(result.width, MIN_WIDTH);
  assert.equal(result.height, MIN_HEIGHT);
  assert.equal(result.x, 10);
  assert.equal(result.y, 10);
});

test('una ventana dentro de la pantalla principal no cambia', () => {
  const state = { width: 1280, height: 820, x: 100, y: 50, maximized: false };
  assert.deepEqual(fitWindow(state, [primary], primary), state);
});

test('conserva el estado maximizado al recentrar', () => {
  const result = fitWindow({ width: 1280, height: 820, x: 9999, y: 9999, maximized: true }, [primary], primary);
  assert.equal(result.maximized, true);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 820);
});

test('coordenadas negativas de un monitor quitado centran en la principal', () => {
  const result = fitWindow(
    { width: 1280, height: 820, x: -2000, y: -1500, maximized: false },
    [primary],
    primary,
  );
  assert.equal(result.x, Math.round((primary.width - 1280) / 2));
  assert.equal(result.y, Math.round((primary.height - 820) / 2));
});

test('sin pantallas centra en la principal', () => {
  const result = fitWindow(
    { width: 1280, height: 820, x: 100, y: 100, maximized: false },
    [],
    primary,
  );
  assert.equal(result.x, Math.round((primary.width - 1280) / 2));
  assert.equal(result.y, Math.round((primary.height - 820) / 2));
});

test('una ventana mayor que la pantalla se limita al área de trabajo', () => {
  const small: DisplayBounds = { x: 0, y: 0, width: 1280, height: 720 };
  const result = fitWindow({ width: 3000, height: 2000, x: 0, y: 0, maximized: false }, [small], small);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 720);
  assert.equal(result.x, 0);
  assert.equal(result.y, 0);
});

test('con menos de MIN_VISIBLE px visibles se centra en la principal', () => {
  const result = fitWindow(
    { width: 1280, height: 820, x: -(1280 - (MIN_VISIBLE - 10)), y: 0, maximized: false },
    [primary],
    primary,
  );
  assert.equal(result.x, Math.round((primary.width - 1280) / 2));
  assert.equal(result.y, Math.round((primary.height - 820) / 2));
});
