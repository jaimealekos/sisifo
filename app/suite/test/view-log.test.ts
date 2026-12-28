// Pruebas de la traducción de fallos de vistas a líneas del registro (lógica pura).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isErrorConsoleLevel, isRelevantLoadFailure, viewLabel } from '../src/view-log.ts';

test('viewLabel distingue el rail de las apps', () => {
  assert.equal(viewLabel('rail', 'rail'), 'vista del rail');
  assert.equal(viewLabel('app', 'memento'), 'vista de «memento»');
  assert.equal(viewLabel('app', 'codice'), 'vista de «codice»');
});

test('solo el nivel error de consola se registra, en sus dos formas', () => {
  assert.equal(isErrorConsoleLevel('error'), true);
  assert.equal(isErrorConsoleLevel(3), true);
  assert.equal(isErrorConsoleLevel('warning'), false);
  assert.equal(isErrorConsoleLevel('info'), false);
  assert.equal(isErrorConsoleLevel('debug'), false);
  assert.equal(isErrorConsoleLevel(2), false);
  assert.equal(isErrorConsoleLevel(undefined), false);
});

test('did-fail-load solo importa en el frame principal y si no es ERR_ABORTED', () => {
  assert.equal(isRelevantLoadFailure(-6, true), true);
  assert.equal(isRelevantLoadFailure(-105, true), true);
  // ERR_ABORTED: navegación normal cancelada.
  assert.equal(isRelevantLoadFailure(-3, true), false);
  // Un subframe que falla no tumba la vista.
  assert.equal(isRelevantLoadFailure(-6, false), false);
  assert.equal(isRelevantLoadFailure(-3, false), false);
});
