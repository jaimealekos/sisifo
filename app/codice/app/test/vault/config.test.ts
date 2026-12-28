import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { interpretIcon, InvalidNameError, VaultConfig } from '../../src/vault/index.ts';
import { MemoryHost } from '../support/memory-host.ts';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function readText(host: MemoryHost, path: string): Promise<string> {
  return decoder.decode(await host.read(path));
}

describe('VaultConfig', () => {
  it('loadFolders devuelve la config vacía si el fichero falta o es inválido', async () => {
    assert.deepEqual(await new VaultConfig(new MemoryHost()).loadFolders(), { icons: {}, folders: [] });
    const host = new MemoryHost({ '.codice/folders.json': 'esto no es json' });
    assert.deepEqual(await new VaultConfig(host).loadFolders(), { icons: {}, folders: [] });
  });

  it('setIcon conserva las claves desconocidas y escribe con sangría de 2 y salto final', async () => {
    const host = new MemoryHost({
      '.codice/folders.json': JSON.stringify({ icons: { Diario: 'calendar' }, folders: ['Vacía'], extra: true }),
    });
    const config = new VaultConfig(host);
    assert.deepEqual(await config.loadFolders(), { icons: { Diario: 'calendar' }, folders: ['Vacía'] });

    await config.setIcon('Notas', 'star');
    const text = await readText(host, '.codice/folders.json');
    assert.ok(text.endsWith('\n'));
    const parsed = JSON.parse(text) as { extra: unknown; icons: Record<string, string>; folders: string[] };
    assert.equal(parsed.extra, true);
    assert.deepEqual(parsed.icons, { Diario: 'calendar', Notas: 'star' });
    assert.deepEqual(parsed.folders, ['Vacía']);
  });

  it('setIcon con null quita el icono y con una ruta con / lanza', async () => {
    const host = new MemoryHost({ '.codice/folders.json': JSON.stringify({ icons: { Diario: 'calendar' } }) });
    const config = new VaultConfig(host);
    await config.setIcon('Diario', null);
    assert.deepEqual((await config.loadFolders()).icons, {});
    await assert.rejects(config.setIcon('Diario/Sub', 'star'), InvalidNameError);
  });

  it('setTheme y loadAppearance conservan las claves extra', async () => {
    const host = new MemoryHost({ '.codice/appearance.json': JSON.stringify({ x: 1 }) });
    const config = new VaultConfig(host);
    assert.deepEqual(await config.loadAppearance(), { theme: null });

    await config.setTheme('Nord');
    assert.deepEqual(await config.loadAppearance(), { theme: 'Nord' });
    const parsed = JSON.parse(await readText(host, '.codice/appearance.json')) as {
      x: unknown;
      theme: string | null;
    };
    assert.equal(parsed.x, 1);
    assert.equal(parsed.theme, 'Nord');

    await config.setTheme(null);
    assert.deepEqual(await config.loadAppearance(), { theme: null });
  });

  it('listThemes devuelve solo los .css directos sin mayúsculas', async () => {
    const host = new MemoryHost({
      '.codice/themes/b.css': '',
      '.codice/themes/A.css': '',
      '.codice/themes/nota.txt': '',
      '.codice/themes/sub/x.css': '',
    });
    assert.deepEqual(await new VaultConfig(host).listThemes(), ['A', 'b']);
  });

  it('readTheme y writeTheme', async () => {
    const host = new MemoryHost();
    const config = new VaultConfig(host);
    assert.equal(await config.readTheme('Nord'), null);

    const path = await config.writeTheme('Nord', '.theme-dark { --bg-primary: #000; }');
    assert.equal(path, '.codice/themes/Nord.css');
    assert.equal(await config.readTheme('Nord'), '.theme-dark { --bg-primary: #000; }');
    assert.deepEqual(await host.read('.codice/themes/Nord.css'), encoder.encode('.theme-dark { --bg-primary: #000; }'));
  });

  it('relee del host y no pisa folders.json si un fichero externo lo cambia', async () => {
    const host = new MemoryHost({
      '.codice/folders.json': JSON.stringify({ icons: {}, folders: [] }),
    });
    const config = new VaultConfig(host);
    await config.loadFolders();

    await host.write(
      '.codice/folders.json',
      encoder.encode(JSON.stringify({ icons: { Diario: 'calendar' }, folders: ['Diario'], extra: 1 })),
    );

    const result = await config.setIcon('Notas', 'star');
    assert.deepEqual(result.icons, { Diario: 'calendar', Notas: 'star' });
    assert.deepEqual(result.folders, ['Diario']);
    const parsed = JSON.parse(await readText(host, '.codice/folders.json')) as { extra: unknown };
    assert.equal(parsed.extra, 1);
  });

  it('relee del host y conserva appearance.json si cambia por fuera', async () => {
    const host = new MemoryHost({
      '.codice/appearance.json': JSON.stringify({ theme: 'Nord', x: 1 }),
    });
    const config = new VaultConfig(host);
    await config.loadAppearance();

    await host.write('.codice/appearance.json', encoder.encode(JSON.stringify({ theme: 'Claro', x: 2 })));

    await config.setTheme('Oscuro');
    const parsed = JSON.parse(await readText(host, '.codice/appearance.json')) as {
      x: unknown;
      theme: string | null;
    };
    assert.equal(parsed.x, 2);
    assert.equal(parsed.theme, 'Oscuro');
  });

  it('readTheme y writeTheme validan el nombre', async () => {
    const host = new MemoryHost();
    const config = new VaultConfig(host);
    assert.equal(await config.readTheme('..'), null);
    assert.equal(await config.readTheme('../secreto'), null);
    await assert.rejects(config.writeTheme('..', 'x'), InvalidNameError);
    await assert.rejects(config.writeTheme('CON', 'x'), InvalidNameError);
    await assert.rejects(config.writeTheme('a/b', 'x'), InvalidNameError);
  });
});

