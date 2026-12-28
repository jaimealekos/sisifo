import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FileSyncState, SyncLogEntry } from '@codice/core';
import { App } from '../../src/App.tsx';
import { serializeWorkspace, type WorkspaceState } from '../../src/workspace/index.ts';
import { createMemoryPlatform, testVaultRef, type MemoryPlatform } from '../support/memory-platform.ts';
import type { VaultRef } from '../../src/platform.ts';

afterEach(cleanup);

const NOW = Date.now();

function file(path: string, kind: FileSyncState['kind']): FileSyncState {
  return { path, kind, size: 12, version: 1, syncedAt: NOW - 30_000 };
}

function entry(at: number, extra: Partial<SyncLogEntry>): SyncLogEntry {
  return { at, action: 'uploaded', direction: 'up', ...extra };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function workspaceWith(path: string): string {
  const state: WorkspaceState = {
    tabs: [{ id: 't1', path, mode: 'edit', history: [path], historyIndex: 0, pinned: false }],
    activeTabId: 't1',
    leftOpen: true,
    leftPanel: 'files',
    leftWidth: null,
    rightOpen: false,
    rightPanel: 'outline',
    expanded: [],
    closedTabs: [],
  };
  return serializeWorkspace(state);
}

async function setup(): Promise<{ platform: MemoryPlatform; ref: VaultRef }> {
  const ref: VaultRef = { ...testVaultRef('v1', 'Apuntes'), remoteVaultId: 'Apuntes' };
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref], serverUrl: 'https://codice.example.ts.net' },
    vaults: [{ ref, files: { 'Nota.md': 'hola', 'Proyectos/a.md': 'a', 'Proyectos/b.md': 'b' } }],
  });
  await platform.openVault(ref);
  const host = platform.hosts.get(ref.localId)!;
  host.syncStatus = 'idle';
  host.syncFileStates = [
    file('Nota.md', 'synced'),
    file('Proyectos/a.md', 'synced'),
    file('Proyectos/b.md', 'failed'),
    file('.codice/local/link.json', 'excluded'),
  ];
  host.syncLogEntries = [
    entry(NOW - 120_000, { action: 'uploaded', path: 'Nota.md', bytes: 12 }),
    entry(NOW - 60_000, { action: 'failed', direction: 'none', path: 'Proyectos/b.md', detail: 'no se pudo leer' }),
  ];
  return { platform, ref };
}

async function openSync(platform: MemoryPlatform): Promise<void> {
  render(<App platform={platform} />);
  await screen.findByRole('tree');
  await userEvent.click(screen.getByRole('button', { name: /Estado de sincronización/ }));
}

test('SyncView: barra, leyenda, mapa por carpetas y registro; «Fallos» filtra', async () => {
  const { platform } = await setup();
  await openSync(platform);

  await screen.findByText('1 fichero no se ha podido sincronizar');
  assert.ok(document.querySelector('.sync-proportion') !== null, 'debe pintarse la barra de proporción');
  assert.ok(screen.getByText('2 sincronizados'));
  assert.ok(screen.getByText('1 con error'));
  assert.ok(screen.getByText('1 excluido'));
  assert.ok(screen.getByText('Raíz del vault'));
  assert.ok(screen.getAllByText('Proyectos').length > 0);
  assert.ok(screen.getByText('Subido'));
  assert.ok(screen.getByText('Falló'));

  await userEvent.click(screen.getByRole('button', { name: 'Fallos' }));
  await waitFor(() =>
    assert.equal(screen.queryByText('Subido') === null, true, 'no debería verse «Subido» con el filtro de fallos'),
  );
  assert.ok(screen.getByText('Falló'));
});

test('SyncView: si el estado filtrado desaparece, la leyenda se resetea', async () => {
  const { platform, ref } = await setup();
  await openSync(platform);
  await screen.findByText('1 fichero no se ha podido sincronizar');

  await userEvent.click(screen.getByRole('button', { name: '1 con error' }));
  await waitFor(() =>
    assert.equal(screen.queryByText('Subido') === null, true, 'no debería verse «Subido» con el filtro de error'),
  );

  const host = platform.hosts.get(ref.localId)!;
  host.syncFileStates = [file('Nota.md', 'synced'), file('Proyectos/a.md', 'synced'), file('.codice/local/link.json', 'excluded')];
  host.emit({ type: 'status', status: 'idle' });

  await waitFor(() => assert.ok(screen.getByText('Subido')), { timeout: 4000 });
  assert.equal(screen.queryByText('1 con error') === null, true, 'no debería quedar la etiqueta «1 con error»');
});

