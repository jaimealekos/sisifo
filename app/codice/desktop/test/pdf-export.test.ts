// Canales de exportación a PDF y puente del renderer, con puertos simulados y carpetas temporales.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pdfFileName } from '../src/host/pdf-export.ts';
import { isErrorResult } from '../src/ipc-errors.ts';
import { registerIpc, type CodiceState } from '../src/module-ipc.ts';
import type { CodiceIpcEvent, CodicePorts } from '../src/module-ports.ts';
import { createPlatform } from '../src/renderer/platform-bridge.ts';
import type { AppContext } from '../src/suite-contract.ts';

type Handler = (event: CodiceIpcEvent, ...args: unknown[]) => unknown;

interface Setup {
  call(channel: string, ...args: unknown[]): Promise<unknown>;
  callFrom(sender: unknown, channel: string, ...args: unknown[]): Promise<unknown>;
  dialogs: string[];
  prints: unknown[];
  shown: string[];
}

/** Registra el IPC con un diálogo que devuelve `filePath` (null: se cancela). */
function setup(t: TestContext, filePath: string | null, print = async (): Promise<Uint8Array> => new Uint8Array([1, 2])): Setup {
  t.mock.method(console, 'error', () => {});
  const handlers = new Map<string, Handler>();
  const dialogs: string[] = [];
  const prints: unknown[] = [];
  const shown: string[] = [];
  const vista = {};
  const ports: CodicePorts = {
    ipcMain: {
      handle: (channel, listener) => void handlers.set(channel, listener),
      removeHandler: (channel) => void handlers.delete(channel),
      on: () => {},
      removeListener: () => {},
    },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => {}, showItemInFolder: (path) => void shown.push(path) },
    powerMonitor: { on: () => {}, removeListener: () => {} },
    pdf: {
      showSaveDialog: async (_window, options) => {
        dialogs.push(options.defaultPath ?? '');
        return { canceled: filePath === null, filePath: filePath ?? '' };
      },
      printToPDF: async (_webContents, options) => {
        prints.push(options);
        return print();
      },
    },
  };
  const ctx = { webContents: () => vista, window: () => null } as unknown as AppContext;
  registerIpc({} as CodiceState, ports, ctx, {});
  const callFrom = async (sender: unknown, channel: string, ...args: unknown[]): Promise<unknown> =>
    handlers.get(channel)!({ sender }, ...args);
  return { callFrom, call: (channel, ...args) => callFrom(vista, channel, ...args), dialogs, prints, shown };
}

async function tempDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-pdf-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

function message(result: unknown): string {
  assert.ok(isErrorResult(result), 'se esperaba un error');
  return result.__error.message;
}

test('elegir y escribir: A4, fichero escrito sin temporales y se puede mostrar', async (t) => {
  const dir = await tempDir(t);
  const target = join(dir, 'Nota.pdf');
  const s = setup(t, target);
  assert.equal(await s.call('note:export-pdf-path', 'Nota'), true);
  assert.equal(await s.call('note:export-pdf'), target);
  assert.deepEqual([...(await readFile(target))], [1, 2]);
  assert.deepEqual(await readdir(dir), ['Nota.pdf']);
  assert.deepEqual(s.prints, [{ pageSize: 'A4', printBackground: true, preferCSSPageSize: true }]);
  assert.deepEqual(s.dialogs, ['Nota.pdf']);
  await s.call('note:reveal-pdf');
  assert.deepEqual(s.shown, [target]);
});

test('cancelar el diálogo no imprime y no deja ruta para escribir', async (t) => {
  const s = setup(t, null);
  assert.equal(await s.call('note:export-pdf-path', 'Nota'), false);
  assert.match(message(await s.call('note:export-pdf')), /No se ha elegido/);
  assert.equal(s.prints.length, 0);
});

test('un remitente ajeno se rechaza en todos los canales', async (t) => {
  const s = setup(t, 'x.pdf');
  for (const channel of ['note:export-pdf-path', 'note:export-pdf', 'note:reveal-pdf']) {
    assert.match(message(await s.callFrom({}, channel, 'Nota')), /ventana principal/);
  }
  assert.equal(s.dialogs.length, 0);
});

test('escribir sin ruta elegida se rechaza, también por segunda vez; la ruta de la interfaz se ignora', async (t) => {
  const dir = await tempDir(t);
  const s = setup(t, join(dir, 'a.pdf'));
  assert.match(message(await s.call('note:export-pdf', join(dir, 'b.pdf'))), /No se ha elegido/);
  await s.call('note:export-pdf-path', 'a');
  await s.call('note:export-pdf');
  assert.match(message(await s.call('note:export-pdf')), /No se ha elegido/);
  assert.deepEqual(await readdir(dir), ['a.pdf']);
});

test('si falla la impresión no queda ningún fichero y llega la causa', async (t) => {
  const dir = await tempDir(t);
  const s = setup(t, join(dir, 'a.pdf'), async () => {
    throw new Error('sin memoria');
  });
  await s.call('note:export-pdf-path', 'a');
  assert.equal(message(await s.call('note:export-pdf')), 'sin memoria');
  assert.deepEqual(await readdir(dir), []);
});

test('si falla la escritura no queda el temporal y llega la causa', async (t) => {
  const dir = await tempDir(t);
  // Una carpeta con el nombre del destino hace fallar el renombrado.
  await mkdir(join(dir, 'a.pdf', 'dentro'), { recursive: true });
  const s = setup(t, join(dir, 'a.pdf'));
  await s.call('note:export-pdf-path', 'a');
  assert.ok(message(await s.call('note:export-pdf')).length > 0);
  assert.deepEqual(await readdir(dir), ['a.pdf']);
});

test('el nombre sugerido es válido en Windows', () => {
  assert.equal(pdfFileName('a: ¿qué? b'), 'a- ¿qué- b.pdf');
  assert.equal(pdfFileName('Acabado en punto. .'), 'Acabado en punto.pdf');
  assert.equal(pdfFileName('<>|"*/\\'), '-------.pdf');
  assert.equal(pdfFileName('...'), 'Nota.pdf');
  assert.equal(pdfFileName('CON'), '_CON.pdf');
});

test('puente: cancelar no prepara ni escribe', async (t) => {
  const channels: string[] = [];
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.__APP_VERSION__ = '0';
  globals.window = {
    codiceBridge: {
      invoke: async (channel: string) => {
        channels.push(channel);
        return false;
      },
    },
  };
  t.after(() => {
    delete globals.window;
    delete globals.__APP_VERSION__;
  });
  let prepared = false;
  const saved = await createPlatform().exportPdf!('Nota', async () => {
    prepared = true;
  });
  assert.equal(saved, null);
  assert.equal(prepared, false);
  assert.deepEqual(channels, ['note:export-pdf-path']);
});
