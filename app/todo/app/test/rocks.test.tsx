// Criterios 5 y de interfaz del contrato: piedra en la fila, animación al marcar
// hecha y petición de fechas al cargar, tras guardar y en cambios externos.

import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

function localDate(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function renderRocks(markdown: string, ages: Record<string, string>) {
  const fake = makeApi(state({ markdown }));
  fake.setAges(ages);
  window.todo = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Tareas' });
  await act(async () => {});
  return fake;
}

test('la piedra aparece con nombre accesible y title; sin piedra no ocupa nada; hecha no lleva', async () => {
  await renderRocks('# Tareas\n\n- [ ] Antigua\n- [ ] Reciente\n- [x] Hecha\n', {
    Antigua: localDate(84),
    Reciente: localDate(20),
    Hecha: localDate(84),
  });

  const stone = await screen.findByRole('img', { name: 'Lleva 12 semanas aquí' });
  assert.equal(stone.getAttribute('title'), 'Lleva 12 semanas aquí');
  assert.equal(stone.closest('.todo-row')?.className.includes('has-stone'), true);
  assert.equal(stone.closest('.todo-row')?.getAttribute('aria-description'), 'Lleva 12 semanas aquí');
  const reciente = screen.getByRole('option', { name: 'Reciente' });
  assert.equal(reciente.className.includes('has-stone'), false);
  assert.equal(reciente.querySelector('[role="img"]'), null);
  assert.equal(reciente.hasAttribute('aria-description'), false);
  const hecha = screen.getByRole('option', { name: 'Hecha, hecha' });
  assert.equal(hecha.className.includes('has-stone'), false);
  assert.equal(hecha.querySelector('[role="img"]'), null);
});

test('pide las fechas al cargar, tras guardar y en onFileChanged', async () => {
  const fake = await renderRocks('# Tareas\n\n- [ ] A\n', {});
  await waitFor(() => assert.ok(fake.getAgesCount >= 1));
  const afterLoad = fake.getAgesCount;

  const input = screen.getByLabelText('Añadir tarea a «Tareas»');
  fireEvent.change(input, { target: { value: 'B' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => assert.ok(fake.getAgesCount > afterLoad));
  const afterSave = fake.getAgesCount;

  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] A\n- [ ] C\n'));
  await waitFor(() => assert.ok(fake.getAgesCount > afterSave));
});

test('5. marcar hecha con piedra monta la animación una vez y la retira a los 700 ms', async () => {
  await renderRocks('# Tareas\n\n- [ ] Roca\n', { Roca: localDate(84) });
  const stone = await screen.findByRole('img', { name: 'Lleva 12 semanas aquí' });
  const row = stone.closest('.todo-row') as HTMLElement;
  const check = row.querySelector('.todo-check') as HTMLButtonElement;

  fireEvent.click(check);
  await act(async () => {});
  assert.equal(document.querySelectorAll('.todo-stone-roll').length, 1);
  assert.equal(screen.queryByRole('img', { name: /Lleva/ }), null);

  await new Promise((resolve) => setTimeout(resolve, 760));
  await waitFor(() => assert.equal(document.querySelector('.todo-stone-roll'), null));
});

test('5b. con movimiento reducido no monta la animación', async () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) =>
    ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
  try {
    await renderRocks('# Tareas\n\n- [ ] Roca\n', { Roca: localDate(84) });
    const stone = await screen.findByRole('img', { name: 'Lleva 12 semanas aquí' });
    const row = stone.closest('.todo-row') as HTMLElement;
    const check = row.querySelector('.todo-check') as HTMLButtonElement;
    fireEvent.click(check);
    await act(async () => {});
    assert.equal(document.querySelector('.todo-stone-roll'), null);
    assert.equal(screen.queryByRole('img', { name: /Lleva/ }), null);
  } finally {
    window.matchMedia = original;
  }
});
