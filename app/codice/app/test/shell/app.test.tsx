import '../support/dom.ts';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/App.tsx';
import { serializeWorkspace, type WorkspaceState } from '../../src/workspace/index.ts';
import { createMemoryPlatform, testVaultRef } from '../support/memory-platform.ts';

afterEach(() => {
  cleanup();
  window.innerWidth = 1280;
});

const decoder = new TextDecoder();
const encoder = new TextEncoder();

function workspaceWith(path: string, mode: 'edit' | 'read'): string {
  const state: WorkspaceState = {
    tabs: [{ id: 't1', path, mode, history: [path], historyIndex: 0, pinned: false }],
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

describe('App: arranque', () => {
  test('sin vaults conocidos muestra la bienvenida', async () => {
    const platform = createMemoryPlatform();
    render(<App platform={platform} />);
    await screen.findByText('Crear un vault nuevo');
  });

  test('con un vault reciente pinta el árbol y las pestañas del workspace guardado', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [
        {
          ref,
          files: {
            'Nota.md': 'hola',
            'Otra.md': 'adios',
            '.codice/workspace-Prueba.json': workspaceWith('Nota.md', 'edit'),
          },
        },
      ],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');
    assert.ok(screen.getAllByText('Nota').length > 0);
    const tabs = screen.getAllByRole('tab');
    assert.ok(tabs.some((tab) => tab.textContent?.includes('Nota')), 'la pestaña guardada debería estar abierta');
  });
});

describe('App: árbol y editor', () => {
  test('clic en una nota abre su pestaña y escribir guarda en el host', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');

    fireEvent.click(screen.getByRole('treeitem', { name: /Nota/ }));
    await waitFor(() => {
      assert.ok(screen.getAllByRole('tab').some((tab) => tab.textContent?.includes('Nota')));
    });

    const content = await waitFor(() => {
      const found = document.querySelector('.cm-content');
      assert.ok(found !== null, 'debería montarse el editor');
      return found;
    });
    const user = userEvent.setup();
    await user.type(content, 'X');
    await sleep(400);

    const host = platform.hosts.get('v1');
    assert.ok(host !== undefined);
    assert.ok(decoder.decode(await host.read('Nota.md')).includes('X'));
  });

  test('al cambiar de nota el editor muestra la nueva y no contamina la anterior', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [
        {
          ref,
          files: {
            'A.md': 'texto A',
            'B.md': 'texto B',
            '.codice/workspace-Prueba.json': workspaceWith('A.md', 'edit'),
          },
        },
      ],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.match(document.querySelector('.cm-content')?.textContent ?? '', /texto A/));

    fireEvent.click(screen.getByRole('treeitem', { name: 'B' }));
    await waitFor(() => assert.match(document.querySelector('.cm-content')?.textContent ?? '', /texto B/));

    const content = document.querySelector('.cm-content');
    assert.ok(content !== null);
    const user = userEvent.setup();
    await user.type(content, 'X');
    await sleep(400);

    const host = platform.hosts.get('v1');
    assert.ok(host !== undefined);
    const a = decoder.decode(await host.read('A.md'));
    const b = decoder.decode(await host.read('B.md'));
    assert.equal(a, 'texto A');
    assert.ok(b.includes('X'), 'B debería conservar lo tecleado');
    assert.ok(!b.includes('texto A'), 'B no debe recibir el texto de A');
  });

  test('cambio rápido A→B antes de que termine la carga no muestra el texto de A', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      readDelayMs: 60,
      vaults: [
        {
          ref,
          files: {
            'A.md': 'texto A',
            'B.md': 'texto B',
            '.codice/workspace-Prueba.json': workspaceWith('A.md', 'edit'),
          },
        },
      ],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.match(document.querySelector('.cm-content')?.textContent ?? '', /texto A/));

    fireEvent.click(screen.getByRole('treeitem', { name: 'B' }));
    await sleep(10);
    assert.ok(!(document.querySelector('.cm-content')?.textContent ?? '').includes('texto A'));

    await waitFor(() => assert.match(document.querySelector('.cm-content')?.textContent ?? '', /texto B/));
  });

  test('un cambio externo se refleja en el editor sin cambios locales', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [
        {
          ref,
          files: { 'Nota.md': 'hola', '.codice/workspace-Prueba.json': workspaceWith('Nota.md', 'edit') },
        },
      ],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.ok(document.querySelector('.cm-content') !== null));

    const host = platform.hosts.get('v1');
    assert.ok(host !== undefined);
    await host.write('Nota.md', encoder.encode('nuevo texto'));
    platform.emit('v1', { type: 'file-changed', path: 'Nota.md' });

    await waitFor(() => {
      assert.match(document.querySelector('.cm-content')?.textContent ?? '', /nuevo texto/);
    });
  });

  test('un fichero borrado fuera deja la pestaña vacía y avisa', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [
        {
          ref,
          files: { 'Nota.md': 'hola', '.codice/workspace-Prueba.json': workspaceWith('Nota.md', 'edit') },
        },
      ],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.ok(document.querySelector('.cm-content') !== null));

    platform.emit('v1', { type: 'file-deleted', path: 'Nota.md' });

    await screen.findByText(/se ha eliminado/);
    await waitFor(() =>
      assert.equal(
        document.querySelector('.cm-content') === null,
        true,
        'el editor no debería seguir abierto tras eliminar el fichero',
      ),
    );
  });
});

