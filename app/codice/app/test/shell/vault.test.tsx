import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/App.tsx';
import { createMemoryPlatform, testVaultRef } from '../support/memory-platform.ts';

afterEach(cleanup);

test('si openVault lanza VaultUnavailableError se abre la gestión con el aviso', async () => {
  const ref = testVaultRef('v1', 'Cuaderno', 'F:/notas/Cuaderno');
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    failOpen: ['v1'],
  });
  render(<App platform={platform} />);
  await screen.findByText('No se encuentra el vault «Cuaderno»');
});

test('«Reintentar» con la carpeta aún no disponible avisa y mantiene el aviso', async () => {
  const ref = testVaultRef('v1', 'Cuaderno', 'F:/notas/Cuaderno');
  const platform = createMemoryPlatform({ settings: { recentVaults: [ref] }, failOpen: ['v1'] });
  render(<App platform={platform} />);
  await screen.findByText('No se encuentra el vault «Cuaderno»');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByText(/No existe la carpeta F:\/notas\/Cuaderno/);
  assert.ok(screen.getByText('No se encuentra el vault «Cuaderno»'));
});

test('«Reintentar» con la carpeta ya disponible abre el vault y quita el aviso', async () => {
  const ref = testVaultRef('v1', 'Cuaderno', 'F:/notas/Cuaderno');
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    vaults: [{ ref, files: { 'Nota.md': 'hola' } }],
    failOpen: ['v1'],
  });
  render(<App platform={platform} />);
  await screen.findByText('No se encuentra el vault «Cuaderno»');
  platform.recover('v1');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByRole('tree');
  await userEvent.click(screen.getByRole('button', { name: /Cuaderno/ }));
  await userEvent.click(await screen.findByRole('menuitem', { name: /Gestionar vaults/ }));
  await screen.findByRole('dialog', { name: 'Vaults' });
  assert.equal(screen.queryByText('No se encuentra el vault «Cuaderno»') === null, true, 'el aviso de vault no encontrado sigue visible');
});
