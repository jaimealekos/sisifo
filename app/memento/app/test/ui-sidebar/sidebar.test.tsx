// Pruebas del criterio de aceptación de ui-sidebar.
import '../support/dom.ts';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { zonedToUtc } from '@memento/core';
import type { CalendarConfig, Conflict, SyncError, SyncStatus } from '@memento/core';
import { Sidebar, type SidebarProps } from '../../src/sidebar/index.ts';
import { calendarClass } from '../../src/theme/index.ts';

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const TZ = 'Europe/Madrid';
const NOW = zonedToUtc({ year: 2026, month: 10, day: 9, hour: 12 }, TZ);
const MINI_ANCHOR = zonedToUtc({ year: 2026, month: 10, day: 1, hour: 12 }, TZ);

function calendar(
  id: string,
  name: string,
  color: string,
  group: 'mine' | 'shared',
  readOnly: boolean,
  order: number,
): CalendarConfig {
  return {
    id,
    accountId: 'acc',
    kind: 'caldav',
    url: `https://calendar.zoho.eu/caldav/${id}/`,
    name,
    color,
    group,
    readOnly,
    hidden: false,
    order,
    highlighted: false,
    localOverrides: [],
  };
}

// Los 8 calendarios de Zoho con su color, tres de ellos de solo lectura.
const CALENDARS: CalendarConfig[] = [
  calendar('trabajo', 'Trabajo', '#005DE0', 'mine', false, 0),
  calendar('personal', 'Personal', '#14D962', 'mine', false, 1),
  calendar('familia', 'Familia', '#EAAE0D', 'mine', false, 2),
  calendar('viajes', 'Viajes', '#7C777E', 'mine', false, 3),
  calendar('equipo', 'Equipo', '#EB0000', 'shared', true, 4),
  calendar('proyecto', 'Proyecto', '#EC4098', 'shared', false, 5),
  calendar('cumples', 'Cumpleaños', '#EDAEB6', 'shared', true, 6),
  calendar('festivos', 'Festivos', '#00A5E0', 'shared', true, 7),
];

const IDLE: SyncStatus = { state: 'idle', lastSync: null, pending: 0, errors: [], conflicts: [] };

function conflict(id: string): Conflict {
  return { id, calendarId: 'trabajo', href: `https://calendar.zoho.eu/caldav/${id}.ics`, title: 'Reunión', localIcs: null, at: NOW };
}

function syncError(calendarId: string | null, message: string, kind: SyncError['kind']): SyncError {
  return { calendarId, message, kind };
}

function baseProps(over: Partial<SidebarProps> = {}): SidebarProps {
  return {
    calendars: CALENDARS,
    sync: IDLE,
    anchor: NOW,
    now: NOW,
    tz: TZ,
    density: {},
    weekNumbers: false,
    onToggle: () => {},
    onShowOnly: () => {},
    onPatch: () => {},
    onRemove: () => {},
    onImport: () => {},
    onExport: () => {},
    onAddCalendar: () => {},
    onPickDay: () => {},
    onMiniMonthStep: () => {},
    onReauth: () => {},
    onResolveConflicts: () => {},
    onRetrySync: () => {},
    onShowAll: () => {},
    onHideSidebar: () => {},
    onOpenSettings: () => {},
    miniAnchor: MINI_ANCHOR,
    ...over,
  };
}

function openCalendarMenu(name: string): void {
  fireEvent.click(screen.getByRole('button', { name: `Opciones de ${name}` }));
}

test('Sidebar: dos grupos, tres candados y la clase de color de cada calendario', () => {
  render(<Sidebar {...baseProps()} />);

  assert.ok(screen.getByRole('button', { name: 'Míos' }));
  assert.ok(screen.getByRole('button', { name: 'Compartidos' }));
  assert.equal(screen.getAllByTitle('Solo lectura').length, 3);

  for (const cal of CALENDARS) {
    const input = screen.getByLabelText(cal.name);
    const row = input.closest('.cal-row');
    assert.ok(row !== null, `falta la fila de ${cal.name}`);
    assert.ok(row!.classList.contains(calendarClass(cal.id)));
  }
});

test('Sidebar: clic en la casilla llama a onToggle con el id', () => {
  const toggled: string[] = [];
  render(<Sidebar {...baseProps({ onToggle: (id) => toggled.push(id) })} />);

  fireEvent.click(screen.getByLabelText('Trabajo'));
  assert.deepEqual(toggled, ['trabajo']);
});

