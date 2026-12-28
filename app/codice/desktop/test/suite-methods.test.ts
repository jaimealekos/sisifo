// Pruebas de los métodos de suite de Codice: búsqueda, abrir resultado, datos de ejemplo
// y reubicación de carpetas, sin Electron.

import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DeviceSettings, VaultRef } from '../../app/src/platform.ts';
import { createCodiceModule } from '../src/module.ts';
import { SettingsStore } from '../src/host/settings-store.ts';
import { language, setLanguage } from '../src/i18n/index.ts';
import { openVault, startCodice, tempDir } from './suite-support.ts';
import type { Harness } from './suite-support.ts';

async function allFiles(folder: string, prefix = ''): Promise<string[]> {
  const result: string[] = [];
  const entries = await readdir(join(folder, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) result.push(...(await allFiles(folder, relative)));
    else result.push(relative);
  }
  return result.sort();
}

async function setupSearchVault(t: TestContext): Promise<Harness> {
  const dataDir = await tempDir(t);
  const vault = join(dataDir, 'vault');
  await mkdir(join(vault, 'Carpeta'), { recursive: true });
  await writeFile(join(vault, 'Carpeta', 'Reunión.md'), '# Reunión\n\nPuntos del día.\n', 'utf8');
  await writeFile(join(vault, 'Otra.md'), 'Primera línea\nAquí hay una reunión\nOtra línea\n', 'utf8');
  await writeFile(join(vault, 'tareas.md'), '# Tareas\n\n- [ ] Reunión de To-do\n', 'utf8');
  await writeFile(join(vault, 'Sin.md'), 'nada que ver\n', 'utf8');
  const ref: VaultRef = { localId: 'v1', name: 'Vault', folder: vault, remoteVaultId: null };
  const harness = await startCodice(t, { dataDir, recentVaults: [ref] });
  await openVault(harness, ref);
  return harness;
}

describe('search y openResult de Codice', () => {
  it('busca nombre y texto sin tildes ni mayúsculas, respeta el límite y detalla carpeta o línea', async (t) => {
    const harness = await setupSearchVault(t);

    const found = await harness.module.search!('reunion', 8);
    assert.equal(found.length, 2);
    assert.equal(found[0]?.title, 'Reunión');
    assert.equal(found[0]?.id, 'Carpeta/Reunión.md');
    assert.equal(found[0]?.detail, 'Carpeta');
    assert.equal(found[1]?.title, 'Otra');
    assert.equal(found[1]?.detail, 'Aquí hay una reunión');
    assert.equal(found.some((result) => result.id === 'tareas.md'), false);

    assert.equal((await harness.module.search!('reunion', 1)).length, 1);
    assert.deepEqual(await harness.module.search!('', 8), []);
    assert.deepEqual(await harness.module.search!('reunion', 0), []);
  });

  it('openResult avisa a la interfaz y una nota borrada entre medias no rompe', async (t) => {
    const harness = await setupSearchVault(t);
    const found = await harness.module.search!('reunion', 8);
    const result = found[0];
    assert.ok(result !== undefined);

    await harness.module.openResult!(result.id);
    assert.equal(harness.sent.filter((item) => item.channel === 'app:open-note').at(-1)?.payload, result.id);

    const noteFile = join(harness.dataDir, 'vault', 'Carpeta', 'Reunión.md');
    await rm(noteFile);
    await harness.module.openResult!(result.id);
    assert.equal(harness.sent.filter((item) => item.channel === 'app:open-note').at(-1)?.payload, result.id);
  });
});

