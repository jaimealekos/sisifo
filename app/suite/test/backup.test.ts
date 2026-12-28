// Copia de seguridad: crear, validar y preparar la restauración.
import assert from 'node:assert/strict';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { ZipFile } from 'yazl';
import { applyPendingRestore } from '../src/backup/apply.ts';
import { createBackup } from '../src/backup/create.ts';
import type { CreateBackupOptions } from '../src/backup/create.ts';
import { inspectBackup, prepareRestore } from '../src/backup/restore.ts';
import type { RestoreEnvironment } from '../src/backup/restore.ts';
import type { FolderMove } from '../src/suite-contract.ts';

const NOW = new Date(2026, 4, 3, 12).getTime();

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sisifo-copia-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

function put(root: string, files: Record<string, string | Buffer>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
}

/** Ficheros (con su contenido) y carpetas vacías, por ruta relativa. */
function snapshot(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const name = relative(root, path).replaceAll('\\', '/');
    if (entry.isFile()) result[name] = readFileSync(path).toString('base64');
    else if (readdirSync(path).length === 0) result[`${name}/`] = '';
  }
  return result;
}

interface World {
  base: string;
  data: string;
  notes: string;
  zip: string;
  options: CreateBackupOptions;
  env: RestoreEnvironment;
  moves: [string, readonly FolderMove[]][];
}

function world(t: TestContext): World {
  const base = tempDir(t);
  const data = join(base, 'datos');
  const notes = join(base, 'Notas año');
  const zip = join(base, 'salida', 'copia.zip');
  const moves: [string, readonly FolderMove[]][] = [];
  mkdirSync(dirname(zip));
  put(data, {
    'Sisifo/settings.json': '{"pin":null}',
    'Memento/settings.json': '{}',
    'Memento/secrets.json': 'secreto',
    'Memento/secrets.key': 'clave',
    'Codice/settings.json': '{}',
  });
  put(notes, { 'índice.md': 'ñandú', [`sub/${'largo'.repeat(40)}.md`]: Buffer.from([0, 255, 13, 10]) });
  mkdirSync(join(notes, 'vacía'));
  return {
    base,
    data,
    notes,
    zip,
    moves,
    options: {
      target: zip,
      dataRoot: data,
      workFolders: [{ app: 'Codice', path: notes }],
      includeSecrets: false,
      suiteVersion: '1.2.3',
      now: () => NOW,
    },
    env: {
      dataRoot: data,
      documentsDir: join(base, 'Documentos'),
      now: () => NOW,
      freeSpace: async () => Number.MAX_SAFE_INTEGER,
      stopApps: async () => {},
      relocate: async (app, _dir, list) => void moves.push([app, list]),
    },
  };
}

async function restore(w: World, env: RestoreEnvironment = w.env) {
  const preview = await inspectBackup(w.zip, env);
  await prepareRestore(preview, env);
  return { preview, result: applyPendingRestore(env.dataRoot) };
}

/** Nombres de las entradas, leídos del directorio central sin el módulo que se prueba. */
function zipNames(file: string): string[] {
  const bytes = readFileSync(file);
  const names: string[] = [];
  for (let at = bytes.indexOf('PK\x01\x02'); at >= 0; at = bytes.indexOf('PK\x01\x02', at + 4)) {
    names.push(bytes.toString('utf8', at + 46, at + 46 + bytes.readUInt16LE(at + 28)));
  }
  return names;
}

