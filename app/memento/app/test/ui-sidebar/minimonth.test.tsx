// Pruebas del mini-mes de ui-sidebar a través de la interfaz pública Sidebar
//.
import '../support/dom.ts';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { zonedToUtc } from '@memento/core';
import type { CalendarConfig, SyncStatus } from '@memento/core';
import { Sidebar, type SidebarProps } from '../../src/sidebar/index.ts';

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const TZ = 'Europe/Madrid';
const NOW = zonedToUtc({ year: 2026, month: 10, day: 9, hour: 12 }, TZ);
const MINI_ANCHOR = zonedToUtc({ year: 2026, month: 10, day: 1, hour: 12 }, TZ);

const CALENDAR: CalendarConfig = {
  id: 'trabajo',
  accountId: 'acc',
  kind: 'caldav',
  url: 'https://calendar.zoho.eu/caldav/trabajo/',
  name: 'Trabajo',
  color: '#005DE0',
  group: 'mine',
  readOnly: false,
  hidden: false,
  order: 0,
  highlighted: false,
  localOverrides: [],
};

const IDLE: SyncStatus = { state: 'idle', lastSync: null, pending: 0, errors: [], conflicts: [] };

function renderMini(over: Partial<SidebarProps> = {}): void {
  render(
    <Sidebar
      calendars={[CALENDAR]}
      sync={IDLE}
      anchor={NOW}
      now={NOW}
      tz={TZ}
      density={{}}
      weekNumbers={false}
      onToggle={() => {}}
      onShowOnly={() => {}}
      onPatch={() => {}}
      onRemove={() => {}}
      onImport={() => {}}
      onExport={() => {}}
      onAddCalendar={() => {}}
      onPickDay={() => {}}
      onMiniMonthStep={() => {}}
      onReauth={() => {}}
      onResolveConflicts={() => {}}
      onRetrySync={() => {}}
      onShowAll={() => {}}
      onHideSidebar={() => {}}
      onOpenSettings={() => {}}
      miniAnchor={MINI_ANCHOR}
      {...over}
    />,
  );
}

test('MiniMonth: octubre 2026 empieza el lunes 28 de septiembre y tiene 42 celdas', () => {
  renderMini();

  const cells = screen.getAllByRole('gridcell');
  assert.equal(cells.length, 42);
  assert.match(cells[0]!.getAttribute('aria-label') ?? '', /lunes, 28 de septiembre de 2026/);
});

test('MiniMonth: el 9 de octubre se marca como hoy', () => {
  renderMini();

  const today = screen.getAllByRole('gridcell').find((cell) => cell.getAttribute('aria-current') === 'date');
  assert.ok(today);
  assert.match(today.getAttribute('aria-label') ?? '', /viernes, 9 de octubre de 2026/);
});

test('MiniMonth: la rejilla se anuncia con el mes', () => {
  renderMini();
  assert.equal(screen.getByRole('grid').getAttribute('aria-label'), 'Mini calendario, octubre de 2026');
});

test('MiniMonth: clic en el 21 llama a onPickDay con la medianoche del 21 en la zona', () => {
  const picked: number[] = [];
  renderMini({ onPickDay: (day) => picked.push(day) });

  const cell21 = screen.getAllByRole('gridcell').find((cell) =>
    /, 21 de octubre de 2026/.test(cell.getAttribute('aria-label') ?? ''),
  );
  assert.ok(cell21);
  fireEvent.click(cell21);

  assert.deepEqual(picked, [zonedToUtc({ year: 2026, month: 10, day: 21 }, TZ)]);
});

test('MiniMonth: las flechas mueven el mini-mes sin tocar la vista principal', () => {
  const steps: number[] = [];
  renderMini({ onMiniMonthStep: (delta) => steps.push(delta) });

  fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
  assert.deepEqual(steps, [-1, 1]);
});

test('MiniMonth: con números de semana aparece «Semana 41»', () => {
  renderMini({ weekNumbers: true });

  assert.ok(screen.getByTitle('Semana 41'));
  assert.equal(screen.getAllByRole('rowheader').length, 6);
});

test('MiniMonth: los puntos de densidad usan los colores del día', () => {
  renderMini({ density: { '2026-10-09': ['#005DE0', '#14D962'] } });

  const today = screen.getAllByRole('gridcell').find((cell) => cell.getAttribute('aria-current') === 'date');
  assert.ok(today);
  assert.equal(today.querySelectorAll('.mini-dot').length, 2);
});
