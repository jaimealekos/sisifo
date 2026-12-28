// Pruebas de la cabecera.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Header } from '../../src/views/index.ts';
import { at, syncStatus, MADRID, NOW } from './support.ts';

afterEach(cleanup);

function renderHeader(over: Partial<Parameters<typeof Header>[0]> = {}) {
  const props = {
    view: 'month' as const,
    anchor: at(2026, 10, 9, 12),
    now: NOW,
    tz: MADRID,
    sync: syncStatus(),
    pendingCount: 0,
    onView: () => {},
    onStep: () => {},
    onToday: () => {},
    onJump: () => {},
    onSearch: () => {},
    onSync: () => {},
    onNew: () => {},
    onToggleSidebar: () => {},
    onWindow: () => {},
    sidebarHidden: false,
    maximized: false,
    ...over,
  };
  render(<Header {...props} />);
  return props;
}

test('Header: en mes muestra «Octubre 2026»', () => {
  renderHeader({ view: 'month', anchor: at(2026, 10, 9, 12) });
  const title = screen.getByRole('button', { name: /Elegir mes y año/ });
  assert.match(title.textContent ?? '', /Octubre 2026/);
});

test('Header: en semana muestra weekTitle', () => {
  renderHeader({ view: 'week', anchor: at(2026, 10, 9, 12) });
  const title = screen.getByRole('button', { name: /Elegir mes y año/ });
  assert.match(title.textContent ?? '', /5 – 11 oct 2026/);
});

test('Header: en día muestra dayTitle', () => {
  renderHeader({ view: 'day', anchor: at(2026, 10, 9, 12) });
  const title = screen.getByRole('button', { name: /Elegir mes y año/ });
  assert.match(title.textContent ?? '', /Viernes, 9 de octubre de 2026/);
});

test('Header: Hoy nunca se desactiva, aunque hoy esté a la vista', () => {
  const today: number[] = [];
  renderHeader({ view: 'month', anchor: at(2026, 10, 9, 12), now: NOW, onToday: () => today.push(1) });
  const button = screen.getByRole('button', { name: 'Hoy' }) as HTMLButtonElement;
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  assert.equal(today.length, 1);
});

test('Header: Hoy está activo si el periodo no contiene hoy', () => {
  const today: number[] = [];
  renderHeader({ view: 'month', anchor: at(2026, 11, 9, 12), now: NOW, onToday: () => today.push(1) });
  const button = screen.getByRole('button', { name: 'Hoy' }) as HTMLButtonElement;
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  assert.equal(today.length, 1);
});

test('Header: el selector de vista llama a onView', () => {
  const views: string[] = [];
  renderHeader({ onView: (v) => views.push(v) });
  screen.getByRole('radio', { name: 'Semana' }).click();
  assert.deepEqual(views, ['week']);
});

test('Header: panel-left solo aparece con la columna oculta', () => {
  renderHeader({ sidebarHidden: false });
  assert.equal(screen.queryByRole('button', { name: /Mostrar calendarios/ }), null);
  cleanup();
  renderHeader({ sidebarHidden: true });
  assert.ok(screen.getByRole('button', { name: /Mostrar calendarios/ }));
});

test('Header: «Nuevo» lleva el atajo en el title', () => {
  renderHeader();
  assert.ok(screen.getByTitle('Nuevo evento (N o Ctrl+Intro)'));
});
