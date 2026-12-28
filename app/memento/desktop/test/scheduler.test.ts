import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Occurrence, OccurrenceRef } from '@memento/core';
import type { DueAlarm } from '@memento/core/node';
import { Scheduler } from '../src/host/scheduler.ts';

const NOW = Date.UTC(2026, 0, 15, 9, 0, 0); // 10:00 en Europe/Madrid

function occurrence(start: number, location = ''): Occurrence {
  return {
    key: `c1|h1|`,
    calendarId: 'c1',
    href: 'h1',
    uid: 'u1',
    recurrenceId: null,
    isRecurring: false,
    title: 'Dentista',
    location,
    description: '',
    allDay: false,
    start,
    end: start + 3_600_000,
    timezone: 'UTC',
    status: 'confirmed',
    alarms: [],
    color: '#6650e0',
    readOnly: false,
  };
}

function due(minutesBefore: number, start: number, location = ''): DueAlarm {
  const occ = occurrence(start, location);
  return { key: `${occ.key}|${minutesBefore}`, occurrence: occ, fireAt: start - minutesBefore * 60_000 };
}

interface Harness {
  scheduler: Scheduler;
  fired: Map<string, number>;
  notes: Array<{ title: string; body: string; onClick: () => void }>;
  shown: { count: number };
  opened: OccurrenceRef[];
  persisted: { value: Record<string, number> };
  setNow: (t: number) => void;
  setAlarms: (alarms: DueAlarm[]) => void;
  seenFrom: { last: number };
}

function harness(alarms: DueAlarm[], initialFired = new Map<string, number>()): Harness {
  let now = NOW;
  let current = alarms;
  const fired = initialFired;
  const notes: Harness['notes'] = [];
  const shown = { count: 0 };
  const opened: OccurrenceRef[] = [];
  const persisted = { value: {} as Record<string, number> };
  const seenFrom = { last: 0 };
  const scheduler = new Scheduler({
    notifications: () => true,
    now: () => now,
    timeZone: () => 'Europe/Madrid',
    dueAlarms: (from) => {
      seenFrom.last = from;
      return current.filter((alarm) => alarm.fireAt > from && alarm.fireAt <= now);
    },
    fired,
    persistFired: async () => {
      persisted.value = Object.fromEntries(fired);
    },
    notify: (n) => notes.push(n),
    showWindow: () => {
      shown.count += 1;
    },
    openEvent: (ref) => opened.push(ref),
  });
  return {
    scheduler,
    fired,
    notes,
    shown,
    opened,
    persisted,
    seenFrom,
    setNow: (t) => {
      now = t;
    },
    setAlarms: (next) => {
      current = next;
    },
  };
}

describe('Scheduler', () => {
  it('notifica una alarma vencida con el texto del contrato y no la repite', async (t) => {
    const alarm = due(15, NOW + 15 * 60_000, 'Calle Mayor 3');
    const h = harness([alarm]);
    t.after(() => h.scheduler.stop());

    await h.scheduler.check();
    assert.equal(h.notes.length, 1);
    assert.equal(h.notes[0]!.title, '10:15 · Dentista');
    assert.equal(h.notes[0]!.body, 'En 15 min · Calle Mayor 3');
    h.notes[0]!.onClick();
    assert.equal(h.shown.count, 1);
    assert.deepEqual(h.opened[0], { calendarId: 'c1', href: 'h1', recurrenceId: null });

    await h.scheduler.check();
    assert.equal(h.notes.length, 1);
  });

  it('una alarma ya disparada en una ejecución anterior no se repite (persistida)', async (t) => {
    const alarm = due(15, NOW + 15 * 60_000);
    const first = harness([alarm]);
    t.after(() => first.scheduler.stop());
    await first.scheduler.check();
    assert.equal(first.notes.length, 1);

    const fired = new Map(Object.entries(first.persisted.value));
    const second = harness([alarm], fired);
    t.after(() => second.scheduler.stop());
    await second.scheduler.check();
    assert.equal(second.notes.length, 0);
  });

  it('con la alarma en el instante actual el cuerpo es «Ahora»', async (t) => {
    const h = harness([due(0, NOW)]);
    t.after(() => h.scheduler.stop());
    await h.scheduler.check();
    assert.equal(h.notes[0]!.body, 'Ahora');
  });

  it('si el reloj salta más de 10 min solo mira la última ventana', async (t) => {
    const h = harness([]);
    t.after(() => h.scheduler.stop());
    await h.scheduler.check();
    const later = NOW + 20 * 60_000;
    h.setNow(later);
    await h.scheduler.check();
    assert.equal(h.seenFrom.last, later - 10 * 60_000);
  });

  it('con las notificaciones apagadas no notifica', async (t) => {
    const h = harness([due(15, NOW + 15 * 60_000)]);
    t.after(() => h.scheduler.stop());
    const quiet = new Scheduler({
      notifications: () => false,
      now: () => NOW,
      timeZone: () => 'Europe/Madrid',
      dueAlarms: () => [due(15, NOW + 15 * 60_000)],
      fired: new Map(),
      persistFired: async () => {},
      notify: (n) => h.notes.push(n),
      showWindow: () => {},
      openEvent: () => {},
    });
    const original = h.notes.length;
    await quiet.check();
    assert.equal(h.notes.length, original);
  });
});
