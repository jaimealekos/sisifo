import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ServerError } from '@codice/core';
import { Settings } from '../../src/dialogs/index.ts';
import type { DeviceSettings, Platform, VaultRef } from '../../src/platform.ts';
import { makeHost, makePlatform, makeSettings, REF } from './support.ts';

afterEach(cleanup);

function renderSync(blockedDeletes: string[], onConfirm: () => void) {
  render(
    <Settings
      platform={makePlatform()}
      host={makeHost({ syncStatus: 'blocked', confirmDeletes: onConfirm })}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      vault={REF}
      onVaultLinked={async () => {}}
      theme={{ active: null, list: [], issues: [], contrast: [] }}
      sync={{ lastCycleAt: null, blockedDeletes }}
      onSelectTheme={() => {}}
      onCreateTheme={async () => {}}
      onImportTheme={async () => {}}
      onReloadThemes={async () => {}}
      initialSection="sync"
      onClose={() => {}}
    />,
  );
}

test('Sincronización: con 2 borrados frenados muestra el recuadro y confirma', () => {
  let confirmed = 0;
  renderSync(['a.md', 'b.md'], () => (confirmed += 1));
  assert.ok(screen.getByText(/Se han frenado 2 borrados/));
  fireEvent.click(screen.getByRole('button', { name: 'Borrar en el servidor' }));
  assert.equal(confirmed, 1);
});

test('Sincronización: sin borrados no hay recuadro ni botón de confirmar', () => {
  renderSync([], () => {});
  assert.equal(
    screen.queryByText(/Se han frenado/) === null,
    true,
    'no debería aparecer el recuadro de borrados frenados',
  );
  assert.equal(
    screen.queryByRole('button', { name: 'Borrar en el servidor' }) === null,
    true,
    'no debería aparecer el botón «Borrar en el servidor»',
  );
});

function renderUpload(serverUrl: string, linkVault = async (ref: VaultRef | null) => ({ ...ref!, remoteVaultId: 'srv-1' })) {
  const saved: DeviceSettings[] = [];
  const linked: VaultRef[] = [];
  const created: string[] = [];
  render(
    <Settings
      platform={makePlatform({
        createRemoteVault: async (name: string) => {
          created.push(name);
          return { id: 'srv-1', name, files: 0 };
        },
        linkVault,
      })}
      host={makeHost()}
      settings={makeSettings({ serverUrl, recentVaults: [REF] })}
      onSettingsChange={(s) => saved.push(s)}
      vault={REF}
      onVaultLinked={async (ref) => {
        linked.push(ref);
      }}
      theme={{ active: null, list: [], issues: [], contrast: [] }}
      sync={{ lastCycleAt: null, blockedDeletes: [] }}
      onSelectTheme={() => {}}
      onCreateTheme={async () => {}}
      onImportTheme={async () => {}}
      onReloadThemes={async () => {}}
      initialSection="sync"
      onClose={() => {}}
    />,
  );
  return { saved, linked, created };
}

test('Sincronización: «Subir al servidor» crea el vault remoto, lo vincula, guarda la referencia y reabre', async () => {
  const { saved, linked, created } = renderUpload('https://codice.test');
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.deepEqual(created, [REF.name]);
  assert.equal(linked[0]!.remoteVaultId, 'srv-1');
  assert.equal(saved.at(-1)!.recentVaults[0]!.remoteVaultId, 'srv-1');
});

test('Sincronización: sin servidor configurado «Subir al servidor» está desactivado', () => {
  renderUpload('');
  assert.equal((screen.getByRole('button', { name: 'Subir al servidor' }) as HTMLButtonElement).disabled, true);
});

