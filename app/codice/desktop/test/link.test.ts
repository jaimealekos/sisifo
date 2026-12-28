import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearSyncState,
  indexPath,
  journalPath,
  linkChanged,
  linkPath,
  readLink,
  readPreviousLink,
  writeLink,
  type VaultLink,
} from '../src/host/link.ts';

async function tempFolder(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-link-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true });
  });
  return folder;
}

const SAMPLE: VaultLink = {
  serverUrl: 'https://codice.ejemplo.ts.net',
  vaultId: 'Cuaderno',
  vaultName: 'Cuaderno',
};

describe('link', () => {
  it('sin link.json devuelve null', async (t) => {
    const folder = await tempFolder(t);
    assert.equal(await readLink(folder), null);
  });

  it('escribe y lee el enlace, con sangría de 2', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);

    const raw = await readFile(linkPath(folder), 'utf8');
    assert.equal(raw, JSON.stringify(SAMPLE, null, 2));
    assert.match(raw, /\n {2}"serverUrl":/);

    assert.deepEqual(await readLink(folder), SAMPLE);
  });

  it('un link.json incompleto lanza un error claro', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);
    await writeFile(linkPath(folder), '{"serverUrl":"https://x"}', 'utf8');
    await assert.rejects(readLink(folder), /dañado/);
  });

  it('un link.json con JSON inválido lanza un error claro', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);
    await writeFile(linkPath(folder), 'no es json', 'utf8');
    await assert.rejects(readLink(folder), /dañado/);
  });
});

/** Escribe índice y registro previos dentro del vault. */
async function seedLocalState(folder: string): Promise<void> {
  await mkdir(join(folder, '.codice', 'local'), { recursive: true });
  await writeFile(indexPath(folder), '{"format":1,"cursor":609,"entries":[]}', 'utf8');
  await writeFile(journalPath(folder), '[{"at":1,"action":"uploaded","direction":"up"}]', 'utf8');
}

/** Reproduce la regla de `vault:link` del main: vacía el estado local si el enlace cambia. */
async function applyLinkRule(folder: string, next: VaultLink): Promise<void> {
  const previous = await readPreviousLink(folder);
  if (linkChanged(previous, next)) await clearSyncState(folder);
  await writeLink(folder, next);
}

describe('regla de vault:link', () => {
  it('enlazar a otro vault borra index.json y sync-log.json', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);
    await seedLocalState(folder);

    await applyLinkRule(folder, { serverUrl: SAMPLE.serverUrl, vaultId: 'Otro', vaultName: 'Otro' });

    assert.equal(existsSync(indexPath(folder)), false);
    assert.equal(existsSync(journalPath(folder)), false);
    assert.equal((await readLink(folder))?.vaultId, 'Otro');
  });

  it('enlazar al mismo vault no borra el estado local', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);
    await seedLocalState(folder);

    await applyLinkRule(folder, { ...SAMPLE });

    assert.equal(existsSync(indexPath(folder)), true);
    assert.equal(existsSync(journalPath(folder)), true);
  });

  it('sin link previo con estado local, enlazar lo borra', async (t) => {
    const folder = await tempFolder(t);
    await seedLocalState(folder);

    await applyLinkRule(folder, SAMPLE);

    assert.equal(existsSync(indexPath(folder)), false);
    assert.equal(existsSync(journalPath(folder)), false);
  });

  it('cambiar de servidor con el mismo vault también borra el estado local', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);
    await seedLocalState(folder);

    await applyLinkRule(folder, { ...SAMPLE, serverUrl: 'https://otro.ts.net' });

    assert.equal(existsSync(indexPath(folder)), false);
    assert.equal(existsSync(journalPath(folder)), false);
  });
});

describe('readPreviousLink', () => {
  it('sin enlace → null', async (t) => {
    assert.equal(await readPreviousLink(await tempFolder(t)), null);
  });

  it('enlace dañado → null (se rehará)', async (t) => {
    const folder = await tempFolder(t);
    await writeLink(folder, SAMPLE);
    await writeFile(linkPath(folder), 'no es json', 'utf8');
    assert.equal(await readPreviousLink(folder), null);
  });

  it('un fallo distinto de «dañado» se propaga con contexto', async (t) => {
    const folder = await tempFolder(t);
    // link.json como carpeta: leerlo falla con un error que no es JSON dañado.
    await mkdir(linkPath(folder), { recursive: true });
    await assert.rejects(readPreviousLink(folder), /No se pudo leer el enlace del vault/);
  });
});
