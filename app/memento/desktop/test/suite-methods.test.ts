// Pruebas de los métodos nuevos de AppModule en Memento: search, openResult, openTarget,
// importTarget (parte del diálogo) y seedDemo, sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { addDays, startOfDay, systemTimeZone } from '@memento/core';
import type { Occurrence } from '@memento/core';
import { createMementoModule, createMementoModuleWith } from '../src/module.ts';
import type { IpcMainLike } from '../src/module-ipc.ts';
import type { ModuleRuntime } from '../src/module-electron.ts';
import { SettingsStore } from '../src/host/settings-store.ts';
import type { AppContext } from '../src/suite-contract.ts';
import { language, setLanguage } from '../src/i18n/index.ts';
import { fakeCrypto, flush } from './support.ts';

const SEED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);

async function tempDataDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'memento-suite-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

function makeContext(dataDir: string, webContents: () => unknown): AppContext {
  return {
    dataDir,
    assetsDir: dataDir,
    embedded: true,
    session: {} as AppContext['session'],
    webContents: webContents as AppContext['webContents'],
    window: () => null,
    windowAction: () => {},
    showApp: () => {},
    setStatus: () => {},
    setLoginItem: () => {},
  };
}

type IpcListener = (event: { sender: unknown }, ...args: unknown[]) => unknown;
type IpcEventListener = (event: { sender: unknown }, ...args: unknown[]) => void;

interface FakeIpcMain {
  ipcMain: IpcMainLike;
  handlers: Map<string, IpcListener>;
  listeners: Map<string, IpcEventListener[]>;
}

function makeIpcMain(): FakeIpcMain {
  const handlers = new Map<string, IpcListener>();
  const listeners = new Map<string, IpcEventListener[]>();
  const ipcMain: IpcMainLike = {
    handle: (channel, listener) => {
      if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
      handlers.set(channel, listener);
    },
    on: (channel, listener) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener);
      listeners.set(channel, list);
    },
    removeHandler: (channel) => {
      handlers.delete(channel);
    },
    removeListener: (channel, listener) => {
      const list = listeners.get(channel);
      if (list !== undefined) listeners.set(channel, list.filter((item) => item !== listener));
    },
  };
  return { ipcMain, handlers, listeners };
}

interface VistaFalsa {
  nombre: string;
  send(channel: string, payload: unknown): void;
}

function makeVista(sent: Array<{ channel: string; payload: unknown }>): VistaFalsa {
  return {
    nombre: 'vista de Memento',
    send: (channel, payload) => {
      sent.push({ channel, payload });
    },
  };
}

function makeRuntime(
  ipcMain: IpcMainLike,
  overrides: Partial<ModuleRuntime> = {},
): ModuleRuntime {
  return {
    ipcMain,
    http: async () => ({ status: 200, headers: {}, body: '' }),
    crypto: fakeCrypto,
    notify: () => {},
    openExternal: async () => {},
    pickOpenIcs: async () => null,
    pickSaveIcs: async () => null,
    onThemeUpdated: () => () => {},
    now: () => SEED_NOW,
    timeZone: () => systemTimeZone(),
    random: (bytes) => new Uint8Array(bytes),
    ...overrides,
  };
}

const WAIT_MS = 5_000;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(predicate: () => boolean): Promise<void> {
  const limit = Date.now() + WAIT_MS;
  while (Date.now() < limit) {
    if (predicate()) return;
    await pause(5);
  }
  assert.fail('La condición no se cumplió a tiempo');
}