test('Sincronización: si falla la subida muestra el error y no reabre', async () => {
  const { linked } = renderUpload('https://codice.test', async () => {
    throw new Error('La carpeta ya está vinculada a otro vault.');
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  await screen.findByText('La carpeta ya está vinculada a otro vault.');
  assert.equal(linked.length, 0);
});

function renderUploadPlatform(over: Partial<Platform>) {
  const saved: DeviceSettings[] = [];
  const linked: VaultRef[] = [];
  render(
    <Settings
      platform={makePlatform(over)}
      host={makeHost()}
      settings={makeSettings({ serverUrl: 'https://codice.test', recentVaults: [REF] })}
      onSettingsChange={(s) => saved.push(s)}
      vault={REF}
      onVaultLinked={async (ref) => {
        linked.push(ref);
      }}
      theme={{ active: null, list: [], issues: [], contrast: [] }}
      sync={{ lastCycleAt: null, blockedDeletes: [] }}
      onSelectTheme={() => {}}
      onCreateTheme={async () => {}}
      onImportTheme={async () => {}}
      onReloadThemes={async () => {}}
      initialSection="sync"
      onClose={() => {}}
    />,
  );
  return { saved, linked };
}

const VAULT_EXISTS: Partial<Platform> = {
  createRemoteVault: async () => {
    throw new ServerError(409, 'vault_exists', 'ya existe');
  },
  listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno', files: 5 }],
};

test('Sincronización: 409 vault_exists con el vault vacío enlaza sin abrir la ventana', async () => {
  const linkCalls: string[] = [];
  const { linked } = renderUploadPlatform({
    createRemoteVault: async () => {
      throw new ServerError(409, 'vault_exists', 'ya existe');
    },
    listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno', files: 0 }],
    linkVault: async (ref, remote) => {
      linkCalls.push(remote.id);
      return { ...ref!, remoteVaultId: remote.id };
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.deepEqual(linkCalls, ['Cuaderno']);
  assert.equal(
    screen.queryByText(/Ya existe «Cuaderno» en el servidor/) === null,
    true,
    'no debería aparecer el aviso de vault ya existente',
  );
});

test('Sincronización: 409 vault_exists con ficheros abre la ventana con el recuento', async () => {
  renderUploadPlatform(VAULT_EXISTS);
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  await screen.findByText('Ya existe «Cuaderno» en el servidor');
  assert.ok(screen.getByText(/5 ficheros/));
});

test('Sincronización: «Unir con el del servidor» enlaza el vault existente', async () => {
  const { linked } = renderUploadPlatform({
    ...VAULT_EXISTS,
    linkVault: async (ref, remote) => ({ ...ref!, remoteVaultId: remote.id }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Unir con el del servidor' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.equal(linked[0]!.remoteVaultId, 'Cuaderno');
});

test('Sincronización: «Subir con otro nombre» crea el vault propuesto y el ref lleva ese nombre', async () => {
  const created: string[] = [];
  const { saved, linked } = renderUploadPlatform({
    createRemoteVault: async (name) => {
      created.push(name);
      if (name === 'Cuaderno') throw new ServerError(409, 'vault_exists', 'ya existe');
      return { id: name, name, files: 0 };
    },
    listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno', files: 5 }],
    linkVault: async (ref, remote) => ({ ...ref!, remoteVaultId: remote.id }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Subir con otro nombre' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.deepEqual(created, ['Cuaderno', 'Cuaderno 2']);
  assert.equal(linked[0]!.name, 'Cuaderno 2');
  assert.equal(saved.at(-1)!.recentVaults[0]!.name, 'Cuaderno 2');
});

test('Sincronización: «Borrar el del servidor y subir este» borra, recrea y enlaza', async () => {
  const events: string[] = [];
  let deleted = false;
  const { linked } = renderUploadPlatform({
    createRemoteVault: async (name) => {
      if (!deleted) throw new ServerError(409, 'vault_exists', 'ya existe');
      events.push(`create:${name}`);
      return { id: name, name, files: 0 };
    },
    listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno', files: 5 }],
    deleteRemoteVault: async (name) => {
      deleted = true;
      events.push(`delete:${name}`);
    },
    linkVault: async (ref, remote) => ({ ...ref!, remoteVaultId: remote.id }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Borrar el del servidor y subir este' }));
  fireEvent.change(screen.getByLabelText('Escribe «Cuaderno» para confirmar'), { target: { value: 'Cuaderno' } });
  fireEvent.click(screen.getByRole('button', { name: 'Borrar y subir' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.deepEqual(events, ['delete:Cuaderno', 'create:Cuaderno']);
});

test('Sincronización: borrar usa el nombre del vault remoto y tolera vault_not_found', async () => {
  const deleted: string[] = [];
  const created: string[] = [];
  const { linked } = renderUploadPlatform({
    createRemoteVault: async (name) => {
      created.push(name);
      if (created.length === 1) throw new ServerError(409, 'vault_exists', 'ya existe');
      return { id: name, name, files: 0 };
    },
    listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno servidor', files: 5 }],
    deleteRemoteVault: async (name) => {
      deleted.push(name);
      throw new ServerError(404, 'vault_not_found', 'no existe');
    },
    linkVault: async (ref, remote) => ({ ...ref!, remoteVaultId: remote.id }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Borrar el del servidor y subir este' }));
  fireEvent.change(screen.getByLabelText('Escribe «Cuaderno» para confirmar'), { target: { value: 'Cuaderno' } });
  fireEvent.click(screen.getByRole('button', { name: 'Borrar y subir' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.deepEqual(deleted, ['Cuaderno servidor']);
  assert.deepEqual(created, ['Cuaderno', 'Cuaderno servidor']);
  assert.equal(linked[0]!.remoteVaultId, 'Cuaderno servidor');
});

test('Sincronización: «Subir con otro nombre» enlaza el vault vacío que ya existía', async () => {
  let lists = 0;
  const { linked } = renderUploadPlatform({
    createRemoteVault: async () => {
      throw new ServerError(409, 'vault_exists', 'ya existe');
    },
    listRemoteVaults: async () => {
      lists += 1;
      return lists === 1
        ? [{ id: 'Cuaderno', name: 'Cuaderno', files: 5 }]
        : [
            { id: 'Cuaderno', name: 'Cuaderno', files: 5 },
            { id: 'Cuaderno 2', name: 'Cuaderno 2', files: 0 },
          ];
    },
    linkVault: async (ref, remote) => ({ ...ref!, remoteVaultId: remote.id }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Subir con otro nombre' }));
  await waitFor(() => assert.equal(linked.length, 1));
  assert.equal(linked[0]!.name, 'Cuaderno 2');
  assert.equal(linked[0]!.remoteVaultId, 'Cuaderno 2');
  assert.equal(screen.queryByText(/También existe/) === null, true, 'no debería aparecer el aviso de otro vault duplicado');
});

test('Sincronización: «Subir con otro nombre» con el nombre ocupado avisa dentro de la ventana', async () => {
  let lists = 0;
  const { linked } = renderUploadPlatform({
    createRemoteVault: async () => {
      throw new ServerError(409, 'vault_exists', 'ya existe');
    },
    listRemoteVaults: async () => {
      lists += 1;
      return lists === 1
        ? [{ id: 'Cuaderno', name: 'Cuaderno', files: 5 }]
        : [
            { id: 'Cuaderno', name: 'Cuaderno', files: 5 },
            { id: 'Cuaderno 2', name: 'Cuaderno 2', files: 4 },
          ];
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Subir con otro nombre' }));
  await screen.findByText('También existe «Cuaderno 2» en el servidor.');
  assert.equal(linked.length, 0);
  assert.ok(screen.getByText('Ya existe «Cuaderno» en el servidor'));
});

test('Sincronización: un error de la acción se ve en la ventana de conflicto sin cerrarla', async () => {
  const { linked } = renderUploadPlatform({
    ...VAULT_EXISTS,
    linkVault: async () => {
      throw new Error('el servidor no responde');
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Subir al servidor' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Unir con el del servidor' }));
  await screen.findByText('el servidor no responde');
  assert.ok(screen.getByText('Ya existe «Cuaderno» en el servidor'));
  assert.equal(linked.length, 0);
});

test('Sincronización: un vault ya vinculado no ofrece subirlo', () => {
  render(
    <Settings
      platform={makePlatform()}
      host={makeHost()}
      settings={makeSettings({ serverUrl: 'https://codice.test' })}
      onSettingsChange={() => {}}
      vault={{ ...REF, remoteVaultId: 'srv-1' }}
      onVaultLinked={async () => {}}
      theme={{ active: null, list: [], issues: [], contrast: [] }}
      sync={{ lastCycleAt: null, blockedDeletes: [] }}
      onSelectTheme={() => {}}
      onCreateTheme={async () => {}}
      onImportTheme={async () => {}}
      onReloadThemes={async () => {}}
      initialSection="sync"
      onClose={() => {}}
    />,
  );
  assert.equal(
    screen.queryByRole('button', { name: 'Subir al servidor' }) === null,
    true,
    'no debería ofrecerse «Subir al servidor» en la sección de sincronización',
  );
});
