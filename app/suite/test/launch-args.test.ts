// Pruebas de los argumentos de arranque y de la construcción de --accion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionArg, parseLaunch, type LaunchApp, type LaunchContext } from '../src/launch-args.ts';

const APPS: readonly LaunchApp[] = [
  { id: 'memento', trayEntries: [{ id: 'event', label: 'Evento' }, { id: 'note', label: 'Nota' }] },
  { id: 'codice', trayEntries: [{ id: 'note', label: 'Nota' }] },
  { id: 'todo', trayEntries: [{ id: 'task', label: 'Tarea' }] },
  { id: 'gmail', trayEntries: [] },
  { id: 'contactos', trayEntries: [{ id: 'contact', label: 'Contacto' }] },
];

const context = (exists: (path: string) => boolean = () => true): LaunchContext => ({ apps: APPS, exists });

test('lee --accion de una entrada conocida de una app', () => {
  assert.deepEqual(parseLaunch(['Sisifo.exe', '--accion=memento:event'], context()), {
    kind: 'command',
    appId: 'memento',
    entryId: 'event',
  });
  assert.deepEqual(parseLaunch(['--accion=contactos:contact'], context()), {
    kind: 'command',
    appId: 'contactos',
    entryId: 'contact',
  });
});

test('rechaza --accion con apps o entradas desconocidas y valores raros', () => {
  for (const bad of [
    '--accion=x:y',
    '--accion=memento:desconocida',
    '--accion=memento:',
    '--accion=:event',
    '--accion=memento:event:extra',
    '--accion=memento:event;calc',
    '--accion=MEMENTO:event',
  ]) {
    assert.equal(parseLaunch([bad], context()), null);
  }
});

test('abre .ics y .vcf existentes en Memento y Contactos', () => {
  const seen: string[] = [];
  const ctx = context((path) => {
    seen.push(path);
    return path === 'C:\\notas\\reunion.ICS' || path === 'C:\\notas\\ana.VCF';
  });
  assert.deepEqual(parseLaunch(['Sisifo.exe', 'C:\\notas\\reunion.ICS'], ctx), {
    kind: 'open',
    appId: 'memento',
    target: 'C:\\notas\\reunion.ICS',
  });
  assert.deepEqual(parseLaunch(['Sisifo.exe', 'C:\\notas\\ana.VCF'], ctx), {
    kind: 'open',
    appId: 'contactos',
    target: 'C:\\notas\\ana.VCF',
  });
  assert.equal(parseLaunch(['Sisifo.exe', 'C:\\notas\\no-existe.ics'], ctx), null);
  assert.deepEqual(seen, ['C:\\notas\\reunion.ICS', 'C:\\notas\\ana.VCF', 'C:\\notas\\no-existe.ics']);
});

test('ignora rutas UNC, traversal y cualquier otro argumento', () => {
  assert.equal(parseLaunch(['\\\\servidor\\carpeta\\reunion.ics'], context()), null);
  assert.equal(parseLaunch(['//servidor/carpeta/reunion.ics'], context()), null);
  assert.equal(parseLaunch(['/\\servidor\\carpeta\\reunion.ics'], context()), null);
  assert.equal(parseLaunch(['C:\\notas\\..\\secreto.ics'], context()), null);
  assert.equal(parseLaunch(['C:\\notas\\reunion.txt'], context()), null);
  assert.equal(parseLaunch(['https://ejemplo.test'], context()), null);
  assert.equal(parseLaunch(['--otro=valor'], context()), null);
});

test('acepta mailto válidos y rechaza campos raros', () => {
  for (const good of [
    'mailto:ana@example.com',
    'mailto:ana@example.com,luis@example.com?cc=jefa@example.com&subject=Hola&body=Texto',
    'mailto:?subject=Solo%20asunto',
    'MAILTO:ana@example.com?to=luis@example.com',
    "mailto:ana@example.com?subject=L'hora&body=Hola%0D%0A%09Adi%C3%B3s",
  ]) {
    assert.deepEqual(parseLaunch([good], context()), { kind: 'open', appId: 'gmail', target: good });
  }
  for (const bad of [
    'mailto:',
    'mailto:no-es-correo',
    'mailto:ana@example.com?attach=C:\\secreto',
    'mailto:ana@example.com?subject=Hola%0D%0AAdjunto',
    'mailto:ana@example.com?subject=Hola&subject=Otra',
    'mailto:ana@example.com?body=Hola%00',
    'mailto:ana@example.com?subject=%ZZ',
    'mailto:ana@example.com?to=',
    'mailto:ana@example.com#fragmento',
    'mailto:ana@example.com cuerpo',
  ]) {
    assert.equal(parseLaunch([bad], context()), null, bad);
  }
});

test('construye --accion y rechaza ids no válidos', () => {
  assert.equal(actionArg('memento', 'event'), '--accion=memento:event');
  assert.deepEqual(parseLaunch([actionArg('todo', 'task')], context()), {
    kind: 'command',
    appId: 'todo',
    entryId: 'task',
  });
  const invalid: Array<[string, string]> = [
    ['Memento', 'event'],
    ['', 'event'],
    ['memento', 'con:dos'],
    ['memento', 'con espacio'],
  ];
  for (const [appId, entryId] of invalid) {
    assert.throws(() => actionArg(appId, entryId), /no es válida/);
  }
});
