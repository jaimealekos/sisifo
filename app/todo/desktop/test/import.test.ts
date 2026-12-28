// Importación de tareas en el proceso principal: lectura de CSV/JSON/ZIP, límite de tamaño
// descomprimido, detección de formato y diálogo de `TodoHost.pickImport`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { MAX_IMPORT_BYTES, parseImportFiles, readImportFiles } from '../src/host/import.ts';
import { TodoHost } from '../src/host/host.ts';
import type { HostEnv } from '../src/host/host.ts';

async function tempDir(t: TestContext, prefix = 'todo-import-'): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipSpec {
  name: string;
  text: string;
  deflate?: boolean;
}

/** ZIP mínimo (método almacenado o deflate) para las pruebas. */
function buildZip(entries: readonly ZipSpec[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.text, 'utf8');
    const compressed = entry.deflate === true ? deflateRawSync(raw) : raw;
    const method = entry.deflate === true ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    central.push(centralHeader, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuffer, end]);
}

const TODOIST_CSV =
  'TYPE,CONTENT,DESCRIPTION,PRIORITY,DATE,STATUS\r\n' +
  'task,Comprar pan,Nota,1,2026-01-02,\r\n' +
  'task,Pagar luz,,2,,completed\r\n';
const GOOGLE_JSON = JSON.stringify([
  { title: 'Personal', tasks: [{ title: 'Leche', due: '2026-01-02' }, { title: 'Pagar', status: 'completed' }] },
]);

test('lee CSV, Tasks.json y varios ficheros; suma listas, tareas y descartes', async (t) => {
  const dir = await tempDir(t);
  const csvFile = join(dir, 'Proyecto.csv');
  const jsonFile = join(dir, 'Tasks.json');
  await writeFile(csvFile, TODOIST_CSV, 'utf8');
  await writeFile(jsonFile, GOOGLE_JSON, 'utf8');

  const files = await readImportFiles([csvFile, jsonFile]);
  assert.deepEqual(files.map((file) => file.name), ['Proyecto.csv', 'Tasks.json']);
  const result = parseImportFiles(files, () => crypto.randomUUID());
  assert.deepEqual(result.summary, { lists: 2, tasks: 4, discarded: { dates: 2, notes: 1 } });
  assert.deepEqual(result.lists.map((list) => list.title), ['Proyecto', 'Personal']);
  assert.equal(result.lists[0]!.tasks[0]!.urgent, true);
  assert.equal(result.lists[0]!.tasks[1]!.done, true);
  assert.equal(result.lists[1]!.tasks[1]!.done, true);
});

test('abre un ZIP con CSV o Tasks.json dentro, incluso en subcarpetas y con deflate', async (t) => {
  const dir = await tempDir(t);
  const zipCsv = join(dir, 'backup.zip');
  await writeFile(
    zipCsv,
    buildZip([
      { name: 'docs/leer.txt', text: 'ignorar' },
      { name: 'backup/Proyecto.csv', text: TODOIST_CSV, deflate: true },
    ]),
  );
  const resultCsv = parseImportFiles(await readImportFiles([zipCsv]), () => crypto.randomUUID());
  assert.deepEqual(resultCsv.lists.map((list) => list.title), ['Proyecto']);
  assert.equal(resultCsv.summary.tasks, 2);

  const zipJson = join(dir, 'takeout.zip');
  await writeFile(
    zipJson,
    buildZip([{ name: 'Takeout/Tasks/Tasks.json', text: GOOGLE_JSON, deflate: true }]),
  );
  const resultJson = parseImportFiles(await readImportFiles([zipJson]), () => crypto.randomUUID());
  assert.deepEqual(resultJson.lists.map((list) => list.title), ['Personal']);
  assert.equal(resultJson.summary.tasks, 2);
});

test('lo que no son tareas no cuenta para el límite del ZIP', async (t) => {
  const zip = join(await tempDir(t), 'takeout.zip');
  const photo = { name: 'Takeout/Fotos/playa.jpg', text: 'x'.repeat(5000), deflate: true };
  await writeFile(zip, buildZip([photo, { name: 'Proyecto.csv', text: TODOIST_CSV }]));
  assert.equal((await readImportFiles([zip], 4000)).length, 1);
});

