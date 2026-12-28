// Canales de la importación de Notion, con puertos simulados y carpetas temporales.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerNotionIpc } from '../src/host/import-notion-ipc.ts';
import type { AppContext } from '../src/suite-contract.ts';

/** ZIP válido con una sola nota, `Hola.md`, que contiene «hola». */
const ZIP = Buffer.from(
  '504b03041400000000000000210088f9a06f040000000400000007000000486f6c612e6d64686f6c61504b0102' +
    '14001400000000000000210088f9a06f0400000004000000070000000000000000000000800100000000486f6c' +
    '612e6d64504b0506000000000100010035000000290000000000',
  'hex',
);

async function setup(t: TestContext, picked: string | null) {
  const vault = await mkdtemp(join(tmpdir(), 'codice-notion-ipc-'));
  t.after(() => rm(vault, { recursive: true, force: true }));
  const zip = join(vault, 'export.zip');
  await writeFile(zip, ZIP);
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const sent: string[] = [];
  let notified = 0;
  const ctx = { window: () => null, webContents: () => ({ send: (channel: string) => sent.push(channel) }) };
  let releaseDialog: () => void = () => {};
  const gate = new Promise<void>((resolve) => (releaseDialog = resolve));
  const cancel = registerNotionIpc(
    (channel, handler) => void handlers.set(channel, handler),
    ctx as unknown as AppContext,
    {
      showOpenDialog: async () => {
        await gate;
        return { canceled: picked === null, filePaths: picked === null ? [] : [zip] };
      },
    },
    () => ({
      folder: vault,
      notifyLocalChange: () => (notified += 1),
    }),
  );
  const call = async (channel: string, ...args: unknown[]): Promise<unknown> => handlers.get(channel)!({}, ...args);
  return { call, cancel, sent, vault, notified: () => notified, releaseDialog };
}

test('importa el ZIP elegido, avisa del progreso y al motor', async (t) => {
  const s = await setup(t, 'zip');
  s.releaseDialog();
  const report = (await s.call('vault:import-notion', 'v1')) as { name: string; notes: number };
  assert.equal(report.notes, 1);
  assert.deepEqual(await readdir(join(s.vault, report.name)), ['Hola.md']);
  assert.deepEqual(s.sent, ['vault:import-progress']);
  assert.equal(s.notified(), 1);
});

test('cancelar el diálogo o la importación devuelve null y no deja carpeta', async (t) => {
  const dismissed = await setup(t, null);
  dismissed.releaseDialog();
  assert.equal(await dismissed.call('vault:import-notion', 'v1'), null);

  const aborted = await setup(t, 'zip');
  const running = aborted.call('vault:import-notion', 'v1');
  await aborted.call('vault:import-cancel');
  aborted.releaseDialog();
  assert.equal(await running, null);
  assert.deepEqual(await readdir(aborted.vault), ['export.zip']);
  assert.equal(aborted.notified(), 0);
});

test('no admite dos importaciones a la vez', async (t) => {
  const s = await setup(t, null);
  const first = s.call('vault:import-notion', 'v1');
  await assert.rejects(s.call('vault:import-notion', 'v1'), /en marcha/);
  s.releaseDialog();
  await first;
});
