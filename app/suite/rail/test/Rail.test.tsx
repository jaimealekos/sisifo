// Pruebas del criterio de aceptación del Rail.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Rail } from '../src/Rail.tsx';
import type { RailAppState } from '../../src/suite-preload.ts';

afterEach(cleanup);

function app(id: string, name: string, over: Partial<RailAppState> = {}): RailAppState {
  return {
    id,
    name,
    icon: id === 'memento' ? 'calendar-days' : 'notebook-pen',
    titlebarHeight: id === 'codice' ? 44 : 48,
    status: { badge: 'none', detail: '' },
    locked: false,
    starting: false,
    ...over,
  };
}

const APPS = [app('memento', 'Memento'), app('codice', 'Codice')];

function baseProps(over: Partial<Parameters<typeof Rail>[0]> = {}) {
  return {
    apps: APPS,
    active: 'codice',
    onActivate: () => {},
    onReorder: () => {},
    onOptions: () => {},
    onAbout: () => {},
    onQuit: () => {},
    onOverlay: () => {},
    ...over,
  };
}

test('Rail: es un nav con lista de apps, nombres y atajos Alt+n', () => {
  render(<Rail {...baseProps()} />);
  assert.ok(screen.getByRole('navigation', { name: 'Apps de Sísifo' }));
  assert.ok(screen.getByRole('list'));
  assert.ok(screen.getByRole('button', { name: /Memento \(Alt\+1\)/ }));
  assert.ok(screen.getByRole('button', { name: /Codice \(Alt\+2\)/ }));
});

test('Rail: el foco es itinerante; la activa es la única parada de tabulación', () => {
  const { container } = render(<Rail {...baseProps()} />);
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.app-btn'));
  const memento = buttons.find((button) => button.getAttribute('data-app-id') === 'memento');
  const codice = buttons.find((button) => button.getAttribute('data-app-id') === 'codice');
  assert.equal(memento?.tabIndex, -1);
  assert.equal(codice?.tabIndex, 0);
});

test('Rail: la flecha abajo mueve el foco a la app siguiente', () => {
  const { container } = render(<Rail {...baseProps()} />);
  const list = container.querySelector('.rail-apps');
  assert.ok(list);
  const codice = container.querySelector<HTMLButtonElement>('[data-app-id="codice"]');
  assert.ok(codice);
  codice.focus();
  fireEvent.keyDown(list!, { key: 'ArrowDown' });
  assert.equal(document.activeElement, container.querySelector('[data-app-id="memento"]'));
});

test('Rail: el botón de menú abre el menú y activa el modo superpuesto', () => {
  const overlays: boolean[] = [];
  render(<Rail {...baseProps({ onOverlay: (on) => overlays.push(on) })} />);
  const menuButton = screen.getByRole('button', { name: 'Menú de Sísifo' });
  assert.equal(menuButton.getAttribute('aria-haspopup'), 'menu');
  assert.equal(menuButton.getAttribute('aria-expanded'), 'false');

  fireEvent.click(menuButton);
  assert.equal(menuButton.getAttribute('aria-expanded'), 'true');
  assert.ok(screen.getByRole('menu'));
  assert.equal(overlays.at(-1), true);
});

test('Rail: pulsar el logotipo avisa para abrir «Acerca de»', () => {
  let abouts = 0;
  render(<Rail {...baseProps({ onAbout: () => (abouts += 1) })} />);
  fireEvent.click(screen.getByRole('button', { name: 'Acerca de Sísifo' }));
  assert.equal(abouts, 1);
});

test('Rail: al cerrar el menú, el foco vuelve al botón de menú', () => {
  render(<Rail {...baseProps()} />);
  const menuButton = screen.getByRole('button', { name: 'Menú de Sísifo' });
  fireEvent.click(menuButton);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  assert.equal(document.activeElement, menuButton);
  assert.equal(screen.queryByRole('menu'), null);
});

test('Rail: Ctrl+F6 (focusRailRequest) pone el foco en el botón de la app activa', () => {
  const { container } = render(<Rail {...baseProps({ focusRailRequest: 1 })} />);
  assert.equal(document.activeElement, container.querySelector('[data-app-id="codice"]'));
});

test('Rail: Esc dentro del rail devuelve el foco a la app', () => {
  let focused = 0;
  const { container } = render(<Rail {...baseProps({ onFocusApp: () => (focused += 1) })} />);
  fireEvent.keyDown(container.querySelector('.rail')!, { key: 'Escape' });
  assert.equal(focused, 1);
});

test('Rail: Ctrl+F6 dentro del rail también devuelve el foco a la app', () => {
  let focused = 0;
  const { container } = render(<Rail {...baseProps({ onFocusApp: () => (focused += 1) })} />);
  fireEvent.keyDown(container.querySelector('.rail')!, { key: 'F6', ctrlKey: true });
  assert.equal(focused, 1);
});

