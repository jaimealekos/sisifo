import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NetworkError } from '@codice/core';
import { VersionHistory } from '../../src/dialogs/index.ts';
import { makeHost, makeVersion } from './support.ts';

afterEach(cleanup);

const encoder = new TextEncoder();

test('VersionHistory: «Restaurar esta versión» devuelve el texto de la versión elegida', async () => {
  const versions = [makeVersion({ hash: 'h1', createdAt: 1_000 }), makeVersion({ hash: 'h2', createdAt: 2_000 })];
  const host = makeHost({
    listVersions: async () => versions,
    readVersion: async (hash) => encoder.encode(`texto-${hash}`),
  });
  let restored = '';
  render(
    <VersionHistory
      host={host}
      path="nota.md"
      currentText="actual"
      onRestore={async (text) => {
        restored = text;
      }}
      onClose={() => {}}
    />,
  );
  const button = screen.getByRole('button', { name: 'Restaurar esta versión' });
  await waitFor(() => assert.equal(button.hasAttribute('disabled'), false));
  fireEvent.click(button);
  await waitFor(() => assert.equal(restored, 'texto-h1'));
});

test('VersionHistory: elegir la SEGUNDA versión restaura su texto, no el de la primera', async () => {
  const versions = [makeVersion({ hash: 'h1', createdAt: 1_000 }), makeVersion({ hash: 'h2', createdAt: 2_000 })];
  const host = makeHost({
    listVersions: async () => versions,
    readVersion: async (hash) => encoder.encode(`texto-${hash}`),
  });
  let restored = '';
  render(
    <VersionHistory
      host={host}
      path="nota.md"
      currentText="actual"
      onRestore={async (text) => {
        restored = text;
      }}
      onClose={() => {}}
    />,
  );
  await waitFor(() => assert.equal(document.querySelectorAll('.history-row').length, 2));
  fireEvent.click(document.querySelectorAll('.history-row')[1]!);
  await screen.findByText('texto-h2');
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar esta versión' }));
  await waitFor(() => assert.equal(restored, 'texto-h2'));
});

test('VersionHistory: si se elige B mientras A sigue lento, se restaura B', async () => {
  const versions = [makeVersion({ hash: 'hA', createdAt: 1_000 }), makeVersion({ hash: 'hB', createdAt: 2_000 })];
  const pending = new Map<string, (bytes: Uint8Array) => void>();
  const host = makeHost({
    listVersions: async () => versions,
    readVersion: (hash) =>
      new Promise<Uint8Array>((resolve) => {
        pending.set(hash, resolve);
      }),
  });
  let restored = '';
  render(
    <VersionHistory
      host={host}
      path="nota.md"
      currentText="actual"
      onRestore={async (text) => {
        restored = text;
      }}
      onClose={() => {}}
    />,
  );
  await waitFor(() => assert.equal(document.querySelectorAll('.history-row').length, 2));
  await waitFor(() => assert.equal(pending.has('hA'), true));

  fireEvent.click(document.querySelectorAll('.history-row')[1]!);
  await waitFor(() => assert.equal(pending.has('hB'), true));

  await act(async () => {
    pending.get('hB')!(encoder.encode('texto-hB'));
  });
  await screen.findByText('texto-hB');

  await act(async () => {
    pending.get('hA')!(encoder.encode('texto-hA'));
  });
  // La respuesta lenta de A no debe pisar el texto de B.
  assert.equal(screen.queryByText('texto-hA') === null, true, 'no debería pisarse el texto de la versión actual');
  assert.ok(screen.getByText('texto-hB'));

  fireEvent.click(screen.getByRole('button', { name: 'Restaurar esta versión' }));
  await waitFor(() => assert.equal(restored, 'texto-hB'));
});

test('VersionHistory: sin conexión muestra el mensaje y deja el botón desactivado', async () => {
  const host = makeHost({
    listVersions: async () => [makeVersion({ hash: 'h1' })],
    readVersion: async () => {
      throw new NetworkError('sin red');
    },
  });
  render(
    <VersionHistory host={host} path="nota.md" currentText="actual" onRestore={async () => {}} onClose={() => {}} />,
  );
  await screen.findByText(/No se ha podido restaurar/);
  assert.equal(screen.getByRole('button', { name: 'Restaurar esta versión' }).hasAttribute('disabled'), true);
});

test('VersionHistory: un error que no es de red muestra su propio mensaje', async () => {
  const host = makeHost({
    listVersions: async () => [makeVersion({ hash: 'h1' })],
    readVersion: async () => {
      throw new Error('la versión ya no está en el servidor');
    },
  });
  render(
    <VersionHistory host={host} path="nota.md" currentText="actual" onRestore={async () => {}} onClose={() => {}} />,
  );
  await screen.findByText('la versión ya no está en el servidor');
});

test('VersionHistory: si falla la restauración muestra el error y no cierra', async () => {
  const host = makeHost({
    listVersions: async () => [makeVersion({ hash: 'h1' })],
    readVersion: async () => encoder.encode('texto'),
  });
  let closed = 0;
  render(
    <VersionHistory
      host={host}
      path="nota.md"
      currentText="actual"
      onRestore={async () => {
        throw new Error('no se ha podido guardar');
      }}
      onClose={() => {
        closed += 1;
      }}
    />,
  );
  const button = screen.getByRole('button', { name: 'Restaurar esta versión' });
  await waitFor(() => assert.equal(button.hasAttribute('disabled'), false));
  fireEvent.click(button);
  await screen.findByText('no se ha podido guardar');
  assert.equal(closed, 0);
  assert.equal(screen.getByRole('button', { name: 'Restaurar esta versión' }).getAttribute('aria-busy'), null);
});

test('VersionHistory: «Copiar» captura el fallo del portapapeles', async () => {
  const host = makeHost({
    listVersions: async () => [makeVersion({ hash: 'h1' })],
    readVersion: async () => encoder.encode('texto'),
  });
  const previous = navigator.clipboard;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async () => {
        throw new Error('el portapapeles está bloqueado');
      },
    },
  });
  try {
    render(
      <VersionHistory host={host} path="nota.md" currentText="actual" onRestore={async () => {}} onClose={() => {}} />,
    );
    const button = screen.getByRole('button', { name: 'Copiar' });
    await waitFor(() => assert.equal(button.hasAttribute('disabled'), false));
    fireEvent.click(button);
    await screen.findByText('el portapapeles está bloqueado');
  } finally {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: previous });
  }
});

test('VersionHistory: la vista «Cambios» pinta líneas añadidas y quitadas', async () => {
  const host = makeHost({
    listVersions: async () => [makeVersion({ hash: 'h1' })],
    readVersion: async () => encoder.encode('uno\ndos\ntres'),
  });
  render(
    <VersionHistory
      host={host}
      path="nota.md"
      currentText={'uno\ndos-cambiado\ntres\ncuatro'}
      onRestore={async () => {}}
      onClose={() => {}}
    />,
  );
  await screen.findByText(/uno/);
  fireEvent.click(screen.getByRole('radio', { name: 'Cambios' }));
  await waitFor(() => assert.equal(document.querySelectorAll('.diff-del').length, 1));
  assert.equal(document.querySelectorAll('.diff-add').length, 2);
});
