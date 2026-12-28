import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FileSyncState, SyncLogEntry } from '@codice/core';
import {
  ACTIVITY_BUCKETS,
  actionLabel,
  activityBuckets,
  countByKind,
  directionMark,
  fileTooltip,
  filterLog,
  formatBytes,
  formatClock,
  formatHourMinute,
  formatRelative,
  groupByFolder,
  healthSummary,
  isRecent,
  kindLabel,
  kindWord,
  logToText,
  topFolder,
} from '../../src/shell/views/sync/sync-model.ts';

function file(path: string, kind: FileSyncState['kind'], extra: Partial<FileSyncState> = {}): FileSyncState {
  return { path, kind, size: 10, version: 1, ...extra };
}

function entry(at: number, extra: Partial<SyncLogEntry> = {}): SyncLogEntry {
  return { at, action: 'uploaded', direction: 'up', ...extra };
}

function countsWith(items: FileSyncState[]): ReturnType<typeof countByKind> {
  return countByKind(items);
}

const NOW = new Date(2026, 9, 7, 14, 30, 0).getTime();

test('countByKind: cuenta cada estado y el total', () => {
  const counts = countByKind([
    file('a.md', 'synced'),
    file('b.md', 'synced'),
    file('c.md', 'pending'),
    file('d.md', 'failed'),
    file('e.md', 'excluded'),
    file('f.md', 'conflict'),
  ]);
  assert.deepEqual(counts, { synced: 2, pending: 1, failed: 1, conflict: 1, excluded: 1, total: 6 });
});

test('groupByFolder: raíz primero, carpetas por nombre y especiales al final plegadas', () => {
  const groups = groupByFolder([
    file('Zeta/nota.md', 'synced'),
    file('raiz.md', 'synced'),
    file('Alfa/a.md', 'failed'),
    file('Alfa/b.md', 'synced'),
    file('.codice/local/x.json', 'excluded'),
    file('.trash/vieja.md', 'excluded'),
  ]);
  assert.deepEqual(
    groups.map((group) => group.label),
    ['Raíz del vault', 'Alfa', 'Zeta', '.codice', '.trash'],
  );
  assert.equal(groups[1]!.failed, 1);
  assert.deepEqual(groups[1]!.files.map((item) => item.path), ['Alfa/a.md', 'Alfa/b.md']);
  assert.equal(groups[3]!.collapsed, true);
  assert.equal(groups[0]!.collapsed, false);
});

test('groupByFolder: siempre incluye la raíz aunque esté vacía', () => {
  const groups = groupByFolder([file('Docs/a.md', 'synced')]);
  assert.equal(groups[0]!.label, 'Raíz del vault');
  assert.equal(groups[0]!.files.length, 0);
});

test('topFolder: primer segmento o cadena vacía', () => {
  assert.equal(topFolder('a/b/c.md'), 'a');
  assert.equal(topFolder('suelta.md'), '');
});

test('activityBuckets: 48 cubos y cuenta subidas, bajadas y fallos en su media hora', () => {
  const buckets = activityBuckets(
    [
      entry(NOW - 15 * 60 * 1000, { direction: 'up' }),
      entry(NOW - 15 * 60 * 1000, { direction: 'down', action: 'downloaded' }),
      entry(NOW - 15 * 60 * 1000, { action: 'failed', direction: 'none' }),
      entry(NOW - 45 * 60 * 1000, { direction: 'up' }),
      entry(NOW - 25 * 60 * 60 * 1000, { direction: 'up' }),
      entry(NOW, { direction: 'up' }),
    ],
    NOW,
  );
  assert.equal(buckets.length, ACTIVITY_BUCKETS);
  assert.deepEqual(buckets[47], { start: buckets[47]!.start, end: buckets[47]!.end, up: 1, down: 1, errors: 1 });
  assert.equal(buckets[46]!.up, 1);
  assert.equal(buckets.reduce((sum, bucket) => sum + bucket.up, 0), 2);
});

test('activityBuckets: un fallo no suma como subida ni bajada aunque traiga dirección', () => {
  const buckets = activityBuckets([entry(NOW - 1000, { action: 'failed', direction: 'up' })], NOW);
  assert.equal(buckets[47]!.up, 0);
  assert.equal(buckets[47]!.down, 0);
  assert.equal(buckets[47]!.errors, 1);
});

test('filterLog: por acción, texto y fichero', () => {
  const entries = [
    entry(1, { path: 'a.md', direction: 'up' }),
    entry(2, { path: 'b.md', direction: 'down', action: 'downloaded' }),
    entry(3, { path: 'c.md', action: 'failed', direction: 'none', detail: 'hash_mismatch' }),
    entry(4, { action: 'cycle-end', direction: 'none', detail: '↑3 ↓1' }),
  ];
  assert.deepEqual(filterLog(entries, { filter: 'up' }).map((item) => item.path), ['a.md']);
  assert.deepEqual(filterLog(entries, { filter: 'down' }).map((item) => item.path), ['b.md']);
  assert.deepEqual(filterLog(entries, { filter: 'failed' }).map((item) => item.path), ['c.md']);
  assert.deepEqual(filterLog(entries, { filter: 'cycle' }).map((item) => item.at), [4]);
  assert.deepEqual(filterLog(entries, { filter: 'all', query: 'hash' }).map((item) => item.at), [3]);
  assert.deepEqual(filterLog(entries, { filter: 'all', path: 'a.md' }).map((item) => item.at), [1]);
});

