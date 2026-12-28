// Pruebas del registro de apps: invariantes de ids, búsqueda, apps activas y coherencia de `create()`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICON_NAMES } from '@suite/ui';
import { APPS, enabledApps, findApp, loginItemRemoval, validateApps, MAX_APPS } from '../src/registry.ts';
import type { AppEntry } from '../src/registry.ts';
import type { AppModule } from '../src/suite-contract.ts';

/** Módulo de app mínimo para inyectar en las pruebas del validador. */
function fakeModule(id: string): AppModule {
  return {
    id,
    schemes: [],
    trayEntries: [],
    workFolders: async () => [],
    start: async () => {},
    command: () => {},
    windowFocused: () => {},
    maximizedChanged: () => {},
    beforeQuit: async () => {},
    stop: async () => {},
  };
}

/** Entrada de registro mínima para inyectar en las pruebas del validador. */
function fakeEntry(id: string, extra: Partial<AppEntry> = {}): AppEntry {
  return {
    id,
    name: id,
    icon: 'square',
    role: 'Prueba',
    titlebarHeight: 44,
    dataDirName: id,
    repo: id,
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    create: () => fakeModule(id),
    ...extra,
  };
}

test('los ids del registro son únicos y en minúsculas', () => {
  const ids = APPS.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]*$/);
  assert.ok(APPS.length <= MAX_APPS);
});

test('findApp encuentra una app y devuelve undefined si no existe', () => {
  const first = APPS[0];
  assert.ok(first !== undefined);
  assert.equal(findApp(first.id), first);
  assert.equal(findApp('no-existe'), undefined);
});

test('create() de cada entrada devuelve un módulo con el mismo id, sin llamar a start', () => {
  for (const entry of APPS) {
    const module = entry.create();
    assert.equal(module.id, entry.id);
    assert.equal(typeof module.start, 'function');
  }
});

test('Correo (id gmail) es la primera app, con icono mail, datos propios y webviewTag', () => {
  const gmail = findApp('gmail');
  assert.ok(gmail !== undefined);
  assert.equal(gmail.name, 'Correo');
  assert.equal(gmail.icon, 'mail');
  assert.equal(gmail.role, 'Correo web, una o varias cuentas');
  assert.deepEqual(gmail.setup, { command: 'accounts', label: 'Cuentas…' });
  assert.equal(gmail.dataDirName, 'Gmail');
  assert.equal(gmail.webviewTag, true);
  assert.equal(APPS[0]?.id, 'gmail');
  assert.equal(gmail.create().id, 'gmail');
  assert.equal(loginItemRemoval(gmail), null);
});

test('cada app declara su papel y la configuración que ofrece', () => {
  assert.deepEqual(
    APPS.map((entry) => [entry.id, entry.role]),
    [
      ['gmail', 'Correo web, una o varias cuentas'],
      ['memento', 'Agenda'],
      ['codice', 'Notas'],
      ['todo', 'Lista de tareas'],
      ['contactos', 'Contactos de todas tus cuentas'],
    ],
  );
  assert.deepEqual(findApp('memento')?.setup, { command: 'add-calendar', label: 'Añadir calendario…' });
  assert.equal(findApp('codice')?.setup, undefined);
  assert.equal(findApp('todo')?.setup, undefined);
  assert.deepEqual(findApp('contactos')?.setup, { command: 'add-account', label: 'Añadir cuenta…' });
});

test('ninguna entrada declara ejecutable independiente ni AUMID', () => {
  for (const entry of APPS) {
    assert.equal(entry.standaloneExe, undefined);
    assert.equal(entry.loginItemName, undefined);
  }
});

test('To-do es la cuarta app (Alt+4) con su icono y datos', () => {
  const todo = findApp('todo');
  assert.ok(todo !== undefined);
  assert.equal(todo.name, 'To-do');
  assert.equal(todo.icon, 'list-checks');
  assert.equal(todo.dataDirName, 'To-do');
  assert.equal(APPS[3]?.id, 'todo');
  assert.equal(todo.create().id, 'todo');
});

