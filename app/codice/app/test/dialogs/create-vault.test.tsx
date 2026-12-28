import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ServerError } from '@codice/core';
import type { VaultRef } from '../../src/platform.ts';
import { CreateVaultDialog } from '../../src/dialogs/index.ts';
import { REF, makePlatform, makeSettings } from './support.ts';

afterEach(cleanup);

test('CreateVaultDialog: «Elegir…» usa pickFolder y «Crear vault» llama a createVault y onOpened', async () => {
  const calls: { parent: string; name: string }[] = [];
  const opened: VaultRef[] = [];
  const platform = makePlatform({
    pickFolder: async () => REF,
    createVault: async (parent, name) => {
      calls.push({ parent, name });
      return REF;
    },
  });
  render(
    <CreateVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref)}
      onClose={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Cuaderno' } });
  await waitFor(() => screen.getByText(/Se creará/));
  fireEvent.click(screen.getByRole('button', { name: 'Crear vault' }));
  await waitFor(() => assert.deepEqual(calls, [{ parent: 'F:/notas/Cuaderno', name: 'Cuaderno' }]));
  assert.deepEqual(opened, [REF]);
});

test('CreateVaultDialog: «Se creará…» usa el nombre sin espacios sobrantes', async () => {
  const platform = makePlatform({ pickFolder: async () => REF });
  render(
    <CreateVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={() => {}}
      onClose={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: '  Cuaderno  ' } });
  await screen.findByText('Se creará F:/notas/Cuaderno\\Cuaderno');
});

test('CreateVaultDialog: un nombre vacío (o solo espacios) avisa y no crea nada', async () => {
  const calls: string[] = [];
  const platform = makePlatform({
    createVault: async (_parent, name) => {
      calls.push(name);
      return REF;
    },
  });
  render(
    <CreateVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={() => {}}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear vault' }));
  await screen.findByText('Escribe un nombre para el vault.');
  assert.deepEqual(calls, []);
});

test('CreateVaultDialog: en la PWA un nombre ya existente se reintenta con el primero libre', async () => {
  const names: string[] = [];
  const opened: VaultRef[] = [];
  const platform = makePlatform({
    kind: 'pwa',
    createVault: async (_parent, name) => {
      names.push(name);
      if (name === 'Cuaderno') throw new ServerError(409, 'vault_exists', 'ya existe');
      return { ...REF, name };
    },
    listRemoteVaults: async () => [
      { id: 'Cuaderno', name: 'Cuaderno', files: 3 },
      { id: 'Cuaderno 2', name: 'Cuaderno 2', files: 1 },
    ],
  });
  render(
    <CreateVaultDialog
      platform={platform}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref)}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Cuaderno' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear vault' }));
  await waitFor(() => assert.equal(opened.length, 1));
  assert.deepEqual(names, ['Cuaderno', 'Cuaderno 3']);
  assert.equal(opened[0]!.name, 'Cuaderno 3');
});

test('CreateVaultDialog: si falla el vínculo tras crear el vault, ofrece abrirlo sin vincular', async () => {
  const opened: VaultRef[] = [];
  const settings = makeSettings({ serverUrl: 'https://codice.tu-tailnet.ts.net' });
  const platform = makePlatform({
    pickFolder: async () => REF,
    createVault: async () => REF,
    createRemoteVault: async () => {
      throw new Error('el servidor no responde');
    },
  });
  let closed = 0;
  render(
    <CreateVaultDialog
      platform={platform}
      settings={settings}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref)}
      onClose={() => {
        closed += 1;
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Elegir…' }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Cuaderno' } });
  await waitFor(() => screen.getByText(/Se creará/));
  fireEvent.click(screen.getByRole('button', { name: 'Crear vault' }));

  await screen.findByText(/El vault local «Cuaderno» ya se ha creado/);
  assert.deepEqual(opened, []);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir sin vincular' }));
  assert.deepEqual(opened, [REF]);
  assert.equal(closed, 1);
});