test('copiar y restaurar deja los mismos ficheros, byte a byte', async (t) => {
  const w = world(t);
  const before = { data: snapshot(w.data), notes: snapshot(w.notes) };
  const progress: number[] = [];
  const outcome = await createBackup({ ...w.options, includeSecrets: true, onProgress: (p) => progress.push(p.files) });
  assert.deepEqual(outcome, { status: 'done', file: w.zip, skipped: [] });
  assert.deepEqual(progress, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(!existsSync(`${w.zip}.parcial`));
  rmSync(w.notes, { recursive: true });
  writeFileSync(join(w.data, 'Codice', 'settings.json'), 'cambiado');
  const { preview, result } = await restore(w);
  assert.deepEqual(preview, {
    file: w.zip,
    createdAt: NOW,
    suiteVersion: '1.2.3',
    appNames: ['Codice', 'Memento'],
    folders: [w.notes],
    includesSecrets: true,
    previousDataDir: `${w.data}.anterior-2026-05-03`,
  });
  assert.equal(result.status, 'restored');
  assert.deepEqual(snapshot(w.data), before.data);
  assert.deepEqual(snapshot(w.notes), before.notes);
  assert.deepEqual(w.moves, []);
});

test('sin marcar las contraseñas, secrets.json y secrets.key no están en el ZIP', async (t) => {
  const w = world(t);
  await createBackup(w.options);
  const names = zipNames(w.zip);
  assert.ok(names.includes('datos/Memento/settings.json'));
  assert.deepEqual(names.filter((name) => name.includes('secrets')), []);
  await createBackup({ ...w.options, includeSecrets: true });
  assert.equal(zipNames(w.zip).filter((name) => name.includes('secrets')).length, 2);
});

test('cachés, bloqueos, registros y sesiones del navegador no se copian; lo de las carpetas de trabajo sí', async (t) => {
  const w = world(t);
  put(w.data, {
    'Sisifo/Partitions/gmail/Cookies': 'x',
    'Sisifo/Local State': 'x',
    'Sisifo/Network/Cookies': 'x',
    'Sisifo/Code Cache/a': 'x',
    'Sisifo/sisifo.log': 'x',
    'Sisifo/lockfile': '',
    'Memento/cache/a': 'x',
    'Memento/app.lock': 'x',
    'Codice/Vault/cache/mía.log': 'del usuario',
  });
  await createBackup({ ...w.options, workFolders: [{ app: 'Codice', path: join(w.data, 'Codice', 'Vault') }] });
  assert.deepEqual(zipNames(w.zip).filter((name) => !name.endsWith('/')).sort(), [
    'datos/Codice/Vault/cache/mía.log',
    'datos/Codice/settings.json',
    'datos/Memento/settings.json',
    'datos/Sisifo/settings.json',
    'sisifo-copia.json',
  ]);
});

test('las carpetas de trabajo no se repiten ni se anidan, y la que contiene los datos no los copia', async (t) => {
  const w = world(t);
  const repeated = join(tempDir(t), 'c.zip');
  await createBackup({
    ...w.options,
    target: repeated,
    workFolders: [
      { app: 'To-do', path: join(w.notes, 'sub') },
      { app: 'Codice', path: w.notes },
      { app: 'Memento', path: w.notes },
    ],
  });
  assert.equal(zipNames(repeated).filter((name) => name.endsWith('índice.md')).length, 1);
  assert.deepEqual(zipNames(repeated).filter((name) => name.startsWith('carpetas/2')), []);
  const all = await createBackup({ ...w.options, target: join(tempDir(t), 'd.zip'), workFolders: [{ app: 'Codice', path: w.base }] });
  assert.ok(all.status === 'done');
  const names = zipNames(all.file);
  assert.ok(names.includes('carpetas/1/Notas año/índice.md'));
  assert.deepEqual(names.filter((name) => name.startsWith('carpetas/1/datos') || name.includes('secrets')), []);
});

test('una ruta original sin contenido se recupera; con contenido no se toca y va a su lado', async (t) => {
  const w = world(t);
  await createBackup({
    ...w.options,
    workFolders: [
      { app: 'Codice', path: w.notes },
      { app: 'To-do', path: join(w.notes, 'sub') },
    ],
  });
  writeFileSync(join(w.notes, 'índice.md'), 'escrito después');
  const before = snapshot(w.notes);
  const side = `${w.notes} (copia 2026-05-03)`;
  put(side, { 'otra.txt': 'ocupada' });
  const { result } = await restore(w);
  assert.equal(result.status, 'restored');
  assert.deepEqual(snapshot(w.notes), before);
  assert.deepEqual(readdirSync(side), ['otra.txt']);
  const second = `${w.notes} (copia 2026-05-03 2)`;
  assert.equal(readFileSync(join(second, 'índice.md'), 'utf8'), 'ñandú');
  assert.deepEqual(w.moves, [
    ['Codice', [{ from: w.notes, to: second }]],
    ['To-do', [{ from: join(w.notes, 'sub'), to: join(second, 'sub') }]],
  ]);
});

test('una ruta que no se puede crear va a Documentos; en otra carpeta de datos se mueven las de dentro', async (t) => {
  const w = world(t);
  put(w.data, { 'Codice/Vault/a.md': 'a' });
  const blocker = join(w.base, 'fichero');
  const outside = join(blocker, 'Tareas');
  put(outside, { 't.md': 't' });
  const inner = join(w.data, 'Codice', 'Vault');
  await createBackup({ ...w.options, workFolders: [{ app: 'Codice', path: inner }, { app: 'To-do', path: outside }] });
  rmSync(blocker, { recursive: true });
  writeFileSync(blocker, 'ya no es carpeta');
  const other = join(w.base, 'otro', 'datos');
  mkdirSync(dirname(other));
  const { result } = await restore(w, { ...w.env, dataRoot: other });
  assert.equal(result.status, 'restored');
  const fallback = join(w.base, 'Documentos', 'Sísifo', 'Tareas');
  w.moves.sort(([a], [b]) => a.localeCompare(b));
  assert.equal(readFileSync(join(fallback, 't.md'), 'utf8'), 't');
  assert.deepEqual(w.moves, [
    ['Codice', [{ from: inner, to: join(other, 'Codice', 'Vault') }]],
    ['To-do', [{ from: outside, to: fallback }]],
  ]);
});

test('si la restauración falla al prepararla no queda nada escrito', async (t) => {
  const w = world(t);
  await createBackup(w.options);
  const env = { ...w.env, relocate: () => Promise.reject(new Error('ajustes rotos')) };
  const preview = await inspectBackup(w.zip, env);
  // La ruta original está ocupada: la carpeta va a su lado y hay que avisar a la app.
  await assert.rejects(prepareRestore(preview, env), /No se pudo restaurar.*ajustes rotos/);
  assert.ok(!existsSync(`${w.data}.restaurando`));
  assert.ok(!existsSync(`${w.notes} (copia 2026-05-03)`));
});

/** ZIP con un manifiesto válido y las entradas dadas. */
async function handmadeZip(file: string, names: string[], mode?: number, format = 1): Promise<void> {
  const zip = new ZipFile();
  const written = pipeline(zip.outputStream, createWriteStream(file));
  const manifest = { format, suiteVersion: '1', createdAt: NOW, includesSecrets: false, apps: [], folders: [] };
  zip.addBuffer(Buffer.from(JSON.stringify(manifest)), 'sisifo-copia.json');
  for (const name of names) zip.addBuffer(Buffer.from('x'), name, mode === undefined ? {} : { mode });
  zip.end();
  await written;
}

test('un ZIP con ../x, rutas absolutas, enlaces o de una versión posterior se rechaza sin escribir nada', async (t) => {
  const w = world(t);
  const file = join(w.base, 'salida', 'malo.zip');
  /** yazl no deja crear estos nombres: se escriben con otros de la misma longitud y se cambian. */
  const rename = async (to: string): Promise<void> => {
    const from = 'a'.repeat(to.length);
    await handmadeZip(file, ['datos/ok', from]);
    writeFileSync(file, Buffer.from(readFileSync(file).toString('latin1').replaceAll(from, to), 'latin1'));
  };
  const before = snapshot(w.base);
  const cases: (() => Promise<void>)[] = [
    () => rename('../x'),
    () => rename('datos/../../x'),
    () => rename('/x'),
    () => rename('C:/x'),
    () => rename('datos/..\\x'),
    () => rename('datos/x:y'),
    () => rename('otra/x'),
    () => handmadeZip(file, ['datos/listo/x']),
    () => handmadeZip(file, ['datos/LISTO']),
    () => handmadeZip(file, ['datos/enlace'], 0o120777),
    () => handmadeZip(file, [], undefined, 2),
    async () => writeFileSync(file, 'no es un zip'),
  ];
  for (const make of cases) {
    await make();
    await assert.rejects(inspectBackup(file, w.env), /copia/);
    await assert.rejects(prepareRestore({ file, createdAt: NOW, suiteVersion: '1', appNames: [], folders: [], includesSecrets: false, previousDataDir: `${w.data}.anterior-x` }, w.env), /copia/);
    rmSync(file);
    assert.deepEqual(snapshot(w.base), before);
  }
});

test('un fichero dañado dentro del ZIP se detecta y no deja nada escrito', async (t) => {
  const w = world(t);
  const file = join(dirname(w.zip), 'dañado.zip');
  const zip = new ZipFile();
  const written = pipeline(zip.outputStream, createWriteStream(file));
  const folders = [{ path: join(w.base, 'Otra'), app: 'Codice', entry: 'carpetas/1' }];
  const manifest = { format: 1, suiteVersion: '1', createdAt: NOW, includesSecrets: false, apps: [], folders };
  zip.addBuffer(Buffer.from(JSON.stringify(manifest)), 'sisifo-copia.json');
  zip.addBuffer(Buffer.from('buena'), 'carpetas/1/a.md', { compress: false });
  zip.addBuffer(Buffer.from('CONTENIDO'), 'carpetas/1/b.md', { compress: false });
  zip.end();
  await written;
  writeFileSync(file, Buffer.from(readFileSync(file).toString('latin1').replace('CONTENIDO', 'CONTENIDA'), 'latin1'));
  const before = snapshot(w.base);
  const preview = await inspectBackup(file, w.env);
  await assert.rejects(prepareRestore(preview, w.env), /b\.md/);
  assert.deepEqual(snapshot(w.base), before);
});

test('sin espacio libre no se restaura', async (t) => {
  const w = world(t);
  await createBackup(w.options);
  await assert.rejects(inspectBackup(w.zip, { ...w.env, freeSpace: async () => 3 }), /espacio libre/);
});

test('el ZIP se escribe en formato Zip64', async (t) => {
  const w = world(t);
  await createBackup(w.options);
  const bytes = readFileSync(w.zip);
  const end = bytes.lastIndexOf('PK\x05\x06');
  // Los campos de 16 y 32 bits están al máximo: el número y la posición reales van en 64 bits.
  assert.equal(bytes.readUInt16LE(end + 10), 0xffff);
  assert.equal(bytes.readUInt32LE(end + 16), 0xffffffff);
  assert.ok(bytes.indexOf('PK\x06\x06') > 0);
  for (let at = bytes.indexOf('PK\x01\x02'); at >= 0; at = bytes.indexOf('PK\x01\x02', at + 4)) {
    if (bytes.toString('utf8', at + 46, at + 46 + bytes.readUInt16LE(at + 28)).endsWith('/')) continue;
    assert.equal(bytes.readUInt32LE(at + 24), 0xffffffff, 'tamaño en Zip64');
  }
});

test('un fichero que no se abre o falla a media lectura se nombra y no para la copia', async (t) => {
  const w = world(t);
  const locked = join(w.data, 'Memento', 'settings.json');
  const broken = join(w.notes, 'índice.md');
  const outcome = await createBackup({
    ...w.options,
    openFile: async (path) => {
      if (path === locked) throw new Error('EBUSY');
      const handle = await open(path, 'r');
      if (path === broken) {
        const failing = new Readable({ read() { this.destroy(new Error('EIO')); } });
        failing.once('close', () => void handle.close());
        handle.createReadStream = () => failing as ReturnType<typeof handle.createReadStream>;
      }
      return handle;
    },
  });
  assert.deepEqual(outcome, { status: 'done', file: w.zip, skipped: [locked, broken] });
  assert.ok(!zipNames(w.zip).includes('carpetas/1/índice.md'));
  assert.equal((await restore(w)).result.status, 'restored');
});

test('una carpeta de trabajo borrada se nombra; si no responde su unidad, para la copia', async (t) => {
  const w = world(t);
  const gone = join(w.base, 'no-está');
  const partial = await createBackup({ ...w.options, workFolders: [{ app: 'Codice', path: gone }] });
  assert.ok(partial.status === 'done' && partial.skipped.includes(gone));
  rmSync(w.zip);
  const missing = join(w.notes, 'índice.md'); // un fichero: no se puede listar
  const outcome = await createBackup({ ...w.options, workFolders: [{ app: 'Codice', path: missing }] });
  assert.ok(outcome.status === 'error' && outcome.message.includes(missing));
  assert.ok(!existsSync(w.zip) && !existsSync(`${w.zip}.parcial`));
});

test('cancelar no deja fichero, y el destino no puede estar dentro de lo que se copia', async (t) => {
  const w = world(t);
  const controller = new AbortController();
  const outcome = await createBackup({
    ...w.options,
    signal: controller.signal,
    onProgress: (p) => p.files === 2 && controller.abort(),
  });
  assert.deepEqual(outcome, { status: 'cancelled' });
  assert.deepEqual(readdirSync(dirname(w.zip)), []);
  for (const folder of [w.data, w.notes]) {
    const inside = await createBackup({ ...w.options, target: join(folder, 'copia.zip') });
    assert.ok(inside.status === 'error' && inside.message.includes('dentro'));
    assert.ok(!existsSync(join(folder, 'copia.zip.parcial')));
  }
  writeFileSync(w.zip, 'anterior');
  await createBackup({ ...w.options, signal: AbortSignal.abort() });
  assert.equal(readFileSync(w.zip, 'utf8'), 'anterior');
  assert.ok(statSync(w.zip).isFile());
});

test('las notas no se colocan hasta que las apps han parado', async (t) => {
  const w = world(t);
  await createBackup(w.options);
  rmSync(w.notes, { recursive: true });
  let placedBefore: boolean | null = null;
  await restore(w, { ...w.env, stopApps: async () => void (placedBefore = existsSync(w.notes)) });
  assert.equal(placedBefore, false);
  assert.ok(existsSync(join(w.notes, 'índice.md')));
});

test('el índice de sincronización de las notas ni se copia ni se restaura', async (t) => {
  const w = world(t);
  put(w.notes, { '.codice/local/index.json': '{}', '.codice/tema.json': '{}' });
  await createBackup(w.options);
  const names = zipNames(w.zip);
  assert.ok(names.some((name) => name.endsWith('.codice/tema.json')));
  assert.ok(!names.some((name) => name.endsWith('.codice/local/index.json')));

  // Una copia hecha por una versión que sí lo guardaba.
  const zip = new ZipFile();
  const written = pipeline(zip.outputStream, createWriteStream(w.zip));
  const folders = [{ app: 'Codice', path: w.notes, entry: 'carpetas/1' }];
  const manifest = { format: 1, suiteVersion: '1', createdAt: NOW, includesSecrets: false, apps: ['Codice'], folders };
  zip.addBuffer(Buffer.from(JSON.stringify(manifest)), 'sisifo-copia.json');
  zip.addBuffer(Buffer.from('x'), 'datos/Codice/settings.json');
  zip.addBuffer(Buffer.from('nota'), 'carpetas/1/a.md');
  zip.addBuffer(Buffer.from('{}'), 'carpetas/1/.codice/local/index.json');
  zip.end();
  await written;
  rmSync(w.notes, { recursive: true });
  assert.equal((await restore(w)).result.status, 'restored');
  assert.deepEqual(Object.keys(snapshot(w.notes)), ['a.md']);
});

test('un fichero en la ruta original de las notas no se pisa: van a su lado', async (t) => {
  const w = world(t);
  await createBackup(w.options);
  rmSync(w.notes, { recursive: true });
  writeFileSync(w.notes, 'soy un fichero');
  const { result } = await restore(w);
  assert.equal(result.status, 'restored');
  assert.equal(readFileSync(w.notes, 'utf8'), 'soy un fichero');
  const moved = w.moves[0]?.[1][0];
  assert.ok(moved !== undefined && existsSync(join(moved.to, 'índice.md')));
});
