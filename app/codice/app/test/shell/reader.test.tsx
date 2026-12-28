import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { App } from '../../src/App.tsx';
import { serializeWorkspace, type WorkspaceState } from '../../src/workspace/index.ts';
import { createMemoryPlatform, testVaultRef } from '../support/memory-platform.ts';

afterEach(cleanup);

const decoder = new TextDecoder();

function workspace(path: string): string {
  const state: WorkspaceState = {
    tabs: [{ id: 't1', path, mode: 'read', history: [path], historyIndex: 0, pinned: false }],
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('clic en la casilla del lector marca la tarea y la guarda', async () => {
  const ref = testVaultRef('v1', 'Cuaderno');
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    vaults: [
      {
        ref,
        files: { 'Tarea.md': '- [ ] a', '.codice/workspace-Prueba.json': workspace('Tarea.md') },
      },
    ],
  });
  render(<App platform={platform} />);

  const checkbox = await waitFor(() => {
    const found = document.querySelector('input.task-list-item-checkbox');
    assert.ok(found !== null, 'el lector debería pintar la casilla');
    return found as HTMLInputElement;
  });
  fireEvent.click(checkbox);
  await sleep(400);

  const host = platform.hosts.get('v1');
  assert.ok(host !== undefined);
  assert.equal(decoder.decode(await host.read('Tarea.md')), '- [x] a');
});