test('ICON_NAMES incluye los iconos mail y list-checks', () => {
  assert.ok(ICON_NAMES.includes('mail'));
  assert.ok(ICON_NAMES.includes('list-checks'));
});

test('el orden del rail es Gmail, Memento, Codice, To-do y Contactos', () => {
  assert.deepEqual(APPS.map((entry) => entry.id), ['gmail', 'memento', 'codice', 'todo', 'contactos']);
  assert.equal(APPS[1]?.id, 'memento');
  assert.equal(APPS[2]?.id, 'codice');
  assert.equal(APPS[3]?.id, 'todo');
});

test('ninguna otra app puede alojar invitadas', () => {
  for (const id of ['memento', 'codice', 'todo', 'contactos']) {
    assert.notEqual(findApp(id)?.webviewTag, true);
  }
});

test('validateApps rechaza ids repetidos', () => {
  assert.throws(() => validateApps([fakeEntry('memento'), fakeEntry('memento')]), /repetido/);
});

test('validateApps rechaza ids que no son minúsculas', () => {
  assert.throws(() => validateApps([fakeEntry('Memento')]), /no es válido/);
});

test('validateApps rechaza más de MAX_APPS entradas', () => {
  const many = Array.from({ length: MAX_APPS + 1 }, (_value, index) => fakeEntry(`app-${index}`));
  assert.throws(() => validateApps(many), /máximo/);
});

test('loginItemRemoval sigue funcionando con los campos opcionales antiguos', () => {
  const memento = fakeEntry('memento', {
    standaloneExe: 'C:\\sisifo\\Apps\\memento\\Memento.exe',
    loginItemName: 'com.jaimealekos.memento',
  });
  assert.deepEqual(loginItemRemoval(memento), {
    path: 'C:\\sisifo\\Apps\\memento\\Memento.exe',
    name: 'com.jaimealekos.memento',
  });
  assert.equal(loginItemRemoval(fakeEntry('codice')), null);
  assert.equal(loginItemRemoval(fakeEntry('otra', { loginItemName: 'x' })), null);
});

test('enabledApps conserva el orden de APPS e ignora ids desconocidos', () => {
  assert.deepEqual(
    enabledApps(APPS, ['memento', 'desconocida']).map((entry) => entry.id),
    ['gmail', 'codice', 'todo', 'contactos'],
  );
  assert.deepEqual(
    enabledApps(APPS, []).map((entry) => entry.id),
    ['gmail', 'memento', 'codice', 'todo', 'contactos'],
  );
});

test('enabledApps devuelve todas si la lista de quitadas dejaría la suite vacía', () => {
  assert.deepEqual(
    enabledApps(APPS, APPS.map((entry) => entry.id)).map((entry) => entry.id),
    ['gmail', 'memento', 'codice', 'todo', 'contactos'],
  );
});

test('cada app trae las piezas opcionales que la suite da por hechas', () => {
  // Son opcionales en el contrato: si falta una, nada falla y la función se queda vacía en silencio.
  const required: Record<string, Array<keyof ReturnType<(typeof APPS)[number]['create']>>> = {
    gmail: ['openTarget', 'flush'],
    memento: ['search', 'openResult', 'openTarget', 'seedDemo'],
    codice: ['search', 'openResult', 'flush', 'backupFolders', 'relocateFolders', 'seedDemo'],
    todo: ['search', 'openResult', 'backupFolders', 'relocateFolders', 'seedDemo'],
    contactos: ['search', 'openResult', 'openTarget', 'seedDemo'],
  };
  for (const entry of APPS) {
    const module = entry.create();
    const missing = (required[entry.id] ?? []).filter((name) => typeof module[name] !== 'function');
    assert.ok(required[entry.id] !== undefined, `${entry.id}: falta su lista en esta prueba`);
    assert.deepEqual(missing, [], entry.id);
  }
});