describe('App: sincronización y conflicto', () => {
  test('cambiar de vault da de baja los oyentes del vault anterior', async () => {
    const ref1 = testVaultRef('v1', 'Cuaderno');
    const ref2 = testVaultRef('v2', 'Cuaderno 2');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref1, ref2] },
      vaults: [
        { ref: ref1, files: { 'A.md': 'a' } },
        { ref: ref2, files: { 'B.md': 'b' } },
      ],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');

    fireEvent.click(screen.getByRole('button', { name: 'Cuaderno' }));
    fireEvent.click(await screen.findByText('Cuaderno 2'));
    await waitFor(() => assert.ok(platform.hosts.get('v2') !== undefined));
    await screen.findByText('B');

    platform.emit('v1', { type: 'error', error: new Error('fallo del vault viejo') });
    await sleep(20);
    assert.equal(
      screen.queryByText('fallo del vault viejo') === null,
      true,
      'no debería verse el error del vault anterior',
    );
  });

  test('una copia de conflicto hace que la barra de estado muestre «Conflicto en 1 nota»', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [
        {
          ref,
          files: { 'Nota (conflicto EQUIPO 2026-10-06 1200).md': 'copia' },
        },
      ],
    });
    render(<App platform={platform} />);
    await screen.findByText('Conflicto en 1 nota');
  });

  test('un vault local sin servidor muestra «Solo en este equipo» abajo a la izquierda', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');
    const button = screen.getByRole('button', { name: 'Estado de sincronización: Solo en este equipo' });
    assert.ok(button.closest('.status-sync-bar'));
  });

  test('un vault vinculado al servidor muestra el botón de sincronización', async () => {
    const ref = { ...testVaultRef('v1', 'Cuaderno'), remoteVaultId: 'Cuaderno' };
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');
    const button = screen.getByRole('button', { name: /Estado de sincronización/ });
    assert.doesNotMatch(button.getAttribute('aria-label') ?? '', /Solo en este equipo/);
  });

  test('«Subir al servidor» en Ajustes vincula el vault abierto y aparece el estado de sincronización', async () => {
    const ref = testVaultRef('v1', 'Apuntes');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref], serverUrl: 'https://codice.test' },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');
    screen.getByRole('button', { name: 'Estado de sincronización: Solo en este equipo' });
    await userEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    await userEvent.click(await screen.findByRole('tab', { name: /Sincronización/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Subir al servidor' }));
    await waitFor(() =>
      assert.equal(
        screen.queryByRole('button', { name: 'Estado de sincronización: Solo en este equipo' }) === null,
        true,
        'no debería quedar el estado «Solo en este equipo»',
      ),
    );
    screen.getByRole('button', { name: /Estado de sincronización/ });
  });

  test('«Cerrar vault» cierra el host, muestra la ventana «Vaults» y no lo reabre al arrancar', async () => {
    const ref = testVaultRef('v1', 'Apuntes');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');
    await userEvent.click(screen.getByRole('button', { name: /Apuntes/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cerrar vault' }));
    await screen.findByRole('dialog', { name: 'Vaults' });
    assert.equal(screen.queryByRole('tree') === null, true, 'no debería quedar el árbol del vault cerrado');
    assert.equal((await platform.loadSettings()).reopenLastVault, false);

    cleanup();
    render(<App platform={platform} />);
    await screen.findByRole('dialog', { name: 'Vaults' });
    assert.equal(screen.queryByRole('tree') === null, true, 'no debería quedar el árbol del vault cerrado');
  });

  test('abrir un vault desde la ventana «Vaults» tras cerrarlo vuelve a reabrirlo al arrancar', async () => {
    const ref = testVaultRef('v1', 'Apuntes');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref], reopenLastVault: false },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    const dialog = await screen.findByRole('dialog', { name: 'Vaults' });
    await userEvent.click(within(dialog).getByText('Apuntes'));
    await screen.findByRole('tree');
    assert.equal(
      screen.queryByRole('dialog', { name: 'Vaults' }) === null,
      true,
      'no debería quedar abierta la ventana de vaults',
    );
    assert.equal((await platform.loadSettings()).reopenLastVault, true);
  });

  test('«Gestionar vaults…» del menú del vault abre el gestor de vaults, no los ajustes', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');
    await userEvent.click(screen.getByRole('button', { name: /Cuaderno/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Gestionar vaults/ }));
    await screen.findByRole('dialog', { name: 'Vaults' });
    assert.equal(
      screen.queryByRole('dialog', { name: 'Ajustes' }) === null,
      true,
      'no debería abrirse la ventana de ajustes',
    );
  });
});