test('VaultMap: un solo tabstop, flechas mueven y una tesela no-nota filtra', async () => {
  const { platform, ref } = await setup();
  const host = platform.hosts.get(ref.localId)!;
  host.syncFileStates = [file('Proyectos/a.md', 'synced'), file('Proyectos/data.json', 'synced')];
  host.syncLogEntries = [entry(NOW - 10_000, { action: 'downloaded', direction: 'down', path: 'Proyectos/data.json' })];
  await openSync(platform);

  const grid = await screen.findByRole('grid', { name: 'Proyectos' });
  const cells = within(grid).getAllByRole('gridcell');
  assert.equal(cells.length, 2);
  assert.equal(cells.filter((cell) => cell.getAttribute('tabindex') === '0').length, 1);

  cells[0]!.focus();
  fireEvent.keyDown(grid, { key: 'ArrowRight' });
  assert.equal(document.activeElement, cells[1]);

  fireEvent.click(cells[1]!);
  await screen.findByText(/Fichero: Proyectos\/data\.json/);
});

test('VaultMap: clic en una nota la abre en pestaña nueva', async () => {
  const ref = testVaultRef('v1', 'Apuntes');
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    vaults: [
      {
        ref,
        files: {
          'Proyectos/a.md': 'a',
          '.codice/workspace-Prueba.json': workspaceWith(':sync'),
        },
      },
    ],
  });
  await platform.openVault(ref);
  const host = platform.hosts.get('v1')!;
  host.syncStatus = 'idle';
  host.syncFileStates = [file('Proyectos/a.md', 'synced')];
  render(<App platform={platform} />);

  const grid = await screen.findByRole('grid', { name: 'Proyectos' });
  fireEvent.click(within(grid).getAllByRole('gridcell')[0]!);
  await waitFor(() => assert.equal(document.querySelectorAll('.tab-strip .tab').length, 2));
});

test('useVaultSession: los eventos log no piden syncFiles ni syncLog', async () => {
  const { platform } = await setup();
  render(<App platform={platform} />);
  await screen.findByRole('tree');
  const host = platform.hosts.get('v1')!;
  const before = host.syncFilesCalls + host.syncLogCalls;

  for (let index = 0; index < 3; index += 1) {
    host.emit({ type: 'log', entry: entry(NOW, { path: 'Nota.md' }) });
  }
  await sleep(100);
  assert.equal(host.syncFilesCalls + host.syncLogCalls, before);
});

test("NoteView: la pestaña ':sync' abre la vista de sincronización", async () => {
  const ref = testVaultRef('v1', 'Apuntes');
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    vaults: [{ ref, files: { 'Nota.md': 'hola', '.codice/workspace-Prueba.json': workspaceWith(':sync') } }],
  });
  render(<App platform={platform} />);
  await waitFor(() => assert.ok(document.querySelector('.sync-view') !== null, 'debería montarse SyncView'));
  await screen.findByRole('tab', { name: /Sincronización/ });
  assert.equal(
    document.querySelector('.cm-editor') === null,
    true,
    'no debería montarse el editor en la pestaña de sincronización',
  );
});

test("TabSwitcher: muestra «Sincronización» para la ruta ':sync'", async () => {
  window.innerWidth = 375;
  try {
    const ref = testVaultRef('v1', 'Apuntes');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref], deviceName: 'Prueba' },
      vaults: [{ ref, files: { 'Nota.md': 'hola', '.codice/workspace-Prueba.json': workspaceWith(':sync') } }],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.ok(document.querySelector('.mobile-bottom-bar') !== null));
    await userEvent.click(screen.getByRole('button', { name: /Pestañas abiertas/ }));
    await waitFor(() => assert.equal(document.querySelector('.tab-card-title')?.textContent, 'Sincronización'));
  } finally {
    window.innerWidth = 1280;
  }
});

test('VaultMap: el tooltip aparece al entrar el ratón, sin title nativo, y se va al salir', async () => {
  const { platform } = await setup();
  await openSync(platform);

  const grid = await screen.findByRole('grid', { name: 'Proyectos' });
  const cell = within(grid).getAllByRole('gridcell')[0]!;
  assert.equal(cell.hasAttribute('title'), false);

  fireEvent.mouseOver(cell);
  const tooltip = screen.getByRole('tooltip');
  assert.match(tooltip.textContent ?? '', /Proyectos\/a\.md/);

  fireEvent.mouseLeave(document.querySelector('.sync-map')!);
  assert.equal(
    screen.queryByRole('tooltip') === null,
    true,
    'el tooltip no debería seguir visible al salir el ratón',
  );
});

test('ExcludedList: lista los excluidos con su motivo entre el mapa y el registro', async () => {
  const { platform } = await setup();
  await openSync(platform);

  const section = await screen.findByRole('region', { name: 'Ficheros excluidos' });
  const rows = within(section).getAllByRole('listitem');
  assert.equal(rows.length, 1);
  assert.match(rows[0]!.textContent ?? '', /\.codice\/local\/link\.json/);

  const order = [...document.querySelectorAll('.sync-map, .sync-excluded, .sync-log')].map((node) => node.className.split(' ')[0]);
  assert.deepEqual(order, ['sync-map', 'sync-excluded', 'sync-log']);
});
