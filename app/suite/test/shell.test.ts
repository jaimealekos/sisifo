// Pruebas de la lógica pura del shell: activación de vistas y atajos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activateView, appViewVisible, isRailSender, parseWindowAction, shortcutAction } from '../src/shell.ts';
import type { ShellAppSpec, ViewHandle } from '../src/shell.ts';

function fakeView(): ViewHandle & { visible: boolean; focused: boolean } {
  return {
    visible: true,
    focused: false,
    setVisible(visible) {
      this.visible = visible;
    },
    focus() {
      this.focused = true;
    },
  };
}

test('activate muestra una vista, oculta el resto y le da el foco', () => {
  const a = fakeView();
  const b = fakeView();
  const views = new Map<string, ViewHandle>([
    ['a', a],
    ['b', b],
  ]);
  assert.equal(activateView(views, 'a'), true);
  assert.equal(a.visible, true);
  assert.equal(b.visible, false);
  assert.equal(a.focused, true);
  assert.equal(b.focused, false);
});

test('activate con un id desconocido no cambia nada', () => {
  const a = fakeView();
  a.visible = false;
  const views = new Map<string, ViewHandle>([['a', a]]);
  assert.equal(activateView(views, 'z'), false);
  assert.equal(a.visible, false);
  assert.equal(a.focused, false);
});

test('solo la app «ready» enseña su vista; el resto manda la suite', () => {
  assert.equal(appViewVisible('ready'), true);
  assert.equal(appViewVisible('starting'), false);
  assert.equal(appViewVisible('locked'), false);
  assert.equal(appViewVisible('error'), false);
});

const APP_IDS = ['memento', 'codice'] as const;

test('Alt+n cambia a la app n y fuera de rango no hace nada', () => {
  assert.deepEqual(shortcutAction({ type: 'keyDown', key: '1', alt: true, control: false }, APP_IDS), {
    kind: 'activate',
    id: 'memento',
  });
  assert.deepEqual(shortcutAction({ type: 'keyDown', key: '2', alt: true, control: false }, APP_IDS), {
    kind: 'activate',
    id: 'codice',
  });
  assert.equal(shortcutAction({ type: 'keyDown', key: '3', alt: true, control: false }, APP_IDS), null);
});

test('Alt+0 abre la búsqueda; con Ctrl (AltGr) no', () => {
  assert.deepEqual(shortcutAction({ type: 'keyDown', key: '0', alt: true, control: false }, APP_IDS), { kind: 'search' });
  assert.equal(shortcutAction({ type: 'keyDown', key: '0', alt: true, control: true }, APP_IDS), null);
});

test('Ctrl+↓ y Ctrl+↑ recorren las apps en el orden del rail y dan la vuelta', () => {
  const ids = ['gmail', 'memento', 'codice', 'todo'];
  const press = (key: string, active: string | null) =>
    shortcutAction({ type: 'keyDown', key, alt: false, control: true, shift: false }, ids, active);
  assert.deepEqual(press('ArrowDown', 'gmail'), { kind: 'activate', id: 'memento' });
  assert.deepEqual(press('ArrowUp', 'codice'), { kind: 'activate', id: 'memento' });
  assert.deepEqual(press('ArrowDown', 'todo'), { kind: 'activate', id: 'gmail' });
  assert.deepEqual(press('ArrowUp', 'gmail'), { kind: 'activate', id: 'todo' });
  assert.deepEqual(press('ArrowDown', null), { kind: 'activate', id: 'gmail' });
});

test('las flechas sin Ctrl, con Mayús o con Alt siguen siendo de la app', () => {
  const press = (alt: boolean, control: boolean, shift: boolean) =>
    shortcutAction({ type: 'keyDown', key: 'ArrowDown', alt, control, shift }, APP_IDS, 'memento');
  assert.equal(press(false, false, false), null);
  assert.equal(press(false, true, true), null);
  assert.equal(press(true, false, false), null);
  assert.equal(press(true, true, false), null);
});

test('Ctrl+F6 lleva el foco al rail', () => {
  assert.deepEqual(shortcutAction({ type: 'keyDown', key: 'F6', alt: false, control: true }, APP_IDS), {
    kind: 'focus-rail',
  });
});

test('cada app declara si su vista puede alojar invitadas', () => {
  const gmail: ShellAppSpec = { id: 'gmail', rendererIndex: 'g.html', preload: 'p.cjs', webviewTag: true };
  const memento: ShellAppSpec = { id: 'memento', rendererIndex: 'm.html', preload: 'p.cjs', webviewTag: false };
  assert.equal(gmail.webviewTag, true);
  assert.equal(memento.webviewTag, false);
});

test('parseWindowAction acepta solo las acciones de ventana conocidas', () => {
  assert.equal(parseWindowAction('minimize'), 'minimize');
  assert.equal(parseWindowAction('maximize'), 'maximize');
  assert.equal(parseWindowAction('close'), 'close');
  assert.equal(parseWindowAction('destroy'), null);
  assert.equal(parseWindowAction(undefined), null);
  assert.equal(parseWindowAction({ action: 'close' }), null);
});

test('isRailSender solo acepta el frame principal del rail', () => {
  const rail = { webContents: { id: 1 }, mainFrame: { id: 'frame' } };
  assert.equal(isRailSender(rail.webContents, rail.mainFrame, rail), true);
  // Otro remitente (una app, por ejemplo): rechazado.
  assert.equal(isRailSender({ id: 2 }, rail.mainFrame, rail), false);
  // Un subframe del propio rail: rechazado.
  assert.equal(isRailSender(rail.webContents, { id: 'sub' }, rail), false);
  assert.equal(isRailSender(null, null, rail), false);
});

test('los atajos ignoran otros eventos y combinaciones', () => {
  assert.equal(shortcutAction({ type: 'keyUp', key: '1', alt: true, control: false }, APP_IDS), null);
  assert.equal(shortcutAction({ type: 'keyDown', key: 'a', alt: true, control: false }, APP_IDS), null);
  // AltGr en teclado español llega como Ctrl+Alt: no debe cambiar de app.
  assert.equal(shortcutAction({ type: 'keyDown', key: '1', alt: true, control: true }, APP_IDS), null);
  assert.equal(shortcutAction({ type: 'keyDown', key: 'F6', alt: false, control: false }, APP_IDS), null);
});
