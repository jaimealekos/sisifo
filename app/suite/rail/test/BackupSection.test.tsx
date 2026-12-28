// Pruebas de la sección «Copia de seguridad»: progreso persistente y restauración.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { BackupOutcome, BackupProgress, RestoreChoice } from '../../src/suite-preload.ts';
import { BackupSection, type BackupBridge } from '../src/BackupSection.tsx';

afterEach(cleanup);

function makeBackupBridge(over: Partial<BackupBridge> = {}) {
  let progressListener: ((progress: BackupProgress) => void) | null = null;
  const state = {
    includeSecrets: [] as boolean[],
    cancels: 0,
    unsubscribes: 0,
  };
  const bridge: BackupBridge = {
    createBackup: async (includeSecrets) => {
      state.includeSecrets.push(includeSecrets);
      return { status: 'cancelled' };
    },
    cancelBackup: () => {
      state.cancels += 1;
    },
    onBackupProgress: (callback) => {
      progressListener = callback;
      return () => {
        state.unsubscribes += 1;
        if (progressListener === callback) progressListener = null;
      };
    },
    chooseRestore: async () => ({ status: 'cancelled' }),
    restore: async () => '',
    ...over,
  };
  return {
    bridge,
    state,
    emitProgress(progress: BackupProgress) {
      progressListener?.(progress);
    },
  };
}

test('BackupSection: casilla de contraseñas desmarcada con sus dos avisos', async () => {
  const { bridge, state } = makeBackupBridge();
  render(<BackupSection bridge={bridge} />);
  assert.equal(screen.getByRole('heading', { name: 'Copia de seguridad' }).textContent, 'Copia de seguridad');
  const checkbox = screen.getByRole('checkbox', { name: 'Incluir contraseñas' }) as HTMLInputElement;
  assert.equal(checkbox.checked, false);
  assert.ok(screen.getByText('Si no las incluyes, tendrás que volver a escribirlas al restaurar.'));
  fireEvent.click(checkbox);
  assert.ok(screen.getByText('Quien tenga este fichero podrá usarlas.'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar copia…' }));
  await waitFor(() => assert.deepEqual(state.includeSecrets, [true]));
});

test('BackupSection: cerrar Opciones a mitad de copia no la cancela y al volver se ve el progreso', async () => {
  let resolveBackup!: (outcome: BackupOutcome) => void;
  const { bridge, state, emitProgress } = makeBackupBridge({
    createBackup: () =>
      new Promise<BackupOutcome>((resolve) => {
        resolveBackup = resolve;
      }),
  });
  const first = render(<BackupSection bridge={bridge} />);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar copia…' }));
  assert.ok(screen.getByText('Preparando la copia…'));
  assert.ok(screen.getByRole('button', { name: 'Cancelar' }));

  first.unmount();
  assert.equal(state.cancels, 0);
  act(() => emitProgress({ files: 2, totalFiles: 5 }));

  const second = render(<BackupSection bridge={bridge} />);
  assert.equal(screen.getByText('Copiando 2 de 5…').textContent, 'Copiando 2 de 5…');
  act(() => emitProgress({ files: 3, totalFiles: 5 }));
  assert.equal(screen.getByText('Copiando 3 de 5…').textContent, 'Copiando 3 de 5…');
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  assert.equal(state.cancels, 1);

  await act(async () => {
    resolveBackup({ status: 'done', file: 'C:\\copias\\Sisifo.zip', skipped: ['nota-rara.md'] });
    await Promise.resolve();
  });
  assert.equal(screen.getByText('Copia guardada en C:\\copias\\Sisifo.zip').textContent, 'Copia guardada en C:\\copias\\Sisifo.zip');
  assert.ok(screen.getByText('nota-rara.md'));
  assert.equal(state.unsubscribes, 1);
  second.unmount();
});

test('BackupSection: muestra el error de la copia', async () => {
  const { bridge } = makeBackupBridge({
    createBackup: async () => ({ status: 'error', message: 'La carpeta no responde' }),
  });
  render(<BackupSection bridge={bridge} />);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar copia…' }));
  await waitFor(() => screen.getByRole('alert'));
  assert.equal(screen.getByRole('alert').textContent, 'La carpeta no responde');
});

test('BackupSection: restaurar enseña la copia, avisa y confirma con «Restaurar y reiniciar»', async () => {
  const choice: RestoreChoice = {
    status: 'ready',
    preview: {
      file: 'C:\\copias\\Sisifo.zip',
      createdAt: Date.UTC(2026, 11, 28, 10, 30),
      suiteVersion: '1.0.0',
      appNames: ['Memento', 'Codice'],
      folders: ['Z:\\notas'],
      includesSecrets: false,
      previousDataDir: 'C:\\datos\\anterior-2026-12-28',
    },
  };
  const restored: string[] = [];
  const { bridge } = makeBackupBridge({
    chooseRestore: async () => choice,
    restore: async () => {
      restored.push('restore');
      return 'No se pudo cambiar la carpeta';
    },
  });
  render(<BackupSection bridge={bridge} />);
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar…' }));
  await waitFor(() => screen.getByText(/Se sustituirá lo que hay ahora/));
  assert.ok(screen.getByText('Memento, Codice'));
  assert.ok(screen.getByText('Z:\\notas'));
  assert.equal(
    screen.getByText('Se sustituirá lo que hay ahora. Lo actual se guarda en C:\\datos\\anterior-2026-12-28').textContent,
    'Se sustituirá lo que hay ahora. Lo actual se guarda en C:\\datos\\anterior-2026-12-28',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar y reiniciar' }));
  await waitFor(() => screen.getByRole('alert'));
  assert.deepEqual(restored, ['restore']);
  assert.equal(screen.getByRole('alert').textContent, 'No se pudo cambiar la carpeta');
});

test('BackupSection: el error al elegir la copia se avisa', async () => {
  const { bridge } = makeBackupBridge({
    chooseRestore: async () => ({ status: 'error', message: 'El ZIP está dañado' }),
  });
  render(<BackupSection bridge={bridge} />);
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar…' }));
  await waitFor(() => screen.getByRole('alert'));
  assert.equal(screen.getByRole('alert').textContent, 'El ZIP está dañado');
});

test('BackupSection: un fallo del puente se avisa sin texto técnico', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bridge } = makeBackupBridge({
    chooseRestore: () => Promise.reject(new Error("Error invoking remote method 'sisifo:choose-restore'")),
  });
  render(<BackupSection bridge={bridge} />);
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar…' }));
  await waitFor(() => screen.getByRole('alert'));
  assert.equal(screen.getByRole('alert').textContent, 'No se pudo leer la copia.');
});
