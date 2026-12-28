// Pruebas de la pantalla de bloqueo con PIN.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PinOutcome } from '../../src/suite-preload.ts';
import { PinScreen } from '../src/PinScreen.tsx';

afterEach(cleanup);

function deferredOutcome() {
  let resolve!: (outcome: PinOutcome) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<PinOutcome>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('PinScreen: ocupa la ventana, campo password numérico, enlaces, controles y pie', () => {
  const overlays: boolean[] = [];
  const actions: string[] = [];
  const { unmount } = render(
    <PinScreen
      onUnlock={async () => ({ ok: true, retryAt: null })}
      onQuit={() => {}}
      onOverlay={(on) => overlays.push(on)}
      onWindowAction={(action) => actions.push(action)}
    />,
  );
  assert.ok(screen.getByRole('main'));
  assert.ok(screen.getByRole('img', { name: 'Sísifo' }));
  const input = screen.getByLabelText('Escribe tu PIN', { selector: 'input' }) as HTMLInputElement;
  assert.equal(input.type, 'password');
  assert.equal(input.getAttribute('inputmode'), 'numeric');
  assert.ok(screen.getByRole('button', { name: 'Desbloquear' }));
  assert.ok(screen.getByRole('button', { name: 'Salir de Sísifo' }));
  assert.equal(
    screen.getByText('¿Lo has olvidado? Cierra Sísifo y borra la línea "pin" de datos\\Sisifo\\settings.json.').textContent,
    '¿Lo has olvidado? Cierra Sísifo y borra la línea "pin" de datos\\Sisifo\\settings.json.',
  );
  assert.deepEqual(overlays, [true]);
  fireEvent.click(screen.getByRole('button', { name: 'Minimizar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  assert.deepEqual(actions, ['minimize', 'close']);
  unmount();
  assert.deepEqual(overlays, [true, false]);
});

test('PinScreen: manda el PIN y lo borra del estado antes de que conteste', async () => {
  const pending = deferredOutcome();
  const sent: string[] = [];
  render(
    <PinScreen
      onUnlock={(pin) => {
        sent.push(pin);
        return pending.promise;
      }}
      onQuit={() => {}}
      now={() => 0}
    />,
  );
  const input = screen.getByLabelText('Escribe tu PIN', { selector: 'input' }) as HTMLInputElement;
  const button = screen.getByRole('button', { name: 'Desbloquear' }) as HTMLButtonElement;
  assert.equal(button.disabled, true);
  fireEvent.change(input, { target: { value: '1234' } });
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  assert.deepEqual(sent, ['1234']);
  assert.equal(input.value, '');

  pending.resolve({ ok: false, retryAt: null });
  await waitFor(() => screen.getByRole('alert'));
  assert.equal(screen.getByRole('alert').textContent, 'PIN incorrecto');
  assert.equal(input.value, '');
});

test('PinScreen: con retryAt desactiva el campo y hace la cuenta atrás', () => {
  render(
    <PinScreen
      retryAt={100_000}
      onUnlock={async () => ({ ok: false, retryAt: 100_000 })}
      onQuit={() => {}}
      now={() => 40_000}
    />,
  );
  const input = screen.getByLabelText('Escribe tu PIN', { selector: 'input' }) as HTMLInputElement;
  assert.equal(input.disabled, true);
  assert.equal(screen.getByRole('status').textContent, 'Prueba otra vez en 1:00');
});

test('PinScreen: un fallo con retryAt muestra el aviso y la espera', async () => {
  const pending = deferredOutcome();
  render(
    <PinScreen
      onUnlock={() => pending.promise}
      onQuit={() => {}}
      now={() => 10_000}
    />,
  );
  const input = screen.getByLabelText('Escribe tu PIN', { selector: 'input' }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '0000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Desbloquear' }));
  pending.resolve({ ok: false, retryAt: 40_000 });
  await waitFor(() => screen.getByRole('alert'));
  assert.equal(screen.getByRole('alert').textContent, 'PIN incorrecto');
  assert.equal(screen.getByRole('status').textContent, 'Prueba otra vez en 0:30');
  assert.equal(input.disabled, true);
  assert.equal(input.value, '');
});

test('PinScreen: «Salir de Sísifo» avisa', () => {
  let quits = 0;
  render(
    <PinScreen
      onUnlock={async () => ({ ok: true, retryAt: null })}
      onQuit={() => {
        quits += 1;
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Salir de Sísifo' }));
  assert.equal(quits, 1);
});
