import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DeviceSettings, VaultRef } from '../../src/platform.ts';
import { VaultManager } from '../../src/dialogs/index.ts';
import { REF, makePlatform, makeSettings } from './support.ts';

afterEach(cleanup);

function renderManager(over: { settings?: DeviceSettings; missing?: VaultRef; onOpened?: (ref: VaultRef) => void } = {}) {
  const opened: VaultRef[] = [];
  const changes: DeviceSettings[] = [];
  render(
    <VaultManager
      platform={makePlatform()}
      settings={over.settings ?? makeSettings({ recentVaults: [REF] })}
      onSettingsChange={(s) => changes.push(s)}
      current={null}
      missing={over.missing}
      onOpened={(ref) => {
        opened.push(ref);
        over.onOpened?.(ref);
      }}
      onClose={() => {}}
    />,
  );
  return { opened, changes };
}

test('VaultManager: elegir un vault reciente lo abre', () => {
  const { opened } = renderManager();
  fireEvent.click(screen.getByRole('button', { name: /Cuaderno/ }));
  assert.deepEqual(opened, [REF]);
});

test('VaultManager: con un vault no encontrado muestra el aviso y permite quitarlo', async () => {
  const forgotten: string[] = [];
  const platform = makePlatform({
    forgetVault: async (localId) => {
      forgotten.push(localId);
    },
  });
  const changes: DeviceSettings[] = [];
  render(
    <VaultManager
      platform={platform}
      settings={makeSettings({ recentVaults: [REF] })}
      onSettingsChange={(s) => changes.push(s)}
      current={null}
      missing={REF}
      onOpened={() => {}}
      onClose={() => {}}
    />,
  );

  assert.ok(screen.getByText(/No se encuentra el vault «Cuaderno»/));
  const triggers = screen.getAllByRole('button', { name: 'Quitar de la lista' });
  fireEvent.click(triggers[0]!);
  const buttons = screen.getAllByRole('button', { name: 'Quitar de la lista' });
  fireEvent.click(buttons[buttons.length - 1]!);

  await waitFor(() => assert.deepEqual(forgotten, ['local-1']));
  assert.deepEqual(changes[0]!.recentVaults, []);
});

test('VaultManager: clic derecho en un vault de la lista permite quitarlo tras confirmar', async () => {
  const forgotten: string[] = [];
  const platform = makePlatform({
    forgetVault: async (localId) => {
      forgotten.push(localId);
    },
  });
  const changes: DeviceSettings[] = [];
  render(
    <VaultManager
      platform={platform}
      settings={makeSettings({ recentVaults: [REF] })}
      onSettingsChange={(s) => changes.push(s)}
      current={null}
      onOpened={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.contextMenu(screen.getByRole('button', { name: /Cuaderno/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Quitar de la lista' }));
  assert.deepEqual(forgotten, [], 'no se quita sin confirmar');
  fireEvent.click(screen.getByRole('button', { name: 'Quitar de la lista' }));

  await waitFor(() => assert.deepEqual(forgotten, ['local-1']));
  assert.deepEqual(changes[0]!.recentVaults, []);
});

test('VaultManager: sin forma de cerrarlo, el vault abierto no se puede quitar de la lista', () => {
  render(
    <VaultManager
      platform={makePlatform()}
      settings={makeSettings({ recentVaults: [REF] })}
      onSettingsChange={() => {}}
      current={REF}
      onOpened={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.contextMenu(screen.getByRole('button', { name: /Cuaderno/ }));
  const item = screen.getByRole('menuitem', { name: 'Quitar de la lista' });
  assert.equal((item as HTMLButtonElement).disabled, true);
});

test('VaultManager: quitar el vault abierto lo quita de la lista y luego lo cierra', async () => {
  const steps: string[] = [];
  const platform = makePlatform({
    forgetVault: async (localId) => {
      steps.push(`forget ${localId}`);
    },
  });
  render(
    <VaultManager
      platform={platform}
      settings={makeSettings({ recentVaults: [REF] })}
      onSettingsChange={(s) => steps.push(`settings ${s.recentVaults.length}`)}
      current={REF}
      onOpened={() => {}}
      onCloseCurrent={async () => {
        steps.push('close');
      }}
      onClose={() => {}}
    />,
  );

  fireEvent.contextMenu(screen.getByRole('button', { name: /Cuaderno/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Quitar de la lista' }));
  assert.ok(screen.getByText(/Se cerrará el vault y se quitará «Cuaderno»/));
  fireEvent.click(screen.getByRole('button', { name: 'Quitar de la lista' }));

  await waitFor(() => assert.deepEqual(steps, ['forget local-1', 'settings 0', 'close']));
});

test('VaultManager: con un vault no encontrado, «Reintentar» lo vuelve a abrir', () => {
  const { opened } = renderManager({ missing: REF });
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  assert.deepEqual(opened, [REF]);
});

test('VaultManager: con un vault no encontrado, «Reintentar» es el único botón primario', () => {
  renderManager({ missing: REF });
  const isPrimary = (name: string): boolean => screen.getByRole('button', { name }).className.includes('primary');
  assert.equal(isPrimary('Reintentar'), true);
  assert.equal(isPrimary('Crear'), false);
  assert.equal(isPrimary('Conectar'), false);
  assert.equal(isPrimary('Quitar de la lista'), false);
});

test('VaultManager: sin vault no encontrado no hay «Reintentar» y Crear sigue siendo el primario', () => {
  renderManager();
  assert.equal(screen.queryByRole('button', { name: 'Reintentar' }) === null, true, 'sobra el botón Reintentar');
  assert.equal(screen.getByRole('button', { name: 'Crear' }).className.includes('primary'), true);
});

test('VaultManager (PWA): sin vault no encontrado Conectar es el primario; con él, Reintentar', () => {
  const primary = (name: string): boolean => screen.getByRole('button', { name }).className.includes('primary');
  const pwa = <T extends { missing?: VaultRef }>(extra: T) => (
    <VaultManager
      platform={makePlatform({ kind: 'pwa' })}
      settings={makeSettings({ recentVaults: [REF] })}
      onSettingsChange={() => {}}
      current={null}
      onOpened={() => {}}
      onClose={() => {}}
      {...extra}
    />
  );
  const view = render(pwa({}));
  assert.equal(primary('Conectar'), true);
  assert.equal(primary('Crear'), false);
  view.rerender(pwa({ missing: REF }));
  assert.equal(primary('Reintentar'), true);
  assert.equal(primary('Conectar'), false);
  assert.equal(primary('Crear'), false);
});