describe('App: responsive', () => {
  test('a 375 px usa la disposición móvil, con barra inferior y sin ribbon', async () => {
    window.innerWidth = 375;
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.ok(document.querySelector('.mobile-bottom-bar') !== null));
    assert.equal(document.querySelector('.ribbon') === null, true, 'no debería verse el ribbon en móvil');
  });

  test('en el móvil, «…» ofrece «Eliminar nota…» con una nota abierta y la manda a la papelera', async () => {
    window.innerWidth = 375;
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await waitFor(() => assert.ok(document.querySelector('.mobile-bottom-bar') !== null));

    await userEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    assert.equal(
      screen.queryByRole('menuitem', { name: /Eliminar nota/ }) === null,
      true,
      'sin nota abierta no debería ofrecerse «Eliminar nota»',
    );
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'Nota nueva' }));
    await waitFor(() => assert.equal(platform.hosts.get('v1')?.fs.files.size, 2));
    const created = [...platform.hosts.get('v1')!.fs.files.keys()].find((path) => path !== 'Nota.md')!;

    await userEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Eliminar nota/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => assert.equal(platform.hosts.get('v1')?.fs.files.has(created), false));
    assert.ok(platform.hosts.get('v1')?.fs.files.has('Nota.md'));
  });
});

describe('App: selector rápido', () => {
  test('sin coincidencias ofrece crear la nota y Mayús+Intro la crea', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');

    fireEvent.keyDown(window, { key: 'o', ctrlKey: true });
    const input = await screen.findByRole('combobox');
    fireEvent.change(input, { target: { value: 'xyz' } });
    await screen.findByText('Crear nota «xyz»');

    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    await waitFor(() => {
      assert.ok(platform.hosts.get('v1')?.fs.files.has('xyz.md'));
    });
  });

  test('con una coincidencia no aparece la fila de crear', async () => {
    const ref = testVaultRef('v1', 'Cuaderno');
    const platform = createMemoryPlatform({
      settings: { recentVaults: [ref] },
      vaults: [{ ref, files: { 'xyz.md': 'hola' } }],
    });
    render(<App platform={platform} />);
    await screen.findByRole('tree');

    fireEvent.keyDown(window, { key: 'o', ctrlKey: true });
    const input = await screen.findByRole('combobox');
    fireEvent.change(input, { target: { value: 'xyz' } });
    await waitFor(() => assert.ok(screen.queryByText('Crear nota «xyz»') === null));
  });
});
