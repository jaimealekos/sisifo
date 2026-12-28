// Pruebas de la importación de un ZIP de Notion: IDs, enlaces, choques de nombres,
// CSV con casos RFC 4180, ZIP anidados, límites, rutas peligrosas y cancelación.

import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  importNotion,
  NOTION_IMPORT_LIMITS,
} from '../src/host/import-notion.ts';

const id = (char: string): string => char.repeat(32);

interface ZipInput {
  name: string;
  data: string | Buffer;
  declaredSize?: number;
}

const crcTable = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(inputs: readonly ZipInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  const entries: Array<{ name: Buffer; data: Buffer; declared: number; crc: number; offset: number }> = [];
  let offset = 0;

  for (const input of inputs) {
    const name = Buffer.from(input.name, 'utf8');
    const data = Buffer.isBuffer(input.data) ? input.data : Buffer.from(input.data, 'utf8');
    const declared = input.declaredSize ?? data.length;
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(declared, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28);
    entries.push({ name, data, declared, crc, offset });
    localParts.push(header, name, data);
    offset += header.length + name.length + data.length;
  }

  const centralOffset = offset;
  let centralSize = 0;
  for (const entry of entries) {
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0, 12);
    header.writeUInt16LE(0x21, 14);
    header.writeUInt32LE(entry.crc, 16);
    header.writeUInt32LE(entry.data.length, 20);
    header.writeUInt32LE(entry.declared, 24);
    header.writeUInt16LE(entry.name.length, 28);
    header.writeUInt16LE(0, 30);
    header.writeUInt16LE(0, 32);
    header.writeUInt16LE(0, 34);
    header.writeUInt16LE(0, 36);
    header.writeUInt32LE(0, 38);
    header.writeUInt32LE(entry.offset, 42);
    centralParts.push(header, entry.name);
    centralSize += header.length + entry.name.length;
  }

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

async function tempDir(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'codice-import-notion-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function setup(t: TestContext): Promise<{ root: string; vault: string; zipPath: string }> {
  const root = await tempDir(t);
  const vault = join(root, 'vault');
  await mkdir(vault, { recursive: true });
  return { root, vault, zipPath: join(root, 'export.zip') };
}

async function writeZip(path: string, inputs: readonly ZipInput[]): Promise<void> {
  await writeFile(path, makeZip(inputs));
}

async function listFiles(directory: string, prefix = ''): Promise<string[]> {
  const result: string[] = [];
  const entries = await readdir(join(directory, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) result.push(...(await listFiles(directory, relative)));
    else result.push(relative);
  }
  return result.sort();
}

function linkTargets(text: string): string[] {
  return [...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1] ?? '');
}

function localDate(): Date {
  return new Date(2026, 0, 15, 12, 0, 0);
}