test('Sidebar: Alt+clic sobre la fila llama a onShowOnly', () => {
  const shown: string[] = [];
  render(<Sidebar {...baseProps({ onShowOnly: (id) => shown.push(id) })} />);

  fireEvent.click(screen.getByLabelText('Trabajo'), { altKey: true });
  assert.deepEqual(shown, ['trabajo']);
});

test('Sidebar: Mayús+F10 abre el menú del calendario', () => {
  render(<Sidebar {...baseProps()} />);

  const row = screen.getByLabelText('Trabajo').closest('.cal-row');
  assert.ok(row !== null);
  fireEvent.keyDown(row!, { key: 'F10', shiftKey: true });
  assert.ok(screen.getByRole('menu'));
});

test('Sidebar: «Mostrar solo este» llama a onShowOnly', () => {
  const shown: string[] = [];
  render(<Sidebar {...baseProps({ onShowOnly: (id) => shown.push(id) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: /Mostrar solo este/ }));
  assert.deepEqual(shown, ['trabajo']);
});

test('Sidebar: si es el único visible, el menú ofrece «Mostrar todos»', () => {
  render(<Sidebar {...baseProps({ calendars: [CALENDARS[0]!] })} />);

  openCalendarMenu('Trabajo');
  assert.ok(screen.getByRole('menuitem', { name: /Mostrar todos/ }));
  assert.equal(screen.queryByRole('menuitem', { name: 'Mostrar solo este' }), null);
});

test('Sidebar: «Destacar en la vista mes» activa el destacado', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  const item = screen.getByRole('menuitemcheckbox', { name: /Destacar en la vista mes/ });
  assert.equal(item.getAttribute('aria-checked'), 'false');
  fireEvent.click(item);
  assert.deepEqual(patches, [['trabajo', { highlighted: true }]]);
});

test('Sidebar: «Destacar en la vista mes» desactiva un calendario destacado', () => {
  const patches: Array<[string, unknown]> = [];
  const calendars = CALENDARS.map((cal) => (cal.id === 'trabajo' ? { ...cal, highlighted: true } : cal));
  render(<Sidebar {...baseProps({ calendars, onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  const item = screen.getByRole('menuitemcheckbox', { name: /Destacar en la vista mes/ });
  assert.equal(item.getAttribute('aria-checked'), 'true');
  fireEvent.click(item);
  assert.deepEqual(patches, [['trabajo', { highlighted: false }]]);
});

test('Sidebar: un calendario de solo lectura también se puede destacar', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Equipo');
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Destacar en la vista mes/ }));
  assert.deepEqual(patches, [['equipo', { highlighted: true }]]);
});

test('Sidebar: elegir una muestra de color llama a onPatch(id, { color })', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: /Color/ }));
  fireEvent.click(screen.getByRole('radio', { name: 'Azul' }));
  assert.deepEqual(patches, [['trabajo', { color: '#005DE0' }]]);
});

test('Sidebar: el hex personalizado se valida al confirmar, no en cada tecla', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: /Color/ }));

  const hex = screen.getByLabelText('Color personalizado');
  fireEvent.change(hex, { target: { value: '#123456' } });
  assert.deepEqual(patches, []);
  fireEvent.keyDown(hex, { key: 'Enter' });
  assert.deepEqual(patches, [['trabajo', { color: '#123456' }]]);
});

