// Pruebas de la transición de la pantalla 3 durante un take-over (diseño §3.3).
import './support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextTakeOver, type TakeOverState } from '../src/take-over.ts';
import type { RailAppState } from '../../src/suite-preload.ts';

function app(over: Partial<RailAppState> = {}): RailAppState {
  return {
    id: 'codice',
    name: 'Codice',
    icon: 'notebook-pen',
    titlebarHeight: 44,
    status: { badge: 'none', detail: '' },
    locked: true,
    starting: false,
    ...over,
  };
}

const CLOSING: TakeOverState = { id: 'codice', status: 'closing', error: null };
const ERROR: TakeOverState = { id: 'codice', status: 'error', error: 'no arrancó' };

test('take-over: «Reintentar» (closing) no revive el error del intento anterior', () => {
  const withStaleError = app({ locked: false, error: 'no arrancó' });
  assert.equal(nextTakeOver(CLOSING, withStaleError), CLOSING);
});

test('take-over: «closing» pasa a «opening» cuando la app arranca', () => {
  assert.deepEqual(nextTakeOver(CLOSING, app({ locked: false, starting: true })), {
    id: 'codice',
    status: 'opening',
    error: null,
  });
});

test('take-over: «opening» muestra el error real y ofrece reintento', () => {
  const opening: TakeOverState = { id: 'codice', status: 'opening', error: null };
  assert.deepEqual(nextTakeOver(opening, app({ locked: false, error: 'puerto ocupado' })), {
    id: 'codice',
    status: 'error',
    error: 'puerto ocupado',
  });
});

test('take-over: cuando la app queda lista, la pantalla 3 desaparece', () => {
  const opening: TakeOverState = { id: 'codice', status: 'opening', error: null };
  assert.equal(nextTakeOver(opening, app({ locked: false })), null);
});

test('take-over: bloqueada en reposo se queda como está', () => {
  assert.equal(nextTakeOver(CLOSING, app({ locked: true })), CLOSING);
});

test('take-over: el mismo error no genera un estado nuevo', () => {
  assert.equal(nextTakeOver(ERROR, app({ locked: false, error: 'no arrancó' })), ERROR);
});

test('take-over: sin app desaparece la pantalla', () => {
  assert.equal(nextTakeOver(CLOSING, undefined), null);
  assert.equal(nextTakeOver(null, app()), null);
});
