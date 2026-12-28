import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCommands, matchShortcut } from '../../src/shell/commands.ts';

const VISIBLE_NAMES = [
  'Abrir selector rápido',
  'Nota nueva',
  'Carpeta nueva',
  'Cambiar entre edición y lectura',
  'Buscar en el vault',
  'Historial de versiones de esta nota',
  'Exportar a PDF',
  'Cerrar pestaña',
  'Pestaña nueva',
  'Plegar barra lateral izquierda',
  'Mostrar barra lateral derecha',
  'Cambiar de vault',
  'Gestionar vaults',
  'Cerrar vault',
  'Sincronizar ahora',
  'Abrir estado de sincronización',
  'Abrir ajustes',
  'Modo oscuro',
  'Modo claro',
  'Recargar tema',
  'Copiar ruta de la nota',
  'Eliminar nota',
];

test('createCommands: sin ids ni atajos repetidos', () => {
  const commands = createCommands();
  const ids = new Set(commands.map((command) => command.id));
  assert.equal(ids.size, commands.length, 'hay ids repetidos');
  const shortcuts = commands.map((command) => command.shortcut).filter((s): s is string => s !== undefined);
  assert.equal(new Set(shortcuts).size, shortcuts.length, 'hay atajos repetidos');
});

test('createCommands: los no ocultos son los del diseño más el estado de sincronización', () => {
  const visible = createCommands().filter((command) => command.hidden !== true);
  assert.deepEqual(
    visible.map((command) => command.name),
    VISIBLE_NAMES,
  );
});

test('createCommands: «Abrir estado de sincronización» llama a openSyncView', () => {
  let opened = 0;
  const command = createCommands().find((candidate) => candidate.id === 'sync:view');
  assert.ok(command !== undefined);
  command.run({ openSyncView: () => (opened += 1) } as unknown as import('../../src/shell/commands.ts').CommandContext);
  assert.equal(opened, 1);
});

test('matchShortcut: Ctrl+Mayús+F abre la búsqueda', () => {
  const commands = createCommands();
  const found = matchShortcut(
    { key: 'F', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false },
    commands,
  );
  assert.equal(found?.id, 'search:open');
});

test('matchShortcut: metaKey equivale a Ctrl (iPad con teclado)', () => {
  const commands = createCommands();
  const found = matchShortcut(
    { key: 'F', ctrlKey: false, metaKey: true, shiftKey: true, altKey: false },
    commands,
  );
  assert.equal(found?.id, 'search:open');
});

test('matchShortcut: Ctrl+9, Ctrl+0 y Ctrl+Mayús+L', () => {
  const commands = createCommands();
  assert.equal(
    matchShortcut({ key: '9', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }, commands)?.id,
    'tab:goto-last',
  );
  assert.equal(
    matchShortcut({ key: '0', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }, commands)?.id,
    'zoom:reset',
  );
  assert.equal(
    matchShortcut({ key: 'L', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }, commands)?.id,
    'sidebar:toggle-left',
  );
});
