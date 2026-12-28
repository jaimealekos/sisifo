// Pruebas del menú de la bandeja: el modelo es puro y se comprueba sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trayMenuModel } from '../src/tray.ts';

const ENTRIES = [
  { id: 'new-event', label: 'Nuevo evento' },
  { id: 'sync', label: 'Sincronizar ahora' },
];

test('el menú tiene las acciones de la app entre abrir y salir, con un separador', () => {
  assert.deepEqual(trayMenuModel(ENTRIES), [
    { id: 'open', label: 'Abrir Memento' },
    { id: 'new-event', label: 'Nuevo evento' },
    { id: 'sync', label: 'Sincronizar ahora' },
    { separator: true },
    { id: 'quit', label: 'Salir' },
  ]);
});

test('tiene cinco entradas, un solo separador y termina en «Salir»', () => {
  const entries = trayMenuModel(ENTRIES);
  assert.equal(entries.length, 5);
  assert.equal(entries.filter((entry) => 'separator' in entry).length, 1);
  assert.notEqual((entries[0] as { id: string }).id, 'quit');
  assert.equal((entries.at(-1) as { id: string }).id, 'quit');
});

test('sin acciones de app queda abrir, separador y salir', () => {
  assert.deepEqual(trayMenuModel([]), [
    { id: 'open', label: 'Abrir Memento' },
    { separator: true },
    { id: 'quit', label: 'Salir' },
  ]);
});
