import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Settings } from '../../src/dialogs/index.ts';
import { makeHost, makePlatform, makeSettings, REF } from './support.ts';
import type { Platform, VaultHost } from '../../src/platform.ts';
import type { ContrastIssue } from '../../src/theme/index.ts';

afterEach(cleanup);

const encoder = new TextEncoder();

interface Options {
  contrast?: ContrastIssue[];
  list?: string[];
  host?: VaultHost;
  platform?: Platform;
  onCreateTheme?: (name: string) => Promise<void>;
  onImportTheme?: () => Promise<void>;
  onReloadThemes?: () => Promise<void>;
}

function renderSettings(over: Options = {}) {
  const changes: string[] = [];
  const created: string[] = [];
  render(
    <Settings
      platform={over.platform ?? makePlatform()}
      host={over.host ?? makeHost()}
      settings={makeSettings()}
      onSettingsChange={(s) => changes.push(s.colorMode)}
      vault={REF}
      onVaultLinked={async () => {}}
      theme={{ active: null, list: over.list ?? [], issues: [], contrast: over.contrast ?? [] }}
      sync={{ lastCycleAt: null, blockedDeletes: [] }}
      onSelectTheme={() => {}}
      onCreateTheme={async (name) => {
        created.push(name);
        await over.onCreateTheme?.(name);
      }}
      onImportTheme={over.onImportTheme ?? (async () => {})}
      onReloadThemes={over.onReloadThemes ?? (async () => {})}
      initialSection="appearance"
      onClose={() => {}}
    />,
  );
  return { changes, created };
}

test('Apariencia: en la PWA «Claro» llama a onSettingsChange con colorMode light', () => {
  const { changes } = renderSettings({ platform: makePlatform({ kind: 'pwa' }) });
  fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
  assert.deepEqual(changes, ['light']);
});

test('Apariencia: en escritorio no se muestra el selector de modo; en la PWA sí', () => {
  renderSettings();
  assert.equal(screen.queryByRole('radiogroup', { name: 'Modo' }), null);

  cleanup();
  renderSettings({ platform: makePlatform({ kind: 'pwa' }) });
  assert.ok(screen.getByRole('radiogroup', { name: 'Modo' }));
});

test('Apariencia: «Crear tema» con a:b muestra el error y no llama a onCreateTheme', () => {
  const { created } = renderSettings();
  fireEvent.click(screen.getByRole('button', { name: 'Crear tema' }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'a:b' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
  assert.match(screen.getByText(/no puede contener/).textContent ?? '', /no puede contener/);
  assert.deepEqual(created, []);
});

test('Apariencia: un nombre que ya es un tema no llama a onCreateTheme', () => {
  const { created } = renderSettings({ list: ['Sepia'] });
  fireEvent.click(screen.getByRole('button', { name: 'Crear tema' }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Sepia' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
  assert.match(screen.getByText(/Ya existe/).textContent ?? '', /Ya existe/);
  assert.deepEqual(created, []);
});

test('Apariencia: si falla «Crear tema» muestra el error y no cierra el modal', async () => {
  renderSettings({
    onCreateTheme: async () => {
      throw new Error('no se ha podido escribir el tema');
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Crear tema' }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Sepia' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
  await screen.findByText('no se ha podido escribir el tema');
  assert.ok(screen.getByRole('button', { name: 'Crear' }));
});

test('Apariencia: si falla «Recargar» muestra el error y no se queda cargando', async () => {
  renderSettings({
    onReloadThemes: async () => {
      throw new Error('no se pudo leer la carpeta de temas');
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Recargar' }));
  await screen.findByText('no se pudo leer la carpeta de temas');
  await waitFor(() =>
    assert.equal(screen.queryByText('Recargando…') === null, true, 'no debería quedar «Recargando…» tras el error'),
  );
  assert.ok(screen.getByRole('button', { name: 'Recargar' }));
});

test('Apariencia: si falla «Cargar tema…» muestra el error', async () => {
  renderSettings({
    onImportTheme: async () => {
      throw new Error('el fichero no es un tema válido');
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Cargar tema…' }));
  await screen.findByText('el fichero no es un tema válido');
});

test('Apariencia: si falla «Abrir carpeta de temas» muestra el error', async () => {
  renderSettings({
    platform: makePlatform({
      revealInSystem: async () => {
        throw new Error('no se ha podido abrir el explorador');
      },
    }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Abrir carpeta de temas' }));
  await screen.findByText('no se ha podido abrir el explorador');
});

test('Apariencia: el contraste insuficiente se muestra con dos decimales y coma', () => {
  renderSettings({
    contrast: [{ foreground: '--error', background: '--bg-primary', ratio: 3.92, minimum: 4.5 }],
  });
  assert.match(screen.getByText(/Contraste insuficiente/).textContent ?? '', /1 parejas/);
  assert.ok(screen.getByText('3,92:1'));
  // El par foreground/background ocupa una sola columna, sin duplicarse.
  assert.ok(screen.getByText('--error / --bg-primary'));
  assert.equal(
    screen.queryByText('--error --bg-primary') === null,
    true,
    'no debería duplicarse el par de contraste',
  );
});

test('Apariencia: la miniatura lleva la clase del modo actual y las declaraciones del tema', async () => {
  const css = '.theme-dark { --bg-primary: #101010; --accent: #2255aa; }';
  renderSettings({
    list: ['Sepia'],
    host: makeHost({ read: async (path) => encoder.encode(path === '.codice/themes/Sepia.css' ? css : '') }),
  });
  await waitFor(() => {
    const thumb = screen.getByRole('radio', { name: 'Sepia' }).querySelector<HTMLElement>('.theme-thumb');
    assert.ok(thumb?.classList.contains('theme-dark'));
    assert.equal(thumb?.style.getPropertyValue('--bg-primary'), '#101010');
    assert.equal(thumb?.style.getPropertyValue('--accent'), '#2255aa');
  });
});

test('Apariencia: la tarjeta muestra los iconos de los modos que define el tema', async () => {
  const css = '.theme-light { --bg-primary: #ffffff; }';
  renderSettings({
    list: ['Sepia'],
    host: makeHost({ read: async () => encoder.encode(css) }),
  });
  await waitFor(() => {
    const card = screen.getByRole('radio', { name: 'Sepia' });
    assert.ok(card.querySelector('[title="Define modo claro"]'));
    assert.equal(
      card.querySelector('[title="Define modo oscuro"]') === null,
      true,
      'no debería aparecer el icono de modo oscuro',
    );
  });
  const fallback = screen.getByRole('radio', { name: 'Codice (por defecto)' });
  assert.ok(fallback.querySelector('[title="Define modo oscuro"]'));
  assert.ok(fallback.querySelector('[title="Define modo claro"]'));
});

test('Apariencia: un tema ilegible se marca como no usable', async () => {
  const css = '.theme-dark { --bg-primary: #101010;';
  renderSettings({
    list: ['Roto'],
    host: makeHost({ read: async () => encoder.encode(css) }),
  });
  await waitFor(() => {
    const thumb = screen.getByRole('radio', { name: /Roto/ }).querySelector('.theme-thumb');
    assert.ok(thumb?.classList.contains('is-unreadable'));
  });
  const card = screen.getByRole('radio', { name: /Roto/ });
  assert.ok(card.querySelector('[title="No se puede usar este tema"]'));
  assert.ok(screen.getByText('No se puede usar'));
  assert.equal(card.querySelector<HTMLElement>('.theme-thumb')?.style.getPropertyValue('--bg-primary'), '');
});