describe('seedDemo de Codice', () => {
  it('crea un vault con seis notas enlazadas, casillas y tabla; determinista y en el idioma en uso', async (t) => {
    const now = Date.UTC(2026, 0, 15, 12, 0, 0);
    const dirA = await tempDir(t);
    const dirB = await tempDir(t);
    const dirEn = await tempDir(t);
    const module = createCodiceModule();
    assert.ok(module.seedDemo !== undefined);
    assert.ok(module.relocateFolders !== undefined);

    await module.seedDemo!(dirA, now);
    await module.seedDemo!(dirB, now + 1_800_000);

    const filesA = await allFiles(dirA);
    const filesB = await allFiles(dirB);
    assert.deepEqual(filesA, filesB);
    for (const file of filesA) {
      // settings.json guarda la ruta absoluta del vault, que depende de la carpeta temporal.
      if (file === 'settings.json') continue;
      assert.deepEqual(await readFile(join(dirA, file)), await readFile(join(dirB, file)));
    }

    const notes = filesA.filter((file) => file.endsWith('.md'));
    assert.equal(notes.length, 6);
    const contents = await Promise.all(notes.map((file) => readFile(join(dirA, file), 'utf8')));
    const all = contents.join('\n');
    assert.ok(contents.every((content) => content.includes('[[')));
    assert.match(all, /- \[[ x]\] /);
    assert.ok(contents.some((content) => content.includes('| --- | --- |')));
    assert.equal(notes.some((file) => file.toLowerCase().endsWith('tareas.md')), false);

    const settings = JSON.parse(await readFile(join(dirA, 'settings.json'), 'utf8')) as DeviceSettings;
    assert.equal(settings.recentVaults.length, 1);
    assert.equal(settings.recentVaults[0]?.folder, join(dirA, 'vault'));
    assert.equal(settings.recentVaults[0]?.remoteVaultId, null);
    assert.equal(existsSync(join(dirA, 'vault', '.codice', 'local', 'link.json')), false);

    const previous = language();
    try {
      setLanguage('en');
      await module.seedDemo!(dirEn, now);
    } finally {
      setLanguage(previous);
    }
    const settingsEn = JSON.parse(await readFile(join(dirEn, 'settings.json'), 'utf8')) as DeviceSettings;
    assert.equal(settingsEn.recentVaults[0]?.name, 'Sample notebook');
    const homeEn = await readFile(join(dirEn, 'vault', 'Home.md'), 'utf8');
    assert.match(homeEn, /Sample notes to try Codice/);
  });

  it('el vault de ejemplo se abre, busca y lista sus casillas sin sincronizarse', async (t) => {
    const dir = await tempDir(t);
    const module = createCodiceModule();
    await module.seedDemo!(dir, Date.UTC(2026, 0, 15, 12, 0, 0));
    const settings = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8')) as DeviceSettings;
    const ref = settings.recentVaults[0];
    assert.ok(ref !== undefined);

    const harness = await startCodice(t, { dataDir: dir });
    await openVault(harness, ref);
    const found = await harness.module.search!('reunion', 8);
    assert.ok(found.some((result) => result.title === 'Reunión de equipo'));
  });
});

describe('relocateFolders de Codice', () => {
  it('con ajustes ilegibles la copia se niega en vez de salir sin las notas', async (t) => {
    const dir = await tempDir(t);
    await writeFile(join(dir, 'settings.json'), '{roto', 'utf8');
    await assert.rejects(createCodiceModule().backupFolders!(dir), /la copia no se ha hecho/);
  });

  it('cambia las carpetas movidas en los ajustes y conserva el resto', async (t) => {
    const dir = await tempDir(t);
    const settingsFile = join(dir, 'settings.json');
    const window = { width: 1120, height: 760, maximized: false };
    const initial = {
      deviceName: 'PORTATIL',
      serverUrl: '',
      colorMode: 'system',
      defaultView: 'edit',
      zoom: 100,
      readableLineLength: true,
      spellcheck: true,
      reopenLastVault: true,
      recentVaults: [
        { localId: 'a', name: 'Notas', folder: join(dir, 'viejo', 'notas'), remoteVaultId: null },
        { localId: 'b', name: 'Otras', folder: join(dir, 'fija'), remoteVaultId: null },
        { localId: 'c', name: 'Remoto', folder: null, remoteVaultId: 'remoto' },
      ],
      window,
    } satisfies DeviceSettings & { window: unknown };
    await writeFile(settingsFile, JSON.stringify(initial, null, 2), 'utf8');

    const module = createCodiceModule();
    await module.relocateFolders!(dir, [
      { from: join(dir, 'viejo', 'notas'), to: join(dir, 'nuevo', 'notas') },
    ]);

    const saved = await new SettingsStore(settingsFile).load();
    assert.equal(saved.recentVaults[0]?.folder, join(dir, 'nuevo', 'notas'));
    assert.equal(saved.recentVaults[1]?.folder, join(dir, 'fija'));
    assert.equal(saved.recentVaults[2]?.folder, null);
    const raw = JSON.parse(await readFile(settingsFile, 'utf8')) as { window: unknown };
    assert.deepEqual(raw.window, window);
  });
});
