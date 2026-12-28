import '../support/dom.ts';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/App.tsx';
import type { Platform } from '../../src/platform.ts';
import { serializeWorkspace } from '../../src/workspace/index.ts';
import { createMemoryPlatform, testVaultRef } from '../support/memory-platform.ts';

afterEach(cleanup);

const workspace = serializeWorkspace({
  tabs: [{ id: 't1', path: 'Nota.md', mode: 'edit', history: ['Nota.md'], historyIndex: 0, pinned: false }],
  activeTabId: 't1',
  leftOpen: true,
  leftPanel: 'files',
  leftWidth: null,
  rightOpen: false,
  rightPanel: 'outline',
  expanded: [],
  closedTabs: [],
});

/** Abre la app con «Nota.md» cargada y la paleta abierta. */
async function openPalette(extra: Partial<Platform>): Promise<void> {
  const ref = testVaultRef('v1', 'Cuaderno');
  const memory = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    vaults: [{ ref, files: { 'Nota.md': 'hola', '.codice/workspace-Prueba.json': workspace } }],
  });
  render(<App platform={Object.assign(memory, extra)} />);
  await waitFor(() => assert.ok(document.querySelector('.cm-content')?.textContent?.includes('hola')));
  fireEvent.keyDown(window as never, { key: 'p', ctrlKey: true });
  await screen.findByRole('dialog', { name: 'Paleta de comandos' });
}

const option = () => screen.queryByRole('option', { name: /Exportar a PDF/ });

describe('App: exportar a PDF', () => {
  test('sin plataforma que exporte (PWA) la orden no está ni en la paleta ni en el menú', async () => {
    await openPalette({});
    assert.ok(option() === null, 'la orden está en la paleta');
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    assert.ok(screen.queryByText('Exportar a PDF') === null, 'la orden está en el menú');
  });

  test('la orden exporta la nota y ofrece mostrarla en la carpeta', async () => {
    const names: string[] = [];
    let revealed = 0;
    await openPalette({
      exportPdf: async (name, prepare) => {
        await prepare();
        names.push(`${name}|${document.querySelector('.print-root')?.textContent?.trim()}`);
        return 'D:/Nota.pdf';
      },
      revealExportedPdf: async () => {
        revealed += 1;
      },
    });
    fireEvent.click(option()!);
    await screen.findByText('PDF guardado');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar en la carpeta' }));
    assert.equal(names.length, 1);
    assert.match(names[0]!, /^Nota\|Nota\s*hola$/);
    assert.equal(revealed, 1);
  });

  test('un fallo enseña la causa y retira la copia de impresión', async () => {
    await openPalette({
      exportPdf: async (_name, prepare) => {
        await prepare();
        throw new Error('el fichero está abierto en otro programa');
      },
    });
    const error = console.error;
    console.error = () => {};
    try {
      fireEvent.click(option()!);
      await screen.findByText('No se ha podido exportar a PDF: el fichero está abierto en otro programa');
    } finally {
      console.error = error;
    }
    assert.ok(document.querySelector('.print-root') === null, 'la copia de impresión sigue montada');
  });
});
