import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ServerCheck } from '../../src/platform.ts';
import { ConnectVaultDialog } from '../../src/dialogs/index.ts';
import { REF, captureProgress, makeHost, makePlatform, makeSettings } from './support.ts';

afterEach(cleanup);

function renderConnect(platform = makePlatform()) {
  render(
    <ConnectVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={() => {}}
      onClose={() => {}}
    />,
  );
}

test('ConnectVaultDialog: un servidor que rechaza al usuario muestra su texto', async () => {
  const platform = makePlatform({
    checkServer: async (): Promise<ServerCheck> => ({ ok: false, reason: 'forbidden' }),
  });
  renderConnect(platform);
  fireEvent.click(screen.getByRole('button', { name: 'Comprobar' }));
  await screen.findByText(/usuario de Tailscale/);
});

test('ConnectVaultDialog: el progreso de descarga se muestra como «n de m ficheros»', async () => {
  const progress = captureProgress();
  const platform = makePlatform({
    listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno', files: 10 }],
    pickFolder: async () => REF,
    linkVault: async () => REF,
    openVault: async () => progress.host,
  });
  renderConnect(platform);

  fireEvent.click(await screen.findByRole('option', { name: /Cuaderno/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  const connect = screen.getByRole('button', { name: 'Conectar y descargar' });
  await waitFor(() => assert.equal(connect.hasAttribute('disabled'), false));
  fireEvent.click(connect);

  await waitFor(() => assert.equal(progress.ready(), true));
  act(() => progress.emit({ type: 'download-progress', done: 3, total: 10 }));
  await screen.findByText('Descargando 3 de 10 ficheros');
});

test('ConnectVaultDialog: un vault de 0 ficheros abre al terminar sin esperar progreso', async () => {
  const opened: string[] = [];
  let closed = 0;
  const platform = makePlatform({
    listRemoteVaults: async () => [{ id: 'Vacío', name: 'Vacío', files: 0 }],
    pickFolder: async () => REF,
    linkVault: async () => REF,
    openVault: async () => makeHost(),
  });
  render(
    <ConnectVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref.name)}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.click(await screen.findByRole('option', { name: /Vacío/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  const connect = screen.getByRole('button', { name: 'Conectar y descargar' });
  await waitFor(() => assert.equal(connect.hasAttribute('disabled'), false));
  fireEvent.click(connect);

  await waitFor(() => assert.deepEqual(opened, ['Cuaderno']));
  assert.equal(closed, 1);
});

test('ConnectVaultDialog: si falla «Comprobar» de forma inesperada muestra el error y no se queda cargando', async () => {
  const platform = makePlatform({
    checkServer: async () => {
      throw new Error('el servidor no responde');
    },
  });
  renderConnect(platform);
  fireEvent.click(screen.getByRole('button', { name: 'Comprobar' }));
  await screen.findByText('el servidor no responde');
  await waitFor(() =>
    assert.equal(screen.queryByText('Comprobando…') === null, true, 'no debería quedar el aviso «Comprobando…» tras el error'),
  );
});

test('ConnectVaultDialog: si falla openVault tras enlazar, el reintento solo abre', async () => {
  let linkCalls = 0;
  let openCalls = 0;
  const opened: string[] = [];
  const platform = makePlatform({
    listRemoteVaults: async () => [{ id: 'Vacío', name: 'Vacío', files: 0 }],
    pickFolder: async () => REF,
    linkVault: async () => {
      linkCalls += 1;
      return REF;
    },
    openVault: async () => {
      openCalls += 1;
      if (openCalls === 1) throw new Error('el vault no se ha podido abrir');
      return makeHost();
    },
  });
  render(
    <ConnectVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref.name)}
      onClose={() => {}}
    />,
  );

  fireEvent.click(await screen.findByRole('option', { name: /Vacío/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  const connect = screen.getByRole('button', { name: 'Conectar y descargar' });
  await waitFor(() => assert.equal(connect.hasAttribute('disabled'), false));
  fireEvent.click(connect);

  await screen.findByText('el vault no se ha podido abrir');
  fireEvent.click(screen.getByRole('button', { name: 'Conectar y descargar' }));

  await waitFor(() => assert.deepEqual(opened, ['Cuaderno']));
  assert.equal(linkCalls, 1);
  assert.equal(openCalls, 2);
});

test('ConnectVaultDialog: si falla enlazar muestra el error y no abre', async () => {
  const opened: string[] = [];
  const platform = makePlatform({
    listRemoteVaults: async () => [{ id: 'Cuaderno', name: 'Cuaderno', files: 10 }],
    pickFolder: async () => REF,
    linkVault: async () => {
      throw new Error('La carpeta no está vacía.');
    },
  });
  render(
    <ConnectVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref.name)}
      onClose={() => {}}
    />,
  );

  fireEvent.click(await screen.findByRole('option', { name: /Cuaderno/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  const connect = screen.getByRole('button', { name: 'Conectar y descargar' });
  await waitFor(() => assert.equal(connect.hasAttribute('disabled'), false));
  fireEvent.click(connect);

  await screen.findByText('La carpeta no está vacía.');
  assert.deepEqual(opened, []);
});

test('ConnectVaultDialog: si falla la lista, no dice que el servidor está vacío', async () => {
  const platform = makePlatform({
    listRemoteVaults: async () => {
      throw new Error('Sin conexión con el servidor de Codice');
    },
  });
  renderConnect(platform);
  await screen.findByText('No se ha podido leer la lista de vaults del servidor.');
  assert.equal(
    screen.queryByText(/no tiene ningún vault/) === null,
    true,
    'no debería decir que el servidor no tiene vaults',
  );
});
