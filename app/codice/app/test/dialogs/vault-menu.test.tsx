import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { VaultRef } from '../../src/platform.ts';
import { VaultMenu } from '../../src/dialogs/index.ts';
import { REF, makeSettings } from './support.ts';

afterEach(cleanup);

const REF2: VaultRef = { localId: 'local-2', name: 'Diario', folder: 'F:/notas/Diario', remoteVaultId: null };

test('VaultMenu: elegir otro reciente llama a onSwitch con su referencia', () => {
  const switched: VaultRef[] = [];
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(
    <VaultMenu
      anchor={anchor}
      settings={makeSettings({ recentVaults: [REF, REF2] })}
      current={REF}
      onSwitch={(ref) => switched.push(ref)}
      onManage={() => {}}
      onCloseVault={() => {}}
      onClose={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Diario' }));
  assert.deepEqual(switched, [REF2]);
  anchor.remove();
});

test('VaultMenu: «Gestionar vaults…» llama a onManage', () => {
  let managed = 0;
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(
    <VaultMenu
      anchor={anchor}
      settings={makeSettings({ recentVaults: [REF] })}
      current={REF}
      onSwitch={() => {}}
      onManage={() => (managed += 1)}
      onCloseVault={() => {}}
      onClose={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('menuitem', { name: /Gestionar vaults/ }));
  assert.equal(managed, 1);
  anchor.remove();
});

test('VaultMenu: «Cerrar vault» llama a onCloseVault', () => {
  let closed = 0;
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(
    <VaultMenu
      anchor={anchor}
      settings={makeSettings({ recentVaults: [REF] })}
      current={REF}
      onSwitch={() => {}}
      onManage={() => {}}
      onCloseVault={() => (closed += 1)}
      onClose={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cerrar vault' }));
  assert.equal(closed, 1);
  anchor.remove();
});
