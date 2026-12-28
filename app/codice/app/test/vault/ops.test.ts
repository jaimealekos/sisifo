import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvalidNameError, VaultConfig, VaultOps } from '../../src/vault/index.ts';
import { FlakyHost, MemoryHost } from '../support/memory-host.ts';

const encoder = new TextEncoder();

function setup(files: Record<string, string | Uint8Array> = {}): { host: MemoryHost; config: VaultConfig; ops: VaultOps } {
  const host = new MemoryHost(files);
  const config = new VaultConfig(host);
  return { host, config, ops: new VaultOps(host, config) };
}

describe('VaultOps.createNote', () => {
  it('crea Sin título.md y Sin título 1.md y avisa al motor', async () => {
    const { host, ops } = setup();
    const first = await ops.createNote('');
    const second = await ops.createNote('');
    assert.equal(first, 'Sin título.md');
    assert.equal(second, 'Sin título 1.md');
    assert.ok(await host.stat(first));
    assert.ok(await host.stat(second));
    assert.ok(host.notifications.includes(first));
  });

  it('respeta el nombre base y busca uno libre en su carpeta', async () => {
    const { ops } = setup({ 'Diario/Nota.md': 'x' });
    assert.equal(await ops.createNote('Diario', 'Nota'), 'Diario/Nota 1.md');
  });

  it('rechaza un nombre base inválido', async () => {
    const { ops } = setup();
    await assert.rejects(ops.createNote('', 'a:b'), InvalidNameError);
  });
});

describe('VaultOps.createFolder', () => {
  it('registra la carpeta en folders.json y evita repetidos', async () => {
    const { host, config, ops } = setup();
    assert.equal(await ops.createFolder('', 'Vacía'), 'Vacía');
    assert.deepEqual((await config.loadFolders()).folders, ['Vacía']);
    assert.ok(host.notifications.includes('Vacía'));
    await assert.rejects(ops.createFolder('', 'Vacía'), InvalidNameError);
  });

  it('rechaza nombres con punto inicial y padres ocultos', async () => {
    const { ops } = setup();
    await assert.rejects(ops.createFolder('', '.oculto'), InvalidNameError);
    await assert.rejects(ops.createFolder('.trash', 'Notas'), InvalidNameError);
    await assert.rejects(ops.createFolder('.codice/local', 'Notas'), InvalidNameError);
  });
});

describe('VaultOps.rename', () => {
  it('renombra una carpeta con icono y mueve sus ficheros', async () => {
    const { host, config, ops } = setup({
      '.codice/folders.json': JSON.stringify({ icons: { Diario: 'calendar' }, folders: ['Diario'] }),
      'Diario/a.md': 'a',
      'Diario/b.md': 'b',
    });
    assert.equal(await ops.rename('Diario', 'Bitácora'), 'Bitácora');
    assert.equal(await host.stat('Diario/a.md'), null);
    assert.deepEqual(await host.read('Bitácora/a.md'), encoder.encode('a'));
    assert.deepEqual(await host.read('Bitácora/b.md'), encoder.encode('b'));
    const folders = await config.loadFolders();
    assert.deepEqual(folders.folders, ['Bitácora']);
    assert.deepEqual(folders.icons, { Bitácora: 'calendar' });
  });

  it('añade .md al renombrar una nota sin extensión', async () => {
    const { host, ops } = setup({ 'nota.md': 'hola' });
    assert.equal(await ops.rename('nota.md', 'otra'), 'otra.md');
    assert.ok(await host.stat('otra.md'));
    assert.equal(await host.stat('nota.md'), null);
  });

  it('rechaza un nombre repetido', async () => {
    const { ops } = setup({ 'a.md': '', 'b.md': '' });
    await assert.rejects(ops.rename('a.md', 'b'), InvalidNameError);
  });

  it('renombra una nota cambiando solo mayúsculas', async () => {
    const { host, ops } = setup({ 'nota.md': 'hola' });
    assert.equal(await ops.rename('nota.md', 'NOTA'), 'NOTA.md');
    assert.deepEqual(await host.read('NOTA.md'), encoder.encode('hola'));
    assert.equal(await host.stat('nota.md'), null);
  });

  it('renombra una carpeta cambiando solo mayúsculas', async () => {
    const { host, ops } = setup({ 'Carpeta/a.md': 'a' });
    assert.equal(await ops.rename('Carpeta', 'CARPETA'), 'CARPETA');
    assert.deepEqual(await host.read('CARPETA/a.md'), encoder.encode('a'));
    assert.equal(await host.stat('Carpeta/a.md'), null);
  });
});