test('Sidebar: renombrar con Enter llama a onPatch(id, { name })', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Renombrar' }));

  const field = screen.getByLabelText('Nombre del calendario');
  fireEvent.change(field, { target: { value: 'Trabajo 2' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  assert.deepEqual(patches, [['trabajo', { name: 'Trabajo 2' }]]);
});

test('Sidebar: renombrar con Esc no llama a onPatch', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Renombrar' }));

  const field = screen.getByLabelText('Nombre del calendario');
  fireEvent.keyDown(field, { key: 'Escape' });
  assert.deepEqual(patches, []);
});

test('Sidebar: renombrar con nombre vacío muestra error y no llama a onPatch', () => {
  const patches: Array<[string, unknown]> = [];
  render(<Sidebar {...baseProps({ onPatch: (id, patch) => patches.push([id, patch]) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Renombrar' }));

  const field = screen.getByLabelText('Nombre del calendario');
  fireEvent.change(field, { target: { value: '   ' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  assert.deepEqual(patches, []);
  assert.ok(screen.getByText('Escribe un nombre para el calendario.'));
});

test('Sidebar: quitar pide confirmación antes de onRemove', () => {
  const removed: string[] = [];
  render(<Sidebar {...baseProps({ onRemove: (id) => removed.push(id) })} />);

  openCalendarMenu('Trabajo');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Quitar de la sincronización…' }));
  assert.deepEqual(removed, []);
  fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
  assert.deepEqual(removed, ['trabajo']);
});

test('Sidebar: soltar un .ics llama a onImport y otro tipo se rechaza', () => {
  const imported: string[] = [];
  render(<Sidebar {...baseProps({ onImport: (id) => imported.push(id) })} />);

  const row = screen.getByLabelText('Trabajo').closest('.cal-row');
  assert.ok(row !== null);

  const ics = new File(['BEGIN:VCALENDAR'], 'agenda.ics', { type: 'text/calendar' });
  fireEvent.drop(row!, { dataTransfer: { files: [ics] } });
  assert.deepEqual(imported, ['trabajo']);

  const txt = new File(['notas'], 'notas.txt', { type: 'text/plain' });
  fireEvent.drop(row!, { dataTransfer: { files: [txt] } });
  assert.deepEqual(imported, ['trabajo']);
});

test('Sidebar: un error de sincronización deja el mensaje en title y en aria-describedby', () => {
  const message = 'El servidor no responde. Se reintentará en 5 min.';
  const sync: SyncStatus = {
    ...IDLE,
    state: 'error',
    errors: [syncError('trabajo', message, 'network')],
  };
  render(<Sidebar {...baseProps({ sync })} />);

  assert.ok(screen.getByTitle(message));
  const input = screen.getByLabelText('Trabajo');
  const describedBy = input.getAttribute('aria-describedby');
  assert.ok(describedBy !== null);
  assert.equal(document.getElementById(describedBy)?.textContent, message);
});

test('Sidebar: un calendario de solo lectura no ofrece Importar', () => {
  render(<Sidebar {...baseProps()} />);

  openCalendarMenu('Equipo');
  assert.equal(screen.queryByRole('menuitem', { name: 'Importar .ics…' }), null);
  assert.ok(screen.getByRole('menuitem', { name: 'Exportar .ics…' }));
});

test('Sidebar: plegar un grupo lo oculta y se recuerda en localStorage', () => {
  render(<Sidebar {...baseProps()} />);

  const header = screen.getByRole('button', { name: 'Míos' });
  assert.equal(header.getAttribute('aria-expanded'), 'true');
  fireEvent.click(header);
  assert.equal(header.getAttribute('aria-expanded'), 'false');
  assert.equal(screen.queryByLabelText('Trabajo'), null);
  assert.match(localStorage.getItem('memento.sidebar.collapsed') ?? '', /"mine":true/);
});

test('Sidebar: «Añadir calendario» llama a onAddCalendar', () => {
  let added = 0;
  render(<Sidebar {...baseProps({ onAddCalendar: () => (added += 1) })} />);

  fireEvent.click(screen.getByRole('button', { name: 'Añadir calendario' }));
  assert.equal(added, 1);
});

test('Sidebar: sin calendarios muestra el vacío', () => {
  render(<Sidebar {...baseProps({ calendars: [] })} />);

  assert.ok(screen.getByText('Aún no tienes calendarios.'));
  assert.ok(screen.getByRole('button', { name: 'Añadir calendario' }));
});

test('Sidebar: los botones de cabecera ocultan la columna y abren ajustes', () => {
  let hidden = 0;
  let settings = 0;
  render(<Sidebar {...baseProps({ onHideSidebar: () => (hidden += 1), onOpenSettings: () => (settings += 1) })} />);

  fireEvent.click(screen.getByRole('button', { name: 'Ocultar calendarios (Ctrl+Mayús+L)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ajustes (Ctrl+,)' }));
  assert.equal(hidden, 1);
  assert.equal(settings, 1);
});

test('Sidebar: credenciales rechazadas es un role alert y manda sobre el conflicto', () => {
  const sync: SyncStatus = {
    ...IDLE,
    conflicts: [conflict('c1')],
    errors: [syncError(null, 'Credenciales rechazadas', 'auth')],
  };
  let reauth = 0;
  render(<Sidebar {...baseProps({ sync, onReauth: () => (reauth += 1) })} />);

  assert.match(screen.getByRole('alert').textContent ?? '', /El servidor necesita la contraseña/);
  assert.equal(screen.queryByRole('status'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  assert.equal(reauth, 1);
});

test('Sidebar: el conflicto manda sobre el error y ofrece «Resolver»', () => {
  const sync: SyncStatus = {
    ...IDLE,
    conflicts: [conflict('c1')],
    errors: [syncError('trabajo', 'El servidor no responde.', 'network')],
  };
  let resolved = 0;
  render(<Sidebar {...baseProps({ sync, onResolveConflicts: () => (resolved += 1) })} />);

  assert.match(screen.getByRole('status').textContent ?? '', /1 evento cambió aquí y en el servidor a la vez/);
  fireEvent.click(screen.getByRole('button', { name: 'Resolver' }));
  assert.equal(resolved, 1);
});

test('Sidebar: el error de sincronización ofrece «Reintentar» con su calendario', () => {
  const sync: SyncStatus = { ...IDLE, state: 'error', errors: [syncError('trabajo', 'El servidor no responde.', 'network')] };
  const retried: Array<string | null> = [];
  render(<Sidebar {...baseProps({ sync, onRetrySync: (id) => retried.push(id) })} />);

  assert.match(screen.getByRole('status').textContent ?? '', /No se pudo sincronizar «Trabajo»: el servidor no responde/);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  assert.deepEqual(retried, ['trabajo']);
});

test('Sidebar: todos los calendarios ocultos ofrece «Mostrar todos»', () => {
  let shown = 0;
  const hidden = CALENDARS.map((cal) => ({ ...cal, hidden: true }));
  render(<Sidebar {...baseProps({ calendars: hidden, onShowAll: () => (shown += 1) })} />);

  assert.match(screen.getByRole('status').textContent ?? '', /Todos los calendarios están ocultos/);
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar todos' }));
  assert.equal(shown, 1);
});

test('Sidebar: sin conexión anuncia los cambios pendientes sin acción', () => {
  const sync: SyncStatus = { ...IDLE, state: 'offline', pending: 3 };
  render(<Sidebar {...baseProps({ sync })} />);

  assert.match(screen.getByRole('status').textContent ?? '', /Sin conexión · 3 cambios pendientes/);
});

test('Sidebar: la fila con el menú abierto lleva is-menu-open y aria-expanded', () => {
  render(<Sidebar {...baseProps()} />);

  const options = screen.getByRole('button', { name: 'Opciones de Trabajo' });
  fireEvent.click(options);
  const row = options.closest('.cal-row');
  assert.ok(row !== null);
  assert.ok(row!.classList.contains('is-menu-open'));
  assert.equal(options.getAttribute('aria-expanded'), 'true');
});

test('Sidebar: el selector de color toma el foco al abrir y lo devuelve al cerrar', () => {
  render(<Sidebar {...baseProps()} />);

  const options = screen.getByRole('button', { name: 'Opciones de Trabajo' });
  fireEvent.click(options);
  fireEvent.click(screen.getByRole('menuitem', { name: /Color/ }));

  const azul = screen.getByRole('radio', { name: 'Azul' });
  assert.equal(document.activeElement, azul);
  fireEvent.keyDown(azul, { key: 'Escape' });
  assert.equal(document.activeElement, options);
});

test('Sidebar: el selector de color mueve el foco con las flechas y tiene tabindex itinerante', () => {
  render(<Sidebar {...baseProps()} />);

  fireEvent.click(screen.getByRole('button', { name: 'Opciones de Trabajo' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Color/ }));

  const azul = screen.getByRole('radio', { name: 'Azul' });
  const celeste = screen.getByRole('radio', { name: 'Celeste' });
  assert.equal(azul.getAttribute('tabindex'), '0');
  assert.equal(celeste.getAttribute('tabindex'), '-1');

  fireEvent.keyDown(azul, { key: 'ArrowRight' });
  assert.equal(document.activeElement, celeste);
  assert.equal(azul.getAttribute('tabindex'), '-1');
  assert.equal(celeste.getAttribute('tabindex'), '0');
});