test('Rail: al cambiar la app activa (Alt+n), el foco itinerante la sigue', () => {
  const { container, rerender } = render(<Rail {...baseProps()} />);
  rerender(<Rail {...baseProps({ active: 'memento' })} />);
  const memento = container.querySelector<HTMLButtonElement>('[data-app-id="memento"]');
  assert.equal(memento?.tabIndex, 0);
});

test('Rail: anuncia el cambio de estado de una app que no es la activa', () => {
  const { container, rerender } = render(<Rail {...baseProps()} />);
  const changed = [app('memento', 'Memento', { status: { badge: 'error', detail: 'no arrancó' } }), APPS[1]!];
  rerender(<Rail {...baseProps({ apps: changed })} />);
  const live = container.querySelector('[aria-live]');
  assert.equal(live?.getAttribute('aria-live'), 'assertive');
  assert.equal(live?.textContent, 'Memento: Error: no arrancó');
});

/** happy-dom no calcula geometría: cada botón ocupa 50 px según su sitio en la lista. */
function stubGeometry(container: HTMLElement): void {
  const items = (): HTMLElement[] => Array.from(container.querySelectorAll<HTMLElement>('[data-app-item]'));
  for (const item of items()) {
    item.getBoundingClientRect = () => new DOMRect(0, items().indexOf(item) * 50, 44, 50);
    item.setPointerCapture = () => {};
  }
}

function shownOrder(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelectorAll('.app-btn')).map((button) => button.getAttribute('data-app-id'));
}

test('Rail: arrastrar un botón cambia el orden, lo comunica al soltar y no activa la app', () => {
  const orders: string[][] = [];
  const activated: string[] = [];
  const { container } = render(
    <Rail {...baseProps({ onReorder: (ids) => orders.push(ids), onActivate: (id) => activated.push(id) })} />,
  );
  stubGeometry(container);
  const memento = container.querySelector<HTMLElement>('[data-app-item="memento"]')!;
  fireEvent.pointerDown(memento, { button: 0, clientY: 20, pointerId: 1 });
  fireEvent.pointerMove(memento, { clientY: 90, pointerId: 1 });
  assert.deepEqual(shownOrder(container), ['codice', 'memento']);
  assert.deepEqual(orders, []);
  fireEvent.pointerUp(memento, { pointerId: 1 });
  fireEvent.click(memento.querySelector('.app-btn')!);
  assert.deepEqual(orders, [['codice', 'memento']]);
  assert.deepEqual(activated, []);
});

test('Rail: un temblor por debajo del umbral sigue siendo un clic', () => {
  const orders: string[][] = [];
  const activated: string[] = [];
  const { container } = render(
    <Rail {...baseProps({ onReorder: (ids) => orders.push(ids), onActivate: (id) => activated.push(id) })} />,
  );
  stubGeometry(container);
  const memento = container.querySelector<HTMLElement>('[data-app-item="memento"]')!;
  fireEvent.pointerDown(memento, { button: 0, clientY: 48, pointerId: 1 });
  fireEvent.pointerMove(memento, { clientY: 51, pointerId: 1 });
  fireEvent.pointerUp(memento, { pointerId: 1 });
  fireEvent.click(memento.querySelector('.app-btn')!);
  assert.deepEqual(orders, []);
  assert.deepEqual(activated, ['memento']);
});

test('Rail: Esc durante el arrastre deja el orden como estaba', () => {
  const orders: string[][] = [];
  const { container } = render(<Rail {...baseProps({ onReorder: (ids) => orders.push(ids) })} />);
  stubGeometry(container);
  const memento = container.querySelector<HTMLElement>('[data-app-item="memento"]')!;
  fireEvent.pointerDown(memento, { button: 0, clientY: 20, pointerId: 1 });
  fireEvent.pointerMove(memento, { clientY: 90, pointerId: 1 });
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.pointerUp(memento, { pointerId: 1 });
  assert.deepEqual(shownOrder(container), ['memento', 'codice']);
  assert.deepEqual(orders, []);
});

test('Rail: Ctrl+Mayús+flecha mueve la app enfocada y conserva el foco', () => {
  const orders: string[][] = [];
  const props = baseProps({ onReorder: (ids) => orders.push(ids) });
  const { container, rerender } = render(<Rail {...props} />);
  container.querySelector<HTMLButtonElement>('[data-app-id="codice"]')!.focus();
  const list = container.querySelector('.rail-apps')!;
  fireEvent.keyDown(list, { key: 'ArrowDown', ctrlKey: true, shiftKey: true });
  assert.deepEqual(orders, []);
  fireEvent.keyDown(list, { key: 'ArrowUp', ctrlKey: true, shiftKey: true });
  assert.deepEqual(orders, [['codice', 'memento']]);
  rerender(<Rail {...props} apps={[APPS[1]!, APPS[0]!]} />);
  assert.equal(document.activeElement?.getAttribute('data-app-id'), 'codice');
});