function icsWith(events: Array<{ uid: string; title: string; start: string; end: string }>): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Memento//pruebas//EN'];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      'DTSTAMP:20260101T000000Z',
      `DTSTART:${event.start}`,
      `DTEND:${event.end}`,
      `SUMMARY:${event.title}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

async function startSeeded(
  t: TestContext,
  options: { now?: number; http?: ModuleRuntime['http'] } = {},
): Promise<{
  dir: string;
  module: ReturnType<typeof createMementoModuleWith>;
  handlers: Map<string, IpcListener>;
  vista: VistaFalsa;
  sent: Array<{ channel: string; payload: unknown }>;
}> {
  const dir = await tempDataDir(t);
  const { ipcMain, handlers } = makeIpcMain();
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const vista = makeVista(sent);
  const runtime = makeRuntime(ipcMain, {
    now: () => options.now ?? SEED_NOW,
    ...(options.http === undefined ? {} : { http: options.http }),
  });
  const context = makeContext(dir, () => vista);
  const module = createMementoModuleWith(async () => runtime);
  t.after(() => module.stop());
  await module.seedDemo!(dir, SEED_NOW);
  await module.start(context);
  return { dir, module, handlers, vista, sent };
}

test('search busca en el host, respeta el límite y detalla fecha y calendario', async (t) => {
  const { module } = await startSeeded(t);

  const found = await module.search!('reunion', 8);
  assert.ok(found.length >= 1);
  assert.equal(found[0]?.title, 'Reunión de equipo');
  assert.match(found[0]!.detail, /Trabajo/);
  assert.match(found[0]!.detail, /2026/);

  assert.equal((await module.search!('reunion', 1)).length, 1);
  assert.deepEqual(await module.search!('', 8), []);
  assert.deepEqual(await module.search!('reunion', 0), []);
});

test('openResult envía open-event y un evento borrado no lanza', async (t) => {
  const { module, handlers, vista, sent } = await startSeeded(t);
  const found = await module.search!('dentista', 8);
  assert.equal(found.length, 1);
  const ref = JSON.parse(found[0]!.id) as { calendarId: string; href: string; recurrenceId: string | null };

  await module.openResult!(found[0]!.id);
  const command = sent.filter((item) => item.channel === 'memento:command').at(-1)?.payload;
  assert.deepEqual(command, { type: 'open-event', ref });

  const remove = handlers.get('memento:deleteEvent');
  assert.ok(remove !== undefined);
  const removed = await remove({ sender: vista }, ref, 'all');
  assert.equal((removed as { ok: boolean }).ok, true);

  await module.openResult!(found[0]!.id);
  const afterDelete = sent.filter((item) => item.channel === 'memento:command').at(-1)?.payload;
  assert.deepEqual(afterDelete, { type: 'open-event', ref });
});

test('openTarget espera a la interfaz, enseña los eventos con duplicados señalados y no guarda nada', async (t) => {
  const { dir, module, handlers, vista, sent } = await startSeeded(t);
  const file = join(dir, 'entrada.ics');
  await writeFile(
    file,
    icsWith([
      { uid: 'demo-personal-1@example.com', title: 'Dentista repetido', start: '20300110T100000Z', end: '20300110T110000Z' },
      { uid: 'nuevo-2030@example.com', title: 'Evento nuevo', start: '20300111T100000Z', end: '20300111T110000Z' },
    ]),
    'utf8',
  );
  // Solo los eventos: la sincronización de fondo puede cambiar `syncedAt` mientras tanto.
  const savedEvents = async (): Promise<unknown> =>
    (JSON.parse(await readFile(join(dir, 'cache', 'demo-personal.json'), 'utf8')) as { resources: unknown }).resources;
  const before = await savedEvents();

  const pending = module.openTarget!(file);
  await flush(10);
  const isOpenTarget = (item: { channel: string; payload: unknown }) =>
    item.channel === 'memento:command' && (item.payload as { type?: string }).type === 'open-target';
  assert.equal(sent.some(isOpenTarget), false);

  const ready = handlers.get('memento:rendererReady');
  const done = handlers.get('memento:openTargetDone');
  assert.ok(ready !== undefined && done !== undefined);
  await ready({ sender: vista });
  await waitUntil(() => sent.some(isOpenTarget));

  const payload = sent.find(isOpenTarget)?.payload as {
    type: string;
    preview: { path: string; filename: string; events: Array<{ uid: string; title: string; duplicate: boolean }> };
  };
  assert.equal(payload.type, 'open-target');
  assert.equal(payload.preview.path, file);
  assert.equal(payload.preview.filename, 'entrada.ics');
  assert.deepEqual(
    payload.preview.events.map((event) => ({ uid: event.uid, title: event.title, duplicate: event.duplicate })),
    [
      { uid: 'demo-personal-1@example.com', title: 'Dentista repetido', duplicate: true },
      { uid: 'nuevo-2030@example.com', title: 'Evento nuevo', duplicate: false },
    ],
  );
  assert.deepEqual(await savedEvents(), before);

  await done({ sender: vista });
  await pending;
});

test('openTarget: dos .ics seguidos se enseñan uno tras otro', async (t) => {
  const { dir, module, handlers, vista, sent } = await startSeeded(t);
  const first = join(dir, 'primero.ics');
  const second = join(dir, 'segundo.ics');
  await writeFile(first, icsWith([{ uid: 'uno@example.com', title: 'Uno', start: '20300110T100000Z', end: '20300110T110000Z' }]), 'utf8');
  await writeFile(second, icsWith([{ uid: 'dos@example.com', title: 'Dos', start: '20300111T100000Z', end: '20300111T110000Z' }]), 'utf8');

  const p1 = module.openTarget!(first);
  const p2 = module.openTarget!(second);
  const ready = handlers.get('memento:rendererReady')!;
  const done = handlers.get('memento:openTargetDone')!;
  await ready({ sender: vista });

  const previews = () => sent
    .filter((item) => item.channel === 'memento:command' && (item.payload as { type?: string }).type === 'open-target')
    .map((item) => (item.payload as { preview: { filename: string } }).preview.filename);

  await waitUntil(() => previews().length === 1);
  assert.deepEqual(previews(), ['primero.ics']);
  await done({ sender: vista });
  await waitUntil(() => previews().length === 2);
  assert.deepEqual(previews(), ['primero.ics', 'segundo.ics']);
  await done({ sender: vista });
  await Promise.all([p1, p2]);
});

test('openTarget rechaza con mensaje claro fichero roto, sin eventos, grande o inexistente', async (t) => {
  const { dir, module } = await startSeeded(t);
  const broken = join(dir, 'roto.ics');
  await writeFile(broken, 'esto no es un calendario', 'utf8');
  await assert.rejects(module.openTarget!(broken), /roto\.ics» no es un calendario válido/);

  const empty = join(dir, 'vacio.ics');
  await writeFile(empty, 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', 'utf8');
  await assert.rejects(module.openTarget!(empty), /vacio\.ics» no contiene eventos/);

  const big = join(dir, 'grande.ics');
  await writeFile(big, 'x'.repeat(5 * 1024 * 1024 + 1), 'utf8');
  await assert.rejects(module.openTarget!(big), /grande\.ics» supera el límite de 5 MB/);

  await assert.rejects(module.openTarget!(join(dir, 'no-existe.ics')), /No se encontró el fichero «no-existe\.ics»/);
});

test('importTarget omite los UIDs duplicados indicados y los que ya existen', async (t) => {
  const { dir, handlers, vista } = await startSeeded(t);
  const file = join(dir, 'importar.ics');
  await writeFile(
    file,
    icsWith([
      { uid: 'demo-personal-1@example.com', title: 'Dentista repetido', start: '20300110T100000Z', end: '20300110T110000Z' },
      { uid: 'nuevo-2030@example.com', title: 'Evento nuevo', start: '20300111T100000Z', end: '20300111T110000Z' },
    ]),
    'utf8',
  );
  const workFile = join(dir, 'cache', 'demo-work.json');
  const before = JSON.parse(await readFile(workFile, 'utf8')) as { resources: Record<string, { ics: string }> };
  const importTarget = handlers.get('memento:importTarget');
  assert.ok(importTarget !== undefined);
  const result = await importTarget(
    { sender: vista },
    'demo-work',
    file,
    ['demo-personal-1@example.com'],
  );
  assert.deepEqual(result, { ok: true, value: 1 });
  const after = JSON.parse(await readFile(workFile, 'utf8')) as { resources: Record<string, { ics: string }> };
  assert.equal(Object.keys(after.resources).length, Object.keys(before.resources).length + 1);
  assert.ok(Object.values(after.resources).some((res) => /nuevo-2030@example\.com/.test(res.ics)));
  assert.equal(Object.values(after.resources).some((res) => /demo-personal-1@example\.com/.test(res.ics)), false);
});

test('seedDemo: dos calendarios locales, tres semanas, repetida y de todo el día; determinista e idioma', async (t) => {
  const now = Date.UTC(2026, 0, 15, 9, 0, 0);
  const dirA = await tempDataDir(t);
  const dirB = await tempDataDir(t);
  const dirEn = await tempDataDir(t);

  const module = createMementoModule();
  assert.ok(module.seedDemo !== undefined);

  await module.seedDemo!(dirA, now);
  await module.seedDemo!(dirB, now + 3_600_000);

  const dataA = await new SettingsStore(join(dirA, 'settings.json')).load();
  assert.equal(dataA.calendars.length, 2);
  assert.ok(dataA.calendars.every((calendar) => calendar.accountId === null && !calendar.readOnly));
  assert.equal(dataA.accounts.length, 0);
  assert.deepEqual(dataA.calendars.map((calendar) => calendar.name).sort(), ['Casa', 'Trabajo']);
  assert.equal(dataA.settings.startWithWindows, false);

  const cacheA = await readFile(join(dirA, 'cache', 'demo-personal.json'), 'utf8');
  const cacheB = await readFile(join(dirB, 'cache', 'demo-personal.json'), 'utf8');
  const workA = await readFile(join(dirA, 'cache', 'demo-work.json'), 'utf8');
  const workB = await readFile(join(dirB, 'cache', 'demo-work.json'), 'utf8');
  const settingsA = await readFile(join(dirA, 'settings.json'), 'utf8');
  const settingsB = await readFile(join(dirB, 'settings.json'), 'utf8');
  assert.equal(cacheA, cacheB);
  assert.equal(workA, workB);
  assert.equal(settingsA, settingsB);
  assert.equal(await readFile(join(dirA, 'settings.json'), 'utf8'), settingsA);

  const cache = JSON.parse(cacheA) as { resources: Record<string, { ics: string }> };
  const work = JSON.parse(workA) as { resources: Record<string, { ics: string }> };
  const allIcs = [...Object.values(cache.resources), ...Object.values(work.resources)].map((res) => res.ics);
  assert.equal(allIcs.length, 9);
  assert.equal(allIcs.filter((ics) => ics.includes('RRULE:FREQ=WEEKLY')).length, 1);
  assert.equal(allIcs.filter((ics) => ics.includes('DTSTART;VALUE=DATE')).length, 1);
  assert.ok(Object.values(cache.resources).some((res) => res.ics.includes('ana.perez@example.com')) ||
    Object.values(work.resources).some((res) => res.ics.includes('direccion@example.com')));
  assert.ok(settingsA.includes('Casa'));

  const previous = language();
  try {
    setLanguage('en');
    await module.seedDemo!(dirEn, now);
  } finally {
    setLanguage(previous);
  }
  const dataEn = await new SettingsStore(join(dirEn, 'settings.json')).load();
  assert.deepEqual(dataEn.calendars.map((calendar) => calendar.name).sort(), ['Home', 'Work']);
  const cacheEn = await readFile(join(dirEn, 'cache', 'demo-work.json'), 'utf8');
  assert.match(cacheEn, /Team meeting/);
});

test('seedDemo: arrancar y editar sin red con los calendarios locales', async (t) => {
  const dir = await tempDataDir(t);
  const module = createMementoModule();
  await module.seedDemo!(dir, SEED_NOW);

  const { ipcMain, handlers } = makeIpcMain();
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const vista = makeVista(sent);
  let httpCalls = 0;
  const runtime = makeRuntime(ipcMain, {
    http: async () => {
      httpCalls += 1;
      throw new Error('No se debe salir a la red');
    },
  });
  const started = createMementoModuleWith(async () => runtime);
  t.after(() => started.stop());
  await started.start(makeContext(dir, () => vista));

  const getSnapshot = handlers.get('memento:getSnapshot');
  const createEvent = handlers.get('memento:createEvent');
  const getOccurrences = handlers.get('memento:getOccurrences');
  assert.ok(getSnapshot !== undefined && createEvent !== undefined && getOccurrences !== undefined);

  const snapshotOf = async () => {
    const result = await getSnapshot({ sender: vista }) as {
      ok: boolean;
      value: { calendars: Array<{ id: string }>; sync: { state: string; pending: number; errors: unknown[] } };
    };
    assert.equal(result.ok, true);
    return result.value;
  };
  let snapshot = await snapshotOf();
  const limit = Date.now() + WAIT_MS;
  while (Date.now() < limit && (snapshot.sync.state === 'syncing' || snapshot.sync.pending > 0)) {
    await pause(5);
    snapshot = await snapshotOf();
  }
  assert.equal(snapshot.calendars.length, 2);
  assert.equal(snapshot.sync.state, 'idle');
  assert.deepEqual(snapshot.sync.errors, []);
  assert.equal(httpCalls, 0);

  const tz = systemTimeZone();
  const day = startOfDay(SEED_NOW, tz);
  const list = await getOccurrences({ sender: vista }, { start: day, end: addDays(day, 21, tz) });
  const occurrences = (list as { ok: boolean; value: Occurrence[] }).value;
  assert.ok(occurrences.length >= 9);
  assert.ok(occurrences.some((occurrence) => occurrence.allDay));
  assert.ok(occurrences.some((occurrence) => occurrence.isRecurring));

  const calId = snapshot.calendars[0]!.id;
  const start = Date.UTC(2030, 0, 10, 9, 0, 0);
  const created = await createEvent(
    { sender: vista },
    {
      calendarId: calId,
      title: 'Creado en local',
      allDay: false,
      start,
      end: start + 3_600_000,
      timezone: tz,
      location: '',
      description: '',
      status: 'confirmed',
      alarms: [],
      recurrence: null,
    },
  );
  assert.equal((created as { ok: boolean }).ok, true);
  let snapshotAfter = await snapshotOf();
  let after = await getOccurrences({ sender: vista }, { start: start - 86_400_000, end: start + 86_400_000 });
  const savedBy = Date.now() + WAIT_MS;
  while (Date.now() < savedBy) {
    const found = (after as { value: Occurrence[] }).value.some((occurrence) => occurrence.title === 'Creado en local');
    if (found && snapshotAfter.sync.pending === 0 && snapshotAfter.sync.state !== 'syncing') break;
    await pause(5);
    snapshotAfter = await snapshotOf();
    after = await getOccurrences({ sender: vista }, { start: start - 86_400_000, end: start + 86_400_000 });
  }
  assert.equal((after as { ok: boolean }).ok, true);
  assert.ok((after as { value: Occurrence[] }).value.some((occurrence) => occurrence.title === 'Creado en local'));
  assert.equal(snapshotAfter.sync.pending, 0);
  assert.deepEqual(snapshotAfter.sync.errors, []);
  assert.equal(httpCalls, 0);
});

test('la copia incluye la carpeta de temas, la sigue si se mueve y se niega con ajustes ilegibles', async (t) => {
  const dir = await tempDataDir(t);
  const file = join(dir, 'settings.json');
  const store = new SettingsStore(file);
  const module = createMementoModule();
  assert.deepEqual(await module.backupFolders!(dir), []);

  const data = await store.load();
  await store.save({ ...data, settings: { ...data.settings, themesDir: join(dir, 'temas') } });
  assert.deepEqual(await module.backupFolders!(dir), [join(dir, 'temas')]);
  await module.relocateFolders!(dir, [{ from: join(dir, 'temas'), to: join(dir, 'otros') }]);
  assert.deepEqual(await module.backupFolders!(dir), [join(dir, 'otros')]);

  await writeFile(file, '{roto', 'utf8');
  await assert.rejects(module.backupFolders!(dir), /la copia no se ha hecho/);
});