test('un ZIP que supera el límite descomprimido se rechaza con un mensaje claro', async (t) => {
  const dir = await tempDir(t);
  const zip = join(dir, 'enorme.zip');
  await writeFile(
    zip,
    buildZip([{ name: 'Proyecto.csv', text: TODOIST_CSV.repeat(20), deflate: true }]),
  );
  await assert.rejects(readImportFiles([zip], 100), /supera el límite de/);
  assert.ok(MAX_IMPORT_BYTES >= 1024 * 1024);
});

test('formato no admitido, ZIP sin tareas y fichero inexistente dan error explicativo', async (t) => {
  const dir = await tempDir(t);
  const other = join(dir, 'notas.txt');
  await writeFile(other, 'hola', 'utf8');
  await assert.rejects(readImportFiles([other]), /no es un CSV de Todoist/);

  const emptyZip = join(dir, 'vacio.zip');
  await writeFile(emptyZip, buildZip([{ name: 'foto.jpg', text: 'x' }]));
  await assert.rejects(readImportFiles([emptyZip]), /no contiene tareas/);

  await assert.rejects(readImportFiles([join(dir, 'no-existe.csv')]), /No se encontró el fichero/);

  const wrongCsv = join(dir, 'otro.csv');
  await writeFile(wrongCsv, 'Name,Email\nAna,ana@example.com\n', 'utf8');
  await assert.rejects(
    async () => parseImportFiles(await readImportFiles([wrongCsv]), () => crypto.randomUUID()),
    /TYPE.*CONTENT/,
  );
});

test('parseImportFiles rechaza CSV de Todoist de otro formato con el error de core', async () => {
  assert.throws(
    () => parseImportFiles([{ name: 'otro.csv', text: 'Name,Email\n' }], () => crypto.randomUUID()),
    /TYPE.*CONTENT/,
  );
});

test('TodoHost.pickImport: cancelar devuelve null; elegidos se leen y resumen', async (t) => {
  const dataDir = await tempDir(t);
  const dir = await tempDir(t, 'todo-import-files-');
  const csvFile = join(dir, 'Casa.csv');
  await writeFile(csvFile, 'TYPE,CONTENT\ntask,Leche\nnote,Una nota\n', 'utf8');

  const cancelEnv: HostEnv = {
    dataDir,
    embedded: false,
    appVersion: '0.1.0',
    setLoginItem: () => {},
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  };
  const cancelHost = await TodoHost.create(cancelEnv);
  t.after(async () => {
    await cancelHost.stop();
  });
  assert.equal(await cancelHost.pickImport(null), null);

  const dialogs: unknown[] = [];
  const host = await TodoHost.create({
    ...cancelEnv,
    showOpenDialog: async (_win, options) => {
      dialogs.push(options);
      return { canceled: false, filePaths: [csvFile] };
    },
  });
  t.after(async () => {
    await host.stop();
  });
  const result = await host.pickImport(null);
  assert.ok(result !== null);
  assert.deepEqual(result.summary, { lists: 1, tasks: 1, discarded: { dates: 0, notes: 1 } });
  assert.deepEqual(result.lists.map((list) => list.title), ['Casa']);
  assert.equal((dialogs[0] as { properties: string[] }).properties.includes('multiSelections'), true);
});

test('en un ZIP de Google se ignoran los CSV ajenos y se importan las tareas', async (t) => {
  const zip = join(await tempDir(t), 'takeout.zip');
  await writeFile(
    zip,
    buildZip([
      { name: 'Takeout/Drive/gastos.csv', text: 'fecha,importe\r\n1,2\r\n' },
      { name: 'otros/lista.csv', text: 'a,b\r\n1,2\r\n' },
      { name: 'Takeout/Tasks/Tasks.json', text: GOOGLE_JSON },
    ]),
  );
  const result = parseImportFiles(await readImportFiles([zip]), () => crypto.randomUUID());
  assert.deepEqual(result.lists.map((list) => list.title), ['Personal']);
});
