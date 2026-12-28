import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ConflictCopy } from '../../src/documents/index.ts';
import { ConflictResolver } from '../../src/dialogs/index.ts';
import { makeHost } from './support.ts';

afterEach(cleanup);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const COPY: ConflictCopy = {
  path: 'nota (conflicto EQUIPO 2026-10-06 2241).md',
  originalPath: 'nota.md',
  device: 'EQUIPO',
  stamp: '2026-10-06 2241',
};

test('ConflictResolver: guardar combinación escribe el original y manda la copia a .trash', async () => {
  const order: string[] = [];
  let resolved = 0;
  const host = makeHost({
    read: async (path) => encoder.encode(path === COPY.path ? 'mía\nlinea-comun' : 'suya\nlinea-comun'),
    write: async (path, data) => {
      order.push('write');
      assert.equal(decoder.decode(data).includes('mía'), true);
      return { size: data.length, mtime: 0 };
    },
    trash: async (path) => {
      order.push('trash');
      assert.equal(path, COPY.path);
    },
    notifyLocalChange: (path) => {
      order.push(`notify:${path ?? ''}`);
    },
  });
  render(
    <ConflictResolver host={host} copy={COPY} onResolved={() => (resolved += 1)} onClose={() => {}} />,
  );

  const save = screen.getByRole('button', { name: /Guardar combinación/ });
  assert.equal(save.hasAttribute('disabled'), true);

  const useButtons = await screen.findAllByRole('button', { name: 'Usar este bloque' });
  fireEvent.click(useButtons[0]!);
  await waitFor(() =>
    assert.equal(screen.getByRole('button', { name: /Guardar combinación/ }).hasAttribute('disabled'), false),
  );
  fireEvent.click(screen.getByRole('button', { name: /Guardar combinación/ }));

  await waitFor(() => assert.equal(resolved, 1));
  assert.deepEqual(order, ['write', `notify:${COPY.originalPath}`, 'trash', `notify:${COPY.path}`]);
});

test('ConflictResolver: si falla la escritura no toca la copia, muestra el error y no resuelve', async () => {
  let trashed = 0;
  let resolved = 0;
  const host = makeHost({
    read: async (path) => encoder.encode(path === COPY.path ? 'mía\ncomún' : 'suya\ncomún'),
    write: async () => {
      throw new Error('el disco está lleno');
    },
    trash: async () => {
      trashed += 1;
    },
  });
  render(
    <ConflictResolver host={host} copy={COPY} onResolved={() => (resolved += 1)} onClose={() => {}} />,
  );

  const useButtons = await screen.findAllByRole('button', { name: 'Usar este bloque' });
  fireEvent.click(useButtons[0]!);
  await waitFor(() =>
    assert.equal(screen.getByRole('button', { name: /Guardar combinación/ }).hasAttribute('disabled'), false),
  );
  fireEvent.click(screen.getByRole('button', { name: /Guardar combinación/ }));

  await screen.findByText('el disco está lleno');
  assert.equal(trashed, 0);
  assert.equal(resolved, 0);
});

test('ConflictResolver: sin bloques distintos ofrece descartar la copia', async () => {
  const trashed: string[] = [];
  let resolved = 0;
  const host = makeHost({
    read: async () => encoder.encode('igual\nlinea'),
    trash: async (path) => {
      trashed.push(path);
    },
  });
  render(
    <ConflictResolver host={host} copy={COPY} onResolved={() => (resolved += 1)} onClose={() => {}} />,
  );

  const discard = await screen.findByRole('button', { name: 'Descartar la copia' });
  assert.equal(
    screen.queryByRole('button', { name: /Guardar combinación/ }) === null,
    true,
    'no debería ofrecerse «Guardar combinación» sin bloques distintos',
  );
  fireEvent.click(discard);

  await waitFor(() => assert.equal(resolved, 1));
  assert.deepEqual(trashed, [COPY.path]);
});
