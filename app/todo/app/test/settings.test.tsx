// Criterio 12: el modo lo fija Sísifo en <html> y «Arrancar con Windows» solo fuera de Sísifo
//.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state } from './support.ts';
import type { TodoState } from '../src/platform.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
  document.documentElement.className = '';
});

async function openSettings(partial: Partial<TodoState> = {}) {
  const fake = makeApi(state({ markdown: '# Tareas\n\n- [ ] A\n', ...partial }));
  window.todo = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Tareas' });
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Ajustes/ }));
  await screen.findByRole('dialog', { name: 'Ajustes' });
  return fake;
}

test('el modo sigue prefers-color-scheme y Ajustes no ofrece selector', async () => {
  const original = window.matchMedia;
  let dark = true;
  let onChange: (() => void) | null = null;
  const media = {
    get matches() {
      return dark;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: (_type: string, callback: (event: MediaQueryListEvent) => void) => {
      onChange = callback as () => void;
    },
    removeEventListener: () => {
      onChange = null;
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  };
  window.matchMedia = (() => media) as unknown as typeof window.matchMedia;
  try {
    const fake = await openSettings();
    assert.equal(screen.queryByLabelText('Tema'), null);
    await waitFor(() => assert.ok(document.documentElement.classList.contains('theme-dark')));
    assert.equal(document.documentElement.classList.contains('theme-light'), false);

    dark = false;
    (onChange as (() => void) | null)?.();
    await waitFor(() => assert.ok(document.documentElement.classList.contains('theme-light')));
    assert.deepEqual(fake.settingsCalls, []);
  } finally {
    window.matchMedia = original;
  }
});

test('con embedded no se pinta «Arrancar con Windows»', async () => {
  await openSettings({ embedded: true });
  assert.equal(screen.queryByText('Arrancar con Windows'), null);
});

test('la carpeta se muestra en 13px', async () => {
  await openSettings();
  assert.ok(screen.getByText('D:\\Tareas'));
});
