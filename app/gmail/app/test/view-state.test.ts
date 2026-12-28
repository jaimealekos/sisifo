// Criterios 1 y 2 del contrato: transiciones puras y datos de la barra de título
//.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_STATE,
  OFFLINE_CODES,
  OFFLINE_RETRY_MS,
  accountDisplayName,
  headerInfo,
  reduce,
  type ViewState,
} from '../src/view-state.ts';

const loading: ViewState = INITIAL_STATE;

test('fail de una subcarga o abortada devuelve el mismo objeto', () => {
  const state: ViewState = { ...loading, phase: 'ready', loading: false };
  assert.equal(reduce(state, { type: 'fail', code: -106, description: 'sin red', isMainFrame: false }), state);
  assert.equal(reduce(state, { type: 'fail', code: -3, description: 'abortada', isMainFrame: true }), state);
});

test('fail -106 de marco principal pasa a offline con el error y sin barra', () => {
  const next = reduce(loading, { type: 'fail', code: -106, description: 'Sin conexión', isMainFrame: true });
  assert.equal(next.phase, 'offline');
  assert.equal(next.loading, false);
  assert.equal(next.error, 'Sin conexión');
});

test('fail -310 de marco principal pasa a failed', () => {
  const next = reduce(loading, { type: 'fail', code: -310, description: 'No se pudo', isMainFrame: true });
  assert.equal(next.phase, 'failed');
  assert.equal(next.loading, false);
  assert.equal(next.error, 'No se pudo');
});

test('gone pasa a crashed con el motivo', () => {
  const next = reduce(loading, { type: 'gone', reason: 'crashed' });
  assert.equal(next.phase, 'crashed');
  assert.equal(next.loading, false);
  assert.equal(next.error, 'crashed');
});

test('retry desde offline vuelve a loading sin error', () => {
  const offline = reduce(loading, { type: 'fail', code: -106, description: 'Sin conexión', isMainFrame: true });
  const next = reduce(offline, { type: 'retry' });
  assert.equal(next.phase, 'loading');
  assert.equal(next.loading, true);
  assert.equal(next.error, null);
});

test('stop-loading desde loading pasa a ready', () => {
  const next = reduce(loading, { type: 'stop-loading' });
  assert.equal(next.phase, 'ready');
  assert.equal(next.loading, false);
});

test('navigated actualiza URL y botones sin cambiar la fase', () => {
  const offline = reduce(loading, { type: 'fail', code: -106, description: 'Sin conexión', isMainFrame: true });
  const next = reduce(offline, {
    type: 'navigated',
    url: 'https://mail.google.com/mail/u/0/#inbox',
    canGoBack: true,
    canGoForward: false,
  });
  assert.equal(next.phase, 'offline');
  assert.equal(next.url, 'https://mail.google.com/mail/u/0/#inbox');
  assert.equal(next.canGoBack, true);
  assert.equal(next.canGoForward, false);
});

test('title actualiza el título', () => {
  const next = reduce(loading, { type: 'title', title: 'Recibidos (4) - a@b.c - Gmail' });
  assert.equal(next.title, 'Recibidos (4) - a@b.c - Gmail');
});

test('constantes del estado', () => {
  assert.equal(INITIAL_STATE.phase, 'loading');
  assert.equal(INITIAL_STATE.loading, true);
  assert.equal(INITIAL_STATE.error, null);
  assert.ok(OFFLINE_CODES.includes(-106));
  assert.ok(!OFFLINE_CODES.includes(-310));
  assert.equal(OFFLINE_RETRY_MS, 30_000);
});

test('headerInfo en la URL de inicio de sesión', () => {
  const state: ViewState = { ...INITIAL_STATE, url: 'https://accounts.google.com/v3/signin/identifier?x=1' };
  assert.deepEqual(headerInfo(state), {
    title: 'Inicia sesión con tu cuenta de Google',
    account: null,
  });
  const officeLogin: ViewState = {
    ...INITIAL_STATE,
    url: 'https://login.microsoftonline.com/common',
  };
  assert.deepEqual(headerInfo(officeLogin, 'office', 'Microsoft 365'), {
    title: 'Inicia sesión con tu cuenta de Microsoft 365',
    account: null,
  });
});

test('headerInfo usa el nombre del proveedor y la dirección detectada, sin calcular no leídos', () => {
  const state: ViewState = { ...INITIAL_STATE, title: 'Recibidos (4) - a@b.c - Gmail' };
  assert.deepEqual(headerInfo(state), { title: 'Gmail', account: 'a@b.c' });
  assert.deepEqual(headerInfo(state, 'outlook', 'Outlook'), { title: 'Outlook', account: 'a@b.c' });
});

test('accountDisplayName prefiere nombre, luego dirección del título y luego proveedor', () => {
  assert.equal(accountDisplayName('Casa', 'Gmail', 'Recibidos - a@b.c - Gmail'), 'Casa');
  assert.equal(accountDisplayName('', 'Gmail', 'Recibidos - a@b.c - Gmail'), 'a@b.c');
  assert.equal(accountDisplayName('  ', 'Outlook', 'Recibidos'), 'Outlook');
});
