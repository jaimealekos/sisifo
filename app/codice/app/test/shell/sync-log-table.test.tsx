import '../support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fireEvent, render } from '@testing-library/react';
import type { SyncLogEntry } from '@codice/core';
import { SyncLogTable } from '../../src/shell/views/sync/SyncLogTable.tsx';

function logEntry(index: number, extra: Partial<SyncLogEntry> = {}): SyncLogEntry {
  return { at: 1000 + index, action: 'uploaded', direction: 'up', path: `f${index}.md`, ...extra };
}

const BASE = {
  filter: 'all' as const,
  onFilter: () => {},
  query: '',
  onQuery: () => {},
  path: null,
  onClearPath: () => {},
  now: 10_000,
  onCopy: () => {},
};

test('SyncLogTable conserva la posición de desplazamiento al prepender entradas nuevas', () => {
  const entries = Array.from({ length: 80 }, (_, index) => logEntry(80 - index));
  const { container, rerender } = render(<SyncLogTable {...BASE} entries={entries} />);
  const scroller = container.querySelector('.sync-log-scroll') as HTMLElement;

  scroller.scrollTop = 500;
  fireEvent.scroll(scroller);
  const before = scroller.scrollTop;

  rerender(<SyncLogTable {...BASE} entries={[logEntry(9999), ...entries]} />);
  assert.equal(scroller.scrollTop, before + 26, 'la fila que se miraba debe quedarse a la vista');
});

test('SyncLogTable: cabecera accesible con roles de tabla', () => {
  const { container } = render(<SyncLogTable {...BASE} entries={[logEntry(1)]} />);
  assert.ok(container.querySelector('[role="table"]') !== null);
  assert.equal(container.querySelectorAll('[role="columnheader"]').length, 6);
  assert.ok(container.querySelector('[role="rowgroup"]') !== null);
});
