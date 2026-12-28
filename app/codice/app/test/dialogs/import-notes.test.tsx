import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { NotionImportSummary, Platform, VaultRef } from '../../src/platform.ts';
import { ImportNotesDialog } from '../../src/dialogs/index.ts';
import { REF, makeHost, makePlatform, makeSettings } from './support.ts';

afterEach(cleanup);

function show(over: Partial<Platform>): { closed: () => number; opened: VaultRef[] } {
  let closed = 0;
  const opened: VaultRef[] = [];
  render(
    <ImportNotesDialog
      platform={makePlatform(over)}
      host={makeHost()}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={(ref) => opened.push(ref)}
      onClose={() => (closed += 1)}
    />,
  );
  return { closed: () => closed, opened };
}

const click = (name: string): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name })));

test('Notion: progreso, y al acabar el informe con lo que no se pudo leer', async () => {
  let finish: (summary: NotionImportSummary | null) => void = () => {};
  let report: (done: number, total: number) => void = () => {};
  show({
    importNotion: (_host, onProgress) => {
      report = onProgress;
      return new Promise((resolve) => (finish = resolve));
    },
  });
  await click('Elegir ZIP…');
  assert.ok(screen.getByText('Leyendo el ZIP…'));
  act(() => report(3, 9));
  assert.ok(screen.getByText('Importando 3 de 9 ficheros'));
  await act(async () => finish({ name: 'Notion 2026-12-28', notes: 7, files: 2, unreadable: ['rota.md'] }));
  assert.ok(screen.getByText('Importado en la carpeta «Notion 2026-12-28».'));
  assert.ok(screen.getByText('Notas: 7. Otros ficheros: 2.'));
  assert.ok(screen.getByText('rota.md'));
});

test('Notion: cancelar avisa a la plataforma y vuelve al principio', async () => {
  let finish: (summary: null) => void = () => {};
  const s = show({
    importNotion: () => new Promise((resolve) => (finish = resolve)),
    cancelNotionImport: async () => finish(null),
  });
  await click('Elegir ZIP…');
  await click('Cancelar');
  assert.ok(screen.getByRole('button', { name: 'Elegir ZIP…' }));
  assert.equal(s.closed(), 0);
});

test('Notion: un fallo se enseña y deja volver a intentarlo', async () => {
  show({ importNotion: async () => Promise.reject(new Error('No es un ZIP.')) });
  await click('Elegir ZIP…');
  assert.ok(screen.getByText('No es un ZIP.'));
  assert.ok(screen.getByRole('button', { name: 'Elegir ZIP…' }));
});

test('Obsidian: abre la carpeta elegida como vault', async () => {
  const s = show({});
  await click('Abrir carpeta…');
  assert.deepEqual(s.opened, [REF]);
  assert.equal(s.closed(), 1);
});
