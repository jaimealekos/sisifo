// Pruebas de la sección «Bloqueo» de Opciones.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PinOutcome, SuiteOptions } from '../../src/suite-preload.ts';
import { PinSection } from '../src/PinSection.tsx';

afterEach(cleanup);

function deferredOutcome() {
  let resolve!: (outcome: PinOutcome) => void;
  const promise = new Promise<PinOutcome>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test('PinSection: sin PIN ofrece «Poner PIN…», texto fijo y formulario sin actual', () => {
  render(
    <PinSection
      pin={{ enabled: false, idleMinutes: 5 }}
      onChange={() => {}}
      setPin={async () => ({ ok: true, retryAt: null })}
    />,
  );
  assert.equal(screen.getByRole('heading', { name: 'Bloqueo' }).textContent, 'Bloqueo');
  assert.equal(
    screen.getByText('Evita que alguien curiosee. No cifra tus datos.').textContent,
    'Evita que alguien curiosee. No cifra tus datos.',
  );
  assert.ok(screen.getByRole('button', { name: 'Poner PIN…' }));
  assert.equal(screen.queryByRole('button', { name: 'Cambiar…' }), null);
  assert.equal(screen.queryByLabelText('Pedirlo tras'), null);

  fireEvent.click(screen.getByRole('button', { name: 'Poner PIN…' }));
  assert.ok(screen.getByLabelText('PIN nuevo'));
  assert.ok(screen.getByLabelText('Repite el PIN'));
  assert.equal(screen.queryByLabelText('PIN actual'), null);
});

test('PinSection: valida entre 4 y 12 cifras y que los PIN coincidan antes de enviar', async () => {
  const calls: Array<[string | null, string | null]> = [];
  render(
    <PinSection
      pin={{ enabled: false, idleMinutes: 5 }}
      onChange={() => {}}
      setPin={async (current, next) => {
        calls.push([current, next]);
        return { ok: true, retryAt: null };
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Poner PIN…' }));
  fireEvent.change(screen.getByLabelText('PIN nuevo'), { target: { value: '12' } });
  fireEvent.change(screen.getByLabelText('Repite el PIN'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(screen.getByRole('alert').textContent, 'El PIN debe tener entre 4 y 12 cifras.');
  assert.equal(calls.length, 0);

  fireEvent.change(screen.getByLabelText('PIN nuevo'), { target: { value: '1234' } });
  fireEvent.change(screen.getByLabelText('Repite el PIN'), { target: { value: '1235' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(screen.getByRole('alert').textContent, 'Los PIN no coinciden.');
  assert.equal(calls.length, 0);

  fireEvent.change(screen.getByLabelText('Repite el PIN'), { target: { value: '1234' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.deepEqual(calls, [[null, '1234']]);
  assert.equal((screen.getByLabelText('PIN nuevo') as HTMLInputElement).value, '');
  assert.equal((screen.getByLabelText('Repite el PIN') as HTMLInputElement).value, '');
  await waitFor(() => assert.ok(screen.queryByLabelText('PIN nuevo') === null));
});

test('PinSection: con PIN cambia el desplegable, cambia y quita', async () => {
  const patches: Partial<SuiteOptions>[] = [];
  const calls: Array<[string | null, string | null]> = [];
  render(
    <PinSection
      pin={{ enabled: true, idleMinutes: 5 }}
      onChange={(patch) => patches.push(patch)}
      setPin={async (current, next) => {
        calls.push([current, next]);
        return { ok: true, retryAt: null };
      }}
    />,
  );
  assert.ok(screen.getByRole('button', { name: 'Cambiar…' }));
  assert.ok(screen.getByRole('button', { name: 'Quitar…' }));
  const select = screen.getByLabelText('Pedirlo tras') as HTMLSelectElement;
  assert.equal(select.value, '5');
  assert.deepEqual([...select.options].map((option) => option.value), ['1', '5', '15', '60']);
  fireEvent.change(select, { target: { value: '15' } });
  assert.deepEqual(patches, [{ pin: { enabled: true, idleMinutes: 15 } }]);

  fireEvent.click(screen.getByRole('button', { name: 'Cambiar…' }));
  assert.ok(screen.getByLabelText('PIN actual'));
  assert.ok(screen.getByLabelText('PIN nuevo'));
  assert.ok(screen.getByLabelText('Repite el PIN'));
  fireEvent.change(screen.getByLabelText('PIN actual'), { target: { value: '1111' } });
  fireEvent.change(screen.getByLabelText('PIN nuevo'), { target: { value: '2222' } });
  fireEvent.change(screen.getByLabelText('Repite el PIN'), { target: { value: '2222' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => assert.deepEqual(calls, [['1111', '2222']]));
  await waitFor(() => assert.ok(screen.queryByLabelText('PIN actual') === null));

  fireEvent.click(screen.getByRole('button', { name: 'Quitar…' }));
  assert.ok(screen.getByLabelText('PIN actual'));
  assert.equal(screen.queryByLabelText('PIN nuevo'), null);
  fireEvent.change(screen.getByLabelText('PIN actual'), { target: { value: '2222' } });
  fireEvent.click(screen.getByRole('button', { name: 'Quitar PIN' }));
  await waitFor(() => assert.deepEqual(calls, [['1111', '2222'], ['2222', null]]));
});

test('PinSection: un PIN incorrecto se avisa y vacía los campos', async () => {
  const pending = deferredOutcome();
  render(
    <PinSection
      pin={{ enabled: true, idleMinutes: 5 }}
      onChange={() => {}}
      setPin={() => pending.promise}
      now={() => 0}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Quitar…' }));
  fireEvent.change(screen.getByLabelText('PIN actual'), { target: { value: '9999' } });
  fireEvent.click(screen.getByRole('button', { name: 'Quitar PIN' }));
  assert.equal((screen.getByLabelText('PIN actual') as HTMLInputElement).value, '');
  pending.resolve({ ok: false, retryAt: 30_000 });
  await waitFor(() => screen.getByRole('alert'));
  assert.equal(screen.getByRole('alert').textContent, 'PIN incorrecto');
  assert.equal(screen.getByRole('status').textContent, 'Prueba otra vez en 0:30');
  assert.equal((screen.getByLabelText('PIN actual') as HTMLInputElement).value, '');
});

test('PinSection: al cancelar, el foco sigue en la sección', () => {
  render(<PinSection pin={{ enabled: false, idleMinutes: 5 }} onChange={() => {}} setPin={async () => ({ ok: true, retryAt: null })} />);
  fireEvent.click(screen.getByRole('button', { name: 'Poner PIN…' }));
  const cancel = screen.getByRole('button', { name: 'Cancelar' });
  cancel.focus();
  fireEvent.click(cancel);
  assert.equal(document.activeElement, screen.getByRole('button', { name: 'Poner PIN…' }));
});

test('PinSection: con un envío en curso no se puede cambiar de formulario', async () => {
  const pending = deferredOutcome();
  render(<PinSection pin={{ enabled: true, idleMinutes: 5 }} onChange={() => {}} setPin={() => pending.promise} />);
  fireEvent.click(screen.getByRole('button', { name: 'Quitar…' }));
  fireEvent.change(screen.getByLabelText('PIN actual'), { target: { value: '9999' } });
  fireEvent.click(screen.getByRole('button', { name: 'Quitar PIN' }));
  const change = screen.getByRole('button', { name: 'Cambiar…' }) as HTMLButtonElement;
  assert.equal(change.disabled, true);
  pending.resolve({ ok: false, retryAt: null });
  await waitFor(() => assert.equal(change.disabled, false));
});