describe('importación de Notion', () => {
  it('crea Notion AAAA-MM-DD, quita IDs, reescribe enlaces y deja CSV y su nota', async (t) => {
    const { vault, zipPath } = await setup(t);
    const idPage = id('a');
    const idLink = id('b');
    const idCsv = id('c');
    const idBin = id('d');
    const idDir = id('e');
    const idChild = id('f');
    await writeZip(zipPath, [
      {
        name: `Export/Inicio ${idPage}.md`,
        data: `# Inicio\n\n[Proyecto](Proyecto%20${idLink}.md)\n`,
      },
      { name: `Export/Proyecto ${idLink}.md`, data: '# Proyecto\n' },
      { name: `Export/Datos ${idCsv}.csv`, data: '\uFEFFNombre,Valor\r\nUno,"1,5"\r\n' },
      { name: `Export/adjunto ${idBin}.bin`, data: Buffer.from([0, 1, 2, 255]) },
      { name: `Export/Carpeta ${idDir}/Hijo ${idChild}.md`, data: '# Hijo\n' },
    ]);

    const progress: Array<{ done: number; total: number; current: string }> = [];
    const report = await importNotion(zipPath, vault, localDate(), undefined, (item) => {
      progress.push(item);
    });

    assert.equal(report.name, 'Notion 2026-01-15');
    assert.equal(report.folder, join(vault, 'Notion 2026-01-15'));
    assert.equal(report.notes, 4);
    assert.equal(report.files, 2);
    assert.deepEqual(report.unreadable, []);
    assert.equal(progress.length, 6);
    assert.deepEqual(progress.at(-1), { done: 6, total: 6, current: progress.at(-1)!.current });
    assert.ok(progress.every((item) => item.total === 6));

    assert.deepEqual(await listFiles(report.folder), [
      'Carpeta/Hijo.md',
      'Datos.csv',
      'Datos.md',
      'Inicio.md',
      'Proyecto.md',
      'adjunto.bin',
    ]);
    assert.deepEqual(await readFile(join(report.folder, 'Datos.csv')), Buffer.from('\uFEFFNombre,Valor\r\nUno,"1,5"\r\n', 'utf8'));
    assert.deepEqual(await readFile(join(report.folder, 'adjunto.bin')), Buffer.from([0, 1, 2, 255]));
    assert.match(await readFile(join(report.folder, 'Datos.md'), 'utf8'), /\| Nombre \| Valor \|\n\| --- \| --- \|\n\| Uno \| 1,5 \|/);

    const inicio = join(report.folder, 'Inicio.md');
    const targets = linkTargets(await readFile(inicio, 'utf8'));
    assert.equal(targets.length, 1);
    const targetDecoded = decodeURIComponent(targets[0]!);
    assert.equal(resolve(dirname(inicio), targetDecoded), join(report.folder, 'Proyecto.md'));
    assert.equal(existsSync(resolve(dirname(inicio), targetDecoded)), true);
    assert.equal(/[0-9a-f]{32}/i.test(targets[0]!), false);
  });

  it('lee un CSV con comas, comillas, saltos de línea y BOM dentro de un campo', async (t) => {
    const { vault, zipPath } = await setup(t);
    const content = '\uFEFFA,B\r\n"x, y","dice ""hola""\r\nlinea \uFEFFdos"\r\n';
    await writeZip(zipPath, [{ name: `Export/Hoja ${id('a')}.csv`, data: content }]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.equal(report.notes, 1);
    assert.equal(report.files, 1);
    assert.deepEqual(await readFile(join(report.folder, 'Hoja.csv')), Buffer.from(content, 'utf8'));
    const note = await readFile(join(report.folder, 'Hoja.md'), 'utf8');
    assert.match(note, /\| A \| B \|/);
    assert.match(note, /\| x, y \| dice "hola"<br>linea \uFEFFdos \|/);
  });

  it('no crea nota de tabla para un CSV de más de 500 filas', async (t) => {
    const { vault, zipPath } = await setup(t);
    const csv = `Columna\n${Array.from({ length: 500 }, (_, index) => `fila ${index}`).join('\n')}\n`;
    await writeZip(zipPath, [{ name: `Export/Larga ${id('a')}.csv`, data: csv }]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.equal(report.notes, 0);
    assert.equal(report.files, 1);
    assert.deepEqual(await listFiles(report.folder), ['Larga.csv']);
  });

  it('rechaza un fichero de otro formato o un ZIP sin notas con un error que dice qué se esperaba', async (t) => {
    const { root, vault, zipPath } = await setup(t);
    const txt = join(root, 'notas.txt');
    await writeFile(txt, 'no es un zip', 'utf8');

    await assert.rejects(
      importNotion(txt, vault, localDate()),
      /Se esperaba un ZIP exportado de Notion en «Markdown y CSV»\./,
    );
    await writeFile(zipPath, 'no es un zip', 'utf8');
    await assert.rejects(
      importNotion(zipPath, vault, localDate()),
      /No se pudo abrir «export\.zip» como ZIP\. Se esperaba un ZIP exportado de Notion en «Markdown y CSV»\./,
    );
    await writeZip(zipPath, [{ name: 'Export/leeme.txt', data: 'solo texto' }]);
    await assert.rejects(
      importNotion(zipPath, vault, localDate()),
      /no contiene notas de Notion\. Se esperaba un ZIP exportado en «Markdown y CSV»\./,
    );
    await assert.rejects(
      importNotion(join(root, 'no-existe.zip'), vault, localDate()),
      /No se encontró el fichero «no-existe\.zip»\./,
    );
    assert.deepEqual(await readdir(vault), []);
  });

  it('un enlace de Notion entre dos páginas funciona tras importar, también entre carpetas', async (t) => {
    const { vault, zipPath } = await setup(t);
    const idA = id('a');
    const idB = id('b');
    const idDir = id('c');
    const idC = id('d');
    await writeZip(zipPath, [
      {
        name: `Export/Pagina A ${idA}.md`,
        data: `[B](Pagina%20B%20${idB}.md) y [C](Carpeta%20${idDir}/Pagina%20C%20${idC}.md)\n`,
      },
      { name: `Export/Pagina B ${idB}.md`, data: '# B\n' },
      { name: `Export/Carpeta ${idDir}/Pagina C ${idC}.md`, data: `[A](../Pagina%20A%20${idA}.md)\n` },
    ]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.deepEqual(await listFiles(report.folder), ['Carpeta/Pagina C.md', 'Pagina A.md', 'Pagina B.md']);

    const pageA = join(report.folder, 'Pagina A.md');
    const targetsA = linkTargets(await readFile(pageA, 'utf8'));
    assert.equal(targetsA.length, 2);
    const targetB = decodeURIComponent(targetsA[0]!);
    const targetC = decodeURIComponent(targetsA[1]!);
    assert.equal(resolve(dirname(pageA), targetB), join(report.folder, 'Pagina B.md'));
    assert.equal(resolve(dirname(pageA), targetC), join(report.folder, 'Carpeta', 'Pagina C.md'));
    assert.equal(existsSync(resolve(dirname(pageA), targetB)), true);
    assert.equal(existsSync(resolve(dirname(pageA), targetC)), true);

    const pageC = join(report.folder, 'Carpeta', 'Pagina C.md');
    const targetsC = linkTargets(await readFile(pageC, 'utf8'));
    const targetA = decodeURIComponent(targetsC[0]!);
    assert.equal(resolve(dirname(pageC), targetA), pageA);
    assert.equal(/[0-9a-f]{32}/i.test(targetsA.join(' ') + targetsC.join(' ')), false);
  });

  it('dos páginas con el mismo nombre no se pisan y el enlace apunta a la renombrada', async (t) => {
    const { vault, zipPath } = await setup(t);
    const idUno = id('a');
    const idDos = id('b');
    const idEnlace = id('c');
    await writeZip(zipPath, [
      { name: `Export/Nota ${idUno}.md`, data: 'Primera\n' },
      { name: `Export/Nota ${idDos}.md`, data: 'Segunda\n' },
      { name: `Export/Enlace ${idEnlace}.md`, data: `[Segunda](Nota%20${idDos}.md)\n` },
    ]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.deepEqual(await listFiles(report.folder), ['Enlace.md', 'Nota (2).md', 'Nota.md']);
    assert.equal(await readFile(join(report.folder, 'Nota.md'), 'utf8'), 'Primera\n');
    assert.equal(await readFile(join(report.folder, 'Nota (2).md'), 'utf8'), 'Segunda\n');

    const enlace = join(report.folder, 'Enlace.md');
    const target = decodeURIComponent(linkTargets(await readFile(enlace, 'utf8'))[0]!);
    assert.equal(resolve(dirname(enlace), target), join(report.folder, 'Nota (2).md'));
    assert.equal(target.includes(idDos), false);
  });

  it('no toca los enlaces dentro de código y reescribe los que llevan paréntesis o corchetes', async (t) => {
    const { vault, zipPath } = await setup(t);
    const target = `Plan (2026) ${id('a')}.md`;
    const href = target.replaceAll(' ', '%20');
    const code = `\`\`\`\n[x](${href})\n\`\`\`\n\nUsa \`[y](${href})\` así.\n`;
    await writeZip(zipPath, [
      { name: target, data: '# Plan\n' },
      { name: `Inicio ${id('b')}.md`, data: `${code}\n[ver [el] plan](${href})\n` },
    ]);
    const report = await importNotion(zipPath, vault, localDate());
    const text = await readFile(join(report.folder, 'Inicio.md'), 'utf8');
    assert.ok(text.includes(code), text);
    const link = text.split('\n').find((line) => line.startsWith('[ver'));
    assert.ok(link !== undefined && !link.includes(id('a')) && link.includes('2026'), text);
  });

  it('dos ZIP internos con la misma ruta y distinto contenido no se pisan', async (t) => {
    const { vault, zipPath } = await setup(t);
    await writeZip(zipPath, [
      { name: 'Parte-1.zip', data: makeZip([{ name: 'Ideas.md', data: 'uno' }, { name: 'Igual.md', data: 'x' }]) },
      { name: 'Parte-2.zip', data: makeZip([{ name: 'Ideas.md', data: 'dos' }, { name: 'Igual.md', data: 'x' }]) },
    ]);
    const report = await importNotion(zipPath, vault, localDate());
    const files = await listFiles(report.folder);
    assert.equal(files.length, 3, files.join());
    const ideas = files.filter((name) => name.startsWith('Ideas'));
    const texts = await Promise.all(ideas.map((name) => readFile(join(report.folder, name), 'utf8')));
    assert.deepEqual(texts.map((text) => text.trim()).sort(), ['dos', 'uno']);
  });

  it('descomprime los ZIP anidados y respeta el límite de anidamiento', async (t) => {
    const { root, vault, zipPath } = await setup(t);
    const inner = makeZip([{ name: `Dentro ${id('a')}.md`, data: '# Dentro\n' }]);
    await writeZip(zipPath, [
      { name: `Export/Inicio ${id('b')}.md`, data: '# Inicio\n' },
      { name: 'Export/Parte.zip', data: inner },
    ]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.equal(report.notes, 2);
    assert.deepEqual(await listFiles(report.folder), ['Dentro.md', 'Inicio.md']);

    const deepPath = join(root, 'profundo.zip');
    const level3 = makeZip([{ name: 'Pagina.md', data: 'x' }]);
    const level2 = makeZip([{ name: 'n3.zip', data: level3 }]);
    const level1 = makeZip([{ name: 'n2.zip', data: level2 }]);
    const outer = makeZip([{ name: 'n1.zip', data: level1 }]);
    await writeFile(deepPath, outer);
    await assert.rejects(
      importNotion(deepPath, vault, localDate()),
      /demasiados niveles de ZIP anidados \(máximo 2\)/,
    );
  });

  it('rechaza un ZIP que supera el tamaño descomprimido o el número de ficheros', async (t) => {
    const { vault, zipPath } = await setup(t);
    await writeZip(zipPath, [
      {
        name: `Grande ${id('a')}.md`,
        data: 'x',
        declaredSize: NOTION_IMPORT_LIMITS.maxUncompressedBytes + 1,
      },
    ]);
    await assert.rejects(
      importNotion(zipPath, vault, localDate()),
      /supera el límite de 200 MB descomprimidos/,
    );

    const many = Array.from({ length: NOTION_IMPORT_LIMITS.maxEntries + 1 }, (_, index) => ({
      name: `f${index}.txt`,
      data: 'x',
    }));
    await writeZip(zipPath, many);
    await assert.rejects(
      importNotion(zipPath, vault, localDate()),
      /más de 5000 ficheros; no se puede importar/,
    );
    assert.deepEqual(await readdir(vault), []);
  });

  it('rechaza rutas con .., absolutas o nombres prohibidos en Windows', async (t) => {
    const { vault, zipPath } = await setup(t);
    const badPaths = ['../fuera.md', '/absoluto.md', 'C:/temp/nota.md', 'Export/aux.md', 'Export/a:b.md', 'Export/final.'];
    for (const badPath of badPaths) {
      await writeZip(zipPath, [{ name: badPath, data: 'x' }]);
      await assert.rejects(
        importNotion(zipPath, vault, localDate()),
        /El ZIP contiene una ruta no permitida/,
        badPath,
      );
    }
    assert.deepEqual(await readdir(vault), []);
  });

  it('al cancelar o fallar borra solo la carpeta nueva y conserva el resto del vault', async (t) => {
    const { vault, zipPath } = await setup(t);
    const existing = join(vault, 'Notion 2026-01-15');
    await mkdir(existing);
    await writeFile(join(existing, 'existente.md'), 'no tocar\n', 'utf8');
    await writeFile(join(vault, 'Otro.md'), 'otro\n', 'utf8');
    await writeZip(zipPath, [
      { name: `Export/Uno ${id('a')}.md`, data: 'uno\n' },
      { name: `Export/Dos ${id('b')}.md`, data: 'dos\n' },
    ]);

    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      importNotion(zipPath, vault, localDate(), aborted.signal),
      (error: unknown) => error instanceof Error && error.name === 'AbortError' && error.message === 'Importación cancelada.',
    );

    const controller = new AbortController();
    await assert.rejects(
      importNotion(zipPath, vault, localDate(), controller.signal, () => controller.abort()),
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    );

    assert.deepEqual((await readdir(vault)).sort(), ['Notion 2026-01-15', 'Otro.md']);
    assert.equal(await readFile(join(existing, 'existente.md'), 'utf8'), 'no tocar\n');
    assert.equal(await readFile(join(vault, 'Otro.md'), 'utf8'), 'otro\n');
  });

  it('si la carpeta del día ya existe usa un sufijo y no pisa la anterior', async (t) => {
    const { vault, zipPath } = await setup(t);
    const existing = join(vault, 'Notion 2026-01-15');
    await mkdir(existing);
    await writeFile(join(existing, 'marca.md'), 'antiguo\n', 'utf8');
    await writeZip(zipPath, [{ name: `Export/Nueva ${id('a')}.md`, data: 'nueva\n' }]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.equal(report.name, 'Notion 2026-01-15 (2)');
    assert.equal(report.folder, join(vault, 'Notion 2026-01-15 (2)'));
    assert.deepEqual(await listFiles(existing), ['marca.md']);
    assert.deepEqual(await listFiles(report.folder), ['Nueva.md']);
    assert.equal((await stat(report.folder)).isDirectory(), true);
  });

  it('informa en unreadable de lo que no se pudo leer y conserva el fichero original', async (t) => {
    const { vault, zipPath } = await setup(t);
    await writeZip(zipPath, [
      { name: `Export/Roto ${id('a')}.csv`, data: 'A,B\n"sin cerrar,1\n' },
      { name: 'Export/Falso.zip', data: 'no es un zip' },
    ]);

    const report = await importNotion(zipPath, vault, localDate());
    assert.equal(report.notes, 0);
    assert.equal(report.files, 2);
    assert.ok(report.unreadable.includes('Falso.zip'));
    assert.ok(report.unreadable.some((path) => path.includes('Roto')));
    assert.deepEqual(await listFiles(report.folder), ['Falso.zip', 'Roto.csv']);
    assert.equal(await readFile(join(report.folder, 'Falso.zip'), 'utf8'), 'no es un zip');
  });
});
