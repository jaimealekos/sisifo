// Pruebas de la sección y la franja de los datos de ejemplo.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DemoBanner } from '../src/DemoBanner.tsx';
import { DemoSection } from '../src/DemoSection.tsx';
import { Rail } from '../src/Rail.tsx';

afterEach(cleanup);

test('DemoSection: su botón pide entrar en los datos de ejemplo', () => {
  let demos = 0;
  render(<DemoSection onDemo={() => (demos += 1)} />);
  assert.equal(screen.getByRole('heading', { name: 'Probar con datos de ejemplo' }).textContent, 'Probar con datos de ejemplo');
  fireEvent.click(screen.getByRole('button', { name: 'Probar con datos de ejemplo' }));
  assert.equal(demos, 1);
});

test('DemoBanner: botón con icono, menú para salir y superpuesto', () => {
  const overlays: boolean[] = [];
  let exits = 0;
  render(
    <DemoBanner
      onExit={() => (exits += 1)}
      onOverlay={(on) => overlays.push(on)}
    />,
  );
  const button = screen.getByRole('button', { name: 'Datos de ejemplo. Salir' });
  assert.equal(button.getAttribute('aria-haspopup'), 'menu');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.ok(button.querySelector('svg'));
  assert.deepEqual(overlays, []);

  fireEvent.click(button);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(overlays, [true]);
  const item = screen.getByRole('menuitem', { name: 'Salir de los datos de ejemplo' });
  fireEvent.click(item);
  assert.equal(exits, 1);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(overlays, [true, false]);
});

test('DemoBanner: Esc cierra el menú y devuelve el foco', () => {
  render(<DemoBanner onExit={() => {}} />);
  const button = screen.getByRole('button', { name: 'Datos de ejemplo. Salir' });
  fireEvent.click(button);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  assert.equal(screen.queryByRole('menu'), null);
  assert.equal(document.activeElement, button);
});

test('Rail: en demostración pinta la franja encima del botón de menú', () => {
  render(
    <Rail
      apps={[]}
      active={null}
      onActivate={() => {}}
      onReorder={() => {}}
      onOptions={() => {}}
      onAbout={() => {}}
      onQuit={() => {}}
      onOverlay={() => {}}
      demo
      onExitDemo={() => {}}
    />,
  );
  const demoButton = screen.getByRole('button', { name: 'Datos de ejemplo. Salir' });
  const menuButton = screen.getByRole('button', { name: 'Menú de Sísifo' });
  assert.ok(demoButton.compareDocumentPosition(menuButton) & Node.DOCUMENT_POSITION_FOLLOWING);
});
