// Pruebas de la activación de la primera app elegida en la bienvenida.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFirstActivation } from '../src/first-activation.ts';

test('activa la primera app en cuanto está lista', () => {
  const first = createFirstActivation();
  first.request('a');
  assert.equal(first.afterLaunch('a', 'starting', null), null);
  assert.equal(first.afterLaunch('a', 'ready', null), 'a');
});

test('si la primera app espera a sus carpetas, se activa para enseñar la espera', () => {
  const first = createFirstActivation();
  first.request('a');
  assert.equal(first.afterLaunch('a', 'waiting', null), 'a');
});

test('no pisa la app que el usuario ya ha pulsado', () => {
  const first = createFirstActivation();
  first.request('a');
  assert.equal(first.afterLaunch('a', 'ready', 'b'), null);
  assert.equal(first.afterLaunch('a', 'ready', null), null);
});

test('solo activa la app pedida y clear cancela la espera', () => {
  const first = createFirstActivation();
  first.request('a');
  assert.equal(first.afterLaunch('b', 'ready', null), null);
  assert.equal(first.afterLaunch('a', 'ready', null), 'a');
  first.request('a');
  first.clear();
  assert.equal(first.afterLaunch('a', 'ready', null), null);
});
