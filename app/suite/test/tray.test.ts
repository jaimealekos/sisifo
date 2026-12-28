// Pruebas de la plantilla del menú de la bandeja (pura, sin Electron).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MenuItemConstructorOptions } from 'electron';
import { buildMenuTemplate } from '../src/tray.ts';
import type { SuiteTrayDeps } from '../src/tray.ts';

function click(item: MenuItemConstructorOptions): void {
  (item.click as unknown as (() => void) | undefined)?.();
}

function submenuOf(item: MenuItemConstructorOptions): MenuItemConstructorOptions[] {
  return item.submenu as MenuItemConstructorOptions[];
}

test('la plantilla tiene submenús por app y las acciones esperadas', () => {
  const calls: string[] = [];
  const deps: SuiteTrayDeps = {
    apps: [
      {
        id: 'memento',
        name: 'Memento',
        trayEntries: [
          { id: 'new-event', label: 'Nuevo evento' },
          { id: 'today', label: 'Hoy' },
        ],
      },
      { id: 'codice', name: 'Codice', trayEntries: [] },
    ],
    iconPath: 'x',
    toggleWindow: () => calls.push('toggle'),
    activate: (id) => calls.push(`activate:${id}`),
    command: (appId, entryId) => calls.push(`command:${appId}:${entryId}`),
    quit: () => calls.push('quit'),
  };

  const template = buildMenuTemplate(deps);
  assert.equal(template.length, 5);
  assert.equal(template[0]?.label, 'Mostrar Sísifo');

  const memento = submenuOf(template[1] as MenuItemConstructorOptions);
  assert.equal(template[1]?.label, 'Memento');
  assert.deepEqual(
    memento.map((item) => item.label),
    ['Abrir Memento', 'Nuevo evento', 'Hoy'],
  );

  const codice = submenuOf(template[2] as MenuItemConstructorOptions);
  assert.deepEqual(
    codice.map((item) => item.label),
    ['Abrir Codice'],
  );

  assert.equal(template[3]?.type, 'separator');
  assert.equal(template[4]?.label, 'Salir');

  click(template[0] as MenuItemConstructorOptions);
  click(memento[0] as MenuItemConstructorOptions);
  click(memento[1] as MenuItemConstructorOptions);
  click(codice[0] as MenuItemConstructorOptions);
  click(template[4] as MenuItemConstructorOptions);
  assert.deepEqual(calls, ['toggle', 'activate:memento', 'command:memento:new-event', 'activate:codice', 'quit']);
});

test('una app sin entradas solo tiene «Abrir»', () => {
  const deps: SuiteTrayDeps = {
    apps: [{ id: 'codice', name: 'Codice', trayEntries: [] }],
    iconPath: 'x',
    toggleWindow: () => {},
    activate: () => {},
    command: () => {},
    quit: () => {},
  };
  const template = buildMenuTemplate(deps);
  const submenu = submenuOf(template[1] as MenuItemConstructorOptions);
  assert.equal(submenu.length, 1);
  assert.equal(submenu[0]?.label, 'Abrir Codice');
});