describe('VaultOps.move', () => {
  it('mueve un fichero a otra carpeta', async () => {
    const { host, ops } = setup({ 'A/x.md': 'hola' });
    assert.equal(await ops.move('A/x.md', 'B'), 'B/x.md');
    assert.deepEqual(await host.read('B/x.md'), encoder.encode('hola'));
    assert.equal(await host.stat('A/x.md'), null);
  });

  it('no deja mover una carpeta dentro de sí misma', async () => {
    const { ops } = setup({ 'A/x.md': 'x' });
    await assert.rejects(ops.move('A', 'A/Sub'), InvalidNameError);
  });

  it('detecta «dentro de sí misma» sin distinguir mayúsculas', async () => {
    const { ops } = setup({ 'A/x.md': 'x' });
    await assert.rejects(ops.move('A', 'a/Sub'), InvalidNameError);
  });

  it('no sobrescribe si el destino ya tiene ese nombre', async () => {
    const { host, ops } = setup({ 'A/x.md': 'origen', 'B/x.md': 'destino' });
    await assert.rejects(ops.move('A/x.md', 'B'), InvalidNameError);
    assert.deepEqual(await host.read('B/x.md'), encoder.encode('destino'));
    assert.deepEqual(await host.read('A/x.md'), encoder.encode('origen'));
  });

  it('rechaza destinos dentro de carpetas ocultas', async () => {
    const { ops } = setup({ 'A/x.md': 'x' });
    await assert.rejects(ops.move('A/x.md', '.codice'), InvalidNameError);
    await assert.rejects(ops.move('A/x.md', '.trash/sub'), InvalidNameError);
  });

  it('mover una carpeta con icono actualiza folders.json', async () => {
    const { config, ops } = setup({
      '.codice/folders.json': JSON.stringify({ icons: { A: 'star' }, folders: ['A'] }),
      'A/a.md': 'a',
      'B/otro.md': 'x',
    });
    assert.equal(await ops.move('A', 'B'), 'B/A');
    const folders = await config.loadFolders();
    assert.deepEqual(folders.folders, ['B/A']);
    assert.deepEqual(folders.icons, {});
  });

  it('informa de cuántos ficheros se movieron si falla a mitad', async () => {
    const host = new FlakyHost({ 'A/a.md': '1', 'A/b.md': '2', 'A/c.md': '3' });
    host.failMoveAt = 2;
    const ops = new VaultOps(host, new VaultConfig(host));
    await assert.rejects(ops.move('A', 'B'), /Se movieron 1 de 3/);
    assert.ok(await host.stat('B/A/a.md'));
    assert.ok(await host.stat('A/b.md'));
    assert.ok(await host.stat('A/c.md'));
  });
});

describe('VaultOps.trash', () => {
  it('manda la carpeta recursivamente a .trash/ y quita icono y entrada', async () => {
    const { host, config, ops } = setup({
      '.codice/folders.json': JSON.stringify({ icons: { A: 'star' }, folders: ['A'] }),
      'A/a.md': '1',
      'A/b.md': '2',
      'A/c.md': '3',
    });
    await ops.trash('A');
    assert.ok(await host.stat('.trash/A/a.md'));
    assert.ok(await host.stat('.trash/A/b.md'));
    assert.ok(await host.stat('.trash/A/c.md'));
    assert.equal(await host.stat('A/a.md'), null);
    const folders = await config.loadFolders();
    assert.deepEqual(folders.folders, []);
    assert.deepEqual(folders.icons, {});
  });

  it('avisa solo de rutas de fichero, no de la carpeta', async () => {
    const { host, ops } = setup({ 'A/a.md': '1', 'A/b.md': '2' });
    await ops.trash('A');
    assert.deepEqual(host.notifications, ['A/a.md', 'A/b.md']);
  });

  it('informa de cuántos ficheros se mandaron a la papelera si falla a mitad', async () => {
    const host = new FlakyHost({ 'A/a.md': '1', 'A/b.md': '2', 'A/c.md': '3' });
    host.failTrashAt = 2;
    const ops = new VaultOps(host, new VaultConfig(host));
    await assert.rejects(ops.trash('A'), /Se movieron 1 de 3/);
    assert.ok(!host.notifications.includes('A'));
  });
});

describe('VaultOps.duplicate', () => {
  it('copia junto al original con el sufijo 1', async () => {
    const { host, ops } = setup({ 'n.md': 'hola' });
    assert.equal(await ops.duplicate('n.md'), 'n 1.md');
    assert.deepEqual(await host.read('n 1.md'), encoder.encode('hola'));
  });
});

describe('VaultOps.importAttachment', () => {
  it('usa la carpeta raíz Adjuntos y busca nombre libre', async () => {
    const { host, ops } = setup({ 'Adjuntos/otro.png': 'x', 'Diario/hoy.md': 'h' });
    assert.equal(await ops.importAttachment('Diario/hoy.md', { name: 'foto.png', data: encoder.encode('img') }), 'Adjuntos/foto.png');
    assert.equal(
      await ops.importAttachment('Diario/hoy.md', { name: 'foto.png', data: encoder.encode('img2') }),
      'Adjuntos/foto 1.png',
    );
    assert.deepEqual(await host.read('Adjuntos/foto 1.png'), encoder.encode('img2'));
  });

  it('sin Adjuntos guarda junto a la nota', async () => {
    const { ops } = setup({ 'Diario/hoy.md': 'h' });
    assert.equal(await ops.importAttachment('Diario/hoy.md', { name: 'foto.png', data: encoder.encode('img') }), 'Diario/foto.png');
  });

  it('rechaza nombres de adjunto inválidos', async () => {
    const { ops } = setup({ 'Diario/hoy.md': 'h' });
    await assert.rejects(
      ops.importAttachment('Diario/hoy.md', { name: '..', data: encoder.encode('x') }),
      InvalidNameError,
    );
    await assert.rejects(
      ops.importAttachment('Diario/hoy.md', { name: 'CON.png', data: encoder.encode('x') }),
      InvalidNameError,
    );
    await assert.rejects(
      ops.importAttachment('Diario/hoy.md', { name: 'a/b.png', data: encoder.encode('x') }),
      InvalidNameError,
    );
  });
});