describe('interpretIcon', () => {
  it('distingue emoji, Lucide con y sin color', () => {
    assert.deepEqual(interpretIcon('📑'), { kind: 'emoji', value: '📑' });
    assert.deepEqual(interpretIcon('👨‍👩‍👦'), { kind: 'emoji', value: '👨‍👩‍👦' });
    assert.deepEqual(interpretIcon('✝️'), { kind: 'emoji', value: '✝️' });
    assert.deepEqual(interpretIcon('network'), { kind: 'lucide', name: 'network', color: null });
    assert.deepEqual(interpretIcon('network:red'), { kind: 'lucide', name: 'network', color: 'red' });
    assert.deepEqual(interpretIcon('arrow-up-down:pink'), {
      kind: 'lucide',
      name: 'arrow-up-down',
      color: 'pink',
    });
  });

  it('marca como inválido el vacío y el color fuera de la lista', () => {
    assert.deepEqual(interpretIcon(''), { kind: 'invalid' });
    assert.deepEqual(interpretIcon('network:chartreuse'), { kind: 'invalid' });
    assert.deepEqual(interpretIcon('network:red:blue'), { kind: 'emoji', value: 'network:red:blue' });
  });

  it('setIcon conserva ZWJ y selectores de variación y leer un valor inválido no reescribe el fichero', async () => {
    const raw = JSON.stringify({
      icons: { Recetas: '👨‍👩‍👦', Diario: '✝️', Raro: 'network:chartreuse' },
      folders: [],
    });
    const host = new MemoryHost({ '.codice/folders.json': raw });
    const config = new VaultConfig(host);
    assert.deepEqual((await config.loadFolders()).icons, {
      Recetas: '👨‍👩‍👦',
      Diario: '✝️',
      Raro: 'network:chartreuse',
    });
    assert.equal(interpretIcon('network:chartreuse').kind, 'invalid');
    assert.equal(await readText(host, '.codice/folders.json'), raw, 'leer no reescribe');

    await config.setIcon('Otra', '📑');
    const parsed = JSON.parse(await readText(host, '.codice/folders.json')) as { icons: Record<string, string> };
    assert.equal(parsed.icons['Recetas'], '👨‍👩‍👦');
    assert.equal(parsed.icons['Diario'], '✝️');
    assert.equal(parsed.icons['Raro'], 'network:chartreuse');
    assert.equal(parsed.icons['Otra'], '📑');
  });
});
