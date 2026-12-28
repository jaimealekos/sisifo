import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { VaultNameConflictDialog } from '../../src/dialogs/index.ts';

afterEach(cleanup);

function renderConflict(over: Partial<Parameters<typeof VaultNameConflictDialog>[0]> = {}) {
  const calls: { merge: number; uploaded: string[]; deleted: number } = {
    merge: 0,
    uploaded: [],
    deleted: 0,
  };
  render(
    <VaultNameConflictDialog
      name="Cuaderno"
      files={5}
      taken={['Cuaderno']}
      onMerge={async () => {
        calls.merge += 1;
      }}
      onUploadAs={async (newName) => {
        calls.uploaded.push(newName);
      }}
      onDeleteAndUpload={async () => {
        calls.deleted += 1;
      }}
      onClose={() => {}}
      {...over}
    />,
  );
  return calls;
}

test('VaultNameConflictDialog: «Unir con el del servidor» llama a onMerge', async () => {
  const calls = renderConflict();
  assert.ok(screen.getByText('Ya existe «Cuaderno» en el servidor'));
  assert.ok(screen.getByText(/5 ficheros/));
  fireEvent.click(screen.getByRole('button', { name: 'Unir con el del servidor' }));
  await waitFor(() => assert.equal(calls.merge, 1));
});

test('VaultNameConflictDialog: propone el primer nombre libre y lo envía', async () => {
  const calls = renderConflict({ taken: ['Cuaderno', 'Cuaderno 2', 'Cuaderno 3'] });
  const field = screen.getByLabelText('Nuevo nombre') as HTMLInputElement;
  assert.equal(field.value, 'Cuaderno 4');
  fireEvent.click(screen.getByRole('button', { name: 'Subir con otro nombre' }));
  await waitFor(() => assert.deepEqual(calls.uploaded, ['Cuaderno 4']));
});

test('VaultNameConflictDialog: borrar exige escribir el nombre exacto', async () => {
  const calls = renderConflict();
  fireEvent.click(screen.getByRole('button', { name: 'Borrar el del servidor y subir este' }));
  await screen.findByText(/Se borrará del servidor «Cuaderno» con sus 5 ficheros y su historial/);

  const confirm = screen.getByRole('button', { name: 'Borrar y subir' }) as HTMLButtonElement;
  assert.equal(confirm.disabled, true);
  fireEvent.change(screen.getByLabelText('Escribe «Cuaderno» para confirmar'), { target: { value: 'Cuaderno 2' } });
  assert.equal(confirm.disabled, true);
  fireEvent.change(screen.getByLabelText('Escribe «Cuaderno» para confirmar'), { target: { value: 'Cuaderno' } });
  await waitFor(() => assert.equal(confirm.disabled, false));
  fireEvent.click(confirm);
  await waitFor(() => assert.equal(calls.deleted, 1));
});

test('VaultNameConflictDialog: un error de la acción se muestra y la ventana sigue abierta', async () => {
  renderConflict({
    onMerge: async () => {
      throw new Error('el servidor no responde');
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Unir con el del servidor' }));
  await screen.findByText('el servidor no responde');
  assert.ok(screen.getByText('Ya existe «Cuaderno» en el servidor'));
});

test('VaultNameConflictDialog: cancelar la confirmación vacía el nombre escrito', async () => {
  renderConflict();
  const open = (): void => {
    fireEvent.click(screen.getByRole('button', { name: 'Borrar el del servidor y subir este' }));
  };
  const confirm = (): HTMLButtonElement => screen.getByRole('button', { name: 'Borrar y subir' }) as HTMLButtonElement;

  open();
  fireEvent.change(screen.getByLabelText('Escribe «Cuaderno» para confirmar'), { target: { value: 'Cuaderno' } });
  await waitFor(() => assert.equal(confirm().disabled, false));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  open();
  assert.equal((screen.getByLabelText('Escribe «Cuaderno» para confirmar') as HTMLInputElement).value, '');
  assert.equal(confirm().disabled, true);
});

test('VaultNameConflictDialog: mientras hay una operación no se cierra ni se elige otra salida', async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let closed = 0;
  renderConflict({
    onMerge: () => pending,
    onClose: () => {
      closed += 1;
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Unir con el del servidor' }));
  await waitFor(() =>
    assert.equal((screen.getByRole('button', { name: 'Borrar el del servidor y subir este' }) as HTMLButtonElement).disabled, true),
  );
  assert.equal((screen.getByRole('button', { name: 'Unir con el del servidor' }) as HTMLButtonElement).disabled, true);
  fireEvent.click(screen.getByRole('button', { name: /Cerrar/ }));
  assert.equal(closed, 0);
  release();
  await waitFor(() => assert.equal(closed, 0));
});
