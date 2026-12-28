// Ayudante de pruebas de los métodos de suite de Codice: puertos y vista simulados,
// sin Electron y con carpetas temporales limpiadas al terminar.

import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { VaultRef } from '../../app/src/platform.ts';
import { defer, removeDir } from '../../core/test/support/cleanup.ts';
import { createCodiceModule } from '../src/module.ts';
import type { CodiceIpcEvent, CodicePorts } from '../src/module-ports.ts';
import type { AppContext, AppModule, AppStatus } from '../src/suite-contract.ts';

export type Handler = (event: CodiceIpcEvent, ...args: unknown[]) => unknown;

export interface FakeVista {
  send(channel: string, payload: unknown): void;
}

export interface SentEvent {
  channel: string;
  payload: unknown;
}

export interface FakePorts {
  ports: CodicePorts;
  handlers: Map<string, Handler>;
  handledSchemes: string[];
}

export function makePorts(): FakePorts {
  const handlers = new Map<string, Handler>();
  const handledSchemes: string[] = [];
  return {
    handlers,
    handledSchemes,
    ports: {
      ipcMain: {
        handle: (channel, listener) => {
          if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
          handlers.set(channel, listener);
        },
        removeHandler: (channel) => {
          handlers.delete(channel);
        },
        on: () => {},
        removeListener: () => {},
      },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      shell: { openExternal: async () => {}, showItemInFolder: () => {} },
      powerMonitor: { on: () => {}, removeListener: () => {} },
    },
  };
}

export function makeContext(dataDir: string, vista: FakeVista, handledSchemes: string[]): AppContext {
  return {
    dataDir,
    assetsDir: dataDir,
    embedded: true,
    session: {
      protocol: {
        handle: (scheme: string) => {
          if (handledSchemes.includes(scheme)) {
            throw new Error(`Attempted to handle protocol ${scheme} more than once`);
          }
          handledSchemes.push(scheme);
        },
        unhandle: (scheme: string) => {
          const index = handledSchemes.indexOf(scheme);
          if (index !== -1) handledSchemes.splice(index, 1);
        },
      },
    },
    webContents: () => vista as never,
    window: () => null,
    windowAction: () => {},
    showApp: () => {},
    setStatus: (_status: AppStatus) => {},
    setLoginItem: () => {},
  } as unknown as AppContext;
}

export async function tempDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-suite-'));
  defer(t, () => removeDir(folder));
  return folder;
}

export interface Harness {
  module: AppModule;
  handlers: Map<string, Handler>;
  vista: FakeVista;
  sent: SentEvent[];
  dataDir: string;
}

export interface StartOptions {
  recentVaults?: VaultRef[];
  dataDir?: string;
}

export async function startCodice(t: TestContext, options: StartOptions = {}): Promise<Harness> {
  const dataDir = options.dataDir ?? (await tempDir(t));
  if (options.recentVaults !== undefined) {
    await writeFile(
      join(dataDir, 'settings.json'),
      JSON.stringify({ recentVaults: options.recentVaults }),
      'utf8',
    );
  }
  const fake = makePorts();
  const sent: SentEvent[] = [];
  const vista: FakeVista = {
    send: (channel, payload) => {
      sent.push({ channel, payload });
    },
  };
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  await module.start(makeContext(dataDir, vista, fake.handledSchemes));
  return { module, handlers: fake.handlers, vista, sent, dataDir };
}

export async function openVault(
  harness: Harness,
  ref: VaultRef,
): Promise<void> {
  const open = harness.handlers.get('vault:open');
  if (open === undefined) throw new Error('No existe el canal vault:open');
  const result = await open({ sender: harness.vista }, ref);
  if (result !== undefined && result !== null && typeof result === 'object' && '__error' in result) {
    throw new Error(`vault:open falló: ${JSON.stringify(result)}`);
  }
}
