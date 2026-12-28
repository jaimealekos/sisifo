// Prueba del adaptador de diálogo de `module-electron.ts`: sin ventana llama al diálogo de un
// argumento; con ventana le pasa la ventana y las opciones. Sin Electron (solo tipos).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderDialog } from '../src/module-electron.ts';
import type { DialogLike } from '../src/module-electron.ts';

interface FakeDialog {
  dialog: DialogLike;
  calls: unknown[][];
}

function fakeDialog(): FakeDialog {
  const calls: unknown[][] = [];
  const dialog = {
    showOpenDialog: async (...args: unknown[]) => {
      calls.push(args);
      return { canceled: true, filePaths: [] as string[] };
    },
  };
  return { dialog: dialog as unknown as DialogLike, calls };
}

test('sin ventana llama al diálogo con solo las opciones', async () => {
  const fake = fakeDialog();
  const show = folderDialog(fake.dialog);

  const result = await show(null, { title: 'Elegir carpeta de tareas', properties: ['openDirectory', 'createDirectory'] });

  assert.deepEqual(result, { canceled: true, filePaths: [] });
  assert.deepEqual(fake.calls, [[{ title: 'Elegir carpeta de tareas', properties: ['openDirectory', 'createDirectory'] }]]);
});

test('con ventana le pasa la ventana y las opciones', async () => {
  const fake = fakeDialog();
  const show = folderDialog(fake.dialog);
  const win = { id: 7 };

  await show(win, { title: 't', properties: ['openDirectory'] });

  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0]!.length, 2);
  assert.equal(fake.calls[0]![0], win);
  assert.deepEqual(fake.calls[0]![1], { title: 't', properties: ['openDirectory'] });
});