test('logToText: una línea por entrada, la más reciente primero', () => {
  const today = new Date(2026, 9, 7, 14, 3, 21).getTime();
  const text = logToText(
    [entry(today, { action: 'uploaded', path: 'a.md' }), entry(today, { action: 'failed', direction: 'none', path: 'b.md', detail: 'boom' })],
    NOW,
  );
  const lines = text.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /^14:03:21 ⚠ Falló b\.md · boom$/);
  assert.match(lines[1]!, /^14:03:21 ↑ Subido a\.md$/);
});

test('actionLabel y directionMark cubren los casos de la tabla', () => {
  assert.equal(actionLabel('deleted-remote'), 'Borrado en el servidor');
  assert.equal(actionLabel('retry-ok'), 'Recuperado');
  assert.equal(directionMark(entry(1, { direction: 'up' })), '↑');
  assert.equal(directionMark(entry(1, { direction: 'down' })), '↓');
  assert.equal(directionMark(entry(1, { action: 'cycle-start', direction: 'none' })), '⟳');
  assert.equal(directionMark(entry(1, { action: 'failed', direction: 'none' })), '⚠');
});

test('formatClock: hora completa si es hoy y fecha corta si no', () => {
  const today = new Date(2026, 9, 7, 9, 5, 3).getTime();
  const yesterday = new Date(2026, 9, 6, 14, 3, 0).getTime();
  assert.equal(formatClock(today, NOW), '09:05:03');
  assert.equal(formatClock(yesterday, NOW), '6 oct 14:03');
  assert.equal(formatHourMinute(today), '09:05');
});

test('formatRelative y formatBytes', () => {
  assert.equal(formatRelative(NOW - 12_000, NOW), 'hace 12 s');
  assert.equal(formatRelative(NOW - 3 * 60_000, NOW), 'hace 3 min');
  assert.equal(formatRelative(NOW - 2 * 3_600_000, NOW), 'hace 2 h');
  assert.equal(formatRelative(NOW - 25 * 3_600_000, NOW), 'hace 1 d');
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.match(formatBytes(1536), /^1,5 kB$/);
});

test('healthSummary: offline, error, blocked, fallos, syncing, pendientes y en reposo', () => {
  const none = countByKind([]);
  assert.deepEqual(healthSummary(none, 'offline'), { tone: 'offline', title: 'Sin conexión con el servidor', pulsing: false });
  assert.deepEqual(healthSummary(countsWith([file('a.md', 'failed')]), 'error', 'too_large'), {
    tone: 'warning',
    title: 'Error de sincronización · too_large',
    pulsing: false,
  });
  assert.deepEqual(healthSummary(none, 'error'), { tone: 'warning', title: 'Error de sincronización', pulsing: false });
  assert.deepEqual(healthSummary(none, 'blocked'), { tone: 'warning', title: 'Borrados frenados', pulsing: false });
  assert.deepEqual(healthSummary(countsWith([file('a.md', 'failed')]), 'idle'), {
    tone: 'warning',
    title: '1 fichero no se ha podido sincronizar',
    pulsing: false,
  });
  assert.deepEqual(healthSummary(countsWith([file('a.md', 'failed'), file('b.md', 'failed')]), 'idle'), {
    tone: 'warning',
    title: '2 ficheros no se han podido sincronizar',
    pulsing: false,
  });
  assert.deepEqual(healthSummary(countsWith([file('a.md', 'pending')]), 'syncing'), {
    tone: 'active',
    title: 'Sincronizando 1 fichero',
    pulsing: true,
  });
  assert.deepEqual(healthSummary(countsWith([file('a.md', 'pending'), file('b.md', 'pending')]), 'idle'), {
    tone: 'active',
    title: '2 pendientes de subir',
    pulsing: false,
  });
  assert.deepEqual(healthSummary(countsWith([file('a.md', 'pending')]), 'idle'), {
    tone: 'active',
    title: '1 pendiente de subir',
    pulsing: false,
  });
  assert.deepEqual(healthSummary(none, 'idle'), { tone: 'ok', title: 'Todo sincronizado', pulsing: false });
});

test('fileTooltip e isRecent', () => {
  const synced = file('a.md', 'synced', { syncedAt: NOW - 3 * 60_000, version: 4 });
  assert.equal(fileTooltip(synced, NOW), 'a.md · Sincronizado · hace 3 min (versión 4)');
  const failed = file('b.md', 'failed', { detail: 'no se pudo leer', attempts: 2 });
  assert.match(fileTooltip(failed, NOW), /b\.md · Con error · no se pudo leer · 2 intentos/);
  assert.equal(fileTooltip(file('c.md', 'excluded', { detail: 'Datos de este dispositivo' }), NOW), 'c.md · Excluido · Datos de este dispositivo');
  assert.equal(fileTooltip(file('d.md', 'pending'), NOW), 'd.md · Pendiente · sin sincronizar');
  assert.equal(isRecent(file('g.md', 'synced', { syncedAt: NOW - 30_000 }), NOW), true);
  assert.equal(isRecent(synced, NOW), false);
  assert.equal(isRecent(file('f.md', 'pending', { syncedAt: NOW }), NOW), false);
});

test('kindLabel y kindWord: singular con 1 y plural con varios', () => {
  assert.equal(kindLabel('failed', 1), 'con error');
  assert.equal(kindLabel('excluded', 1), 'excluido');
  assert.equal(kindLabel('excluded', 3), 'excluidos');
  assert.equal(kindLabel('synced', 1), 'sincronizado');
  assert.equal(kindLabel('synced', 2), 'sincronizados');
  assert.equal(kindWord('synced'), 'Sincronizado');
});
