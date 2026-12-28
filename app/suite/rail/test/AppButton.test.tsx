// Pruebas del criterio de aceptación de AppButton.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppButton, resolveBadge } from '../src/AppButton.tsx';
import type { RailAppState } from '../../src/suite-preload.ts';

afterEach(cleanup);

function makeApp(over: Partial<RailAppState> = {}): RailAppState {
  return {
    id: 'codice',
    name: 'Codice',
    icon: 'notes',
    titlebarHeight: 44,
    status: { badge: 'none', detail: '' },
    locked: false,
    starting: false,
    ...over,
  };
}

function renderButton(app: RailAppState, over: { active?: boolean; shortcut?: string; tabIndex?: number } = {}): string[] {
  const activated: string[] = [];
  render(
    <AppButton
      app={app}
      active={over.active ?? false}
      shortcut={over.shortcut ?? 'Alt+2'}
      tabIndex={over.tabIndex ?? 0}
      onActivate={(id) => activated.push(id)}
    />,
  );
  return activated;
}

test('AppButton: la activa lleva aria-current=page y la clase que pinta su bola', () => {
  const { container } = render(
    <AppButton app={makeApp()} active shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.equal(screen.getByRole('button', { name: /Codice/ }).getAttribute('aria-current'), 'page');
  assert.ok(container.querySelector('.app-btn.is-active .app-icon-ball'));

  cleanup();
  const { container: other } = render(
    <AppButton app={makeApp()} active={false} shortcut="Alt+2" tabIndex={-1} onActivate={() => {}} />,
  );
  assert.equal(other.querySelector('.app-btn')?.getAttribute('aria-current'), null);
  assert.equal(other.querySelector('.is-active'), null);
});

test('AppButton: el title y el aria-label llevan nombre, «Alt+n» y el estado', () => {
  const app = makeApp({ status: { badge: 'pending', detail: '3 cambios pendientes' } });
  renderButton(app);
  const button = screen.getByRole('button', { name: /Codice/ });
  assert.equal(button.getAttribute('title'), 'Codice (Alt+2)\n3 cambios pendientes');
  assert.equal(button.getAttribute('aria-label'), 'Codice (Alt+2), 3 cambios pendientes');
});

test('AppButton: la insignia bloqueada manda sobre cualquier otra (prioridad)', () => {
  const app = makeApp({ locked: true, status: { badge: 'error', detail: 'algo' } });
  assert.equal(resolveBadge(app), 'locked');
  const { container } = render(
    <AppButton app={app} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.ok(container.querySelector('.app-badge-locked'));
  assert.equal(container.querySelector('.app-badge-error'), null);
});

test('AppButton: la cifra de pendientes se recorta a «99+»', () => {
  const many = makeApp({ status: { badge: 'pending', detail: '120 cambios sin subir' } });
  const { container } = render(
    <AppButton app={many} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.equal(container.querySelector('.app-badge-pending')?.textContent, '99+');

  cleanup();
  const few = makeApp({ status: { badge: 'pending', detail: '7 cambios' } });
  const { container: second } = render(
    <AppButton app={few} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.equal(second.querySelector('.app-badge-pending')?.textContent, '7');
});

test('AppButton: conflicto y error tienen insignia con forma propia; sin estado no hay insignia', () => {
  const conflict = makeApp({ status: { badge: 'conflict', detail: 'Conflicto en 1 nota' } });
  const { container } = render(
    <AppButton app={conflict} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.equal(container.querySelector('.app-badge-conflict')?.textContent, '!');

  cleanup();
  const error = makeApp({ status: { badge: 'error', detail: 'no arrancó' } });
  const { container: withError } = render(
    <AppButton app={error} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.ok(withError.querySelector('.app-badge-error svg'));

  cleanup();
  const { container: clean } = render(
    <AppButton app={makeApp()} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  assert.equal(clean.querySelector('.app-badge'), null);
});

test('AppButton: al pulsar pide activar su app', () => {
  const activated = renderButton(makeApp());
  fireEvent.click(screen.getByRole('button', { name: /Codice/ }));
  assert.deepEqual(activated, ['codice']);
});

test('AppButton: la app que arranca lleva aria-busy y el icono atenuado', () => {
  const { container } = render(
    <AppButton app={makeApp({ starting: true })} active={false} shortcut="Alt+2" tabIndex={0} onActivate={() => {}} />,
  );
  const button = container.querySelector('.app-btn');
  assert.equal(button?.getAttribute('aria-busy'), 'true');
  assert.ok(button?.classList.contains('is-starting'));
});

test('AppButton: pendientes sin cifra no pintan insignia', () => {
  const { container } = render(
    <AppButton
      app={makeApp({ status: { badge: 'pending', detail: 'cambios pendientes' } })}
      active={false}
      shortcut="Alt+2"
      tabIndex={0}
      onActivate={() => {}}
    />,
  );
  assert.equal(container.querySelector('.app-badge'), null);
});
