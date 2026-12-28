import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENT_CHANNELS,
  INVOKE_CHANNELS,
  asCalendarPatch,
  asCalDavCredentials,
  asCommand,
  asDiscoveredCalendars,
  asEditMode,
  asEventDraft,
  asOccurrenceRef,
  asSettingsPatch,
  asString,
  asTimeRange,
  errorResult,
  invalid,
  okResult,
  validateInvokeArgs,
} from '../src/ipc.ts';

describe('canales', () => {
  it('incluye la API pública y los eventos', () => {
    assert.ok(INVOKE_CHANNELS.includes('getSnapshot'));
    assert.ok(INVOKE_CHANNELS.includes('addCalDavCalendars'));
    assert.ok(INVOKE_CHANNELS.includes('exportIcs'));
    assert.deepEqual([...EVENT_CHANNELS], ['snapshot', 'command', 'maximized']);
  });
});

describe('validación de argumentos', () => {
  it('usa el mensaje «Petición no válida: <campo>.»', () => {
    assert.throws(() => invalid('range'), /^Error: Petición no válida: range\.$/);
  });

  it('asString exige texto', () => {
    assert.equal(asString('hola', 'x'), 'hola');
    assert.throws(() => asString(3, 'x'), /Petición no válida: x\./);
  });

  it('asTimeRange exige números en start y end', () => {
    assert.deepEqual(asTimeRange({ start: 1, end: 2 }, 'range'), { start: 1, end: 2 });
    assert.throws(() => asTimeRange({ start: 1 }, 'range'), /range\.end/);
    assert.throws(() => asTimeRange(null, 'range'), /range\./);
  });

  it('asOccurrenceRef admite recurrenceId null', () => {
    const ref = { calendarId: 'c', href: 'h', recurrenceId: null };
    assert.deepEqual(asOccurrenceRef(ref, 'ref'), ref);
    assert.throws(() => asOccurrenceRef({ calendarId: 'c', href: 'h', recurrenceId: 2 }, 'ref'), /ref\.recurrenceId/);
  });

  it('asEditMode solo admite los tres modos', () => {
    assert.equal(asEditMode('following', 'mode'), 'following');
    assert.throws(() => asEditMode('otro', 'mode'), /mode/);
  });

  it('asEventDraft valida los campos obligatorios', () => {
    const draft = {
      calendarId: 'c',
      title: 'Cita',
      allDay: false,
      start: 1,
      end: 2,
      timezone: 'UTC',
      location: '',
      description: '',
      status: 'confirmed',
      alarms: [{ minutesBefore: 10 }],
      recurrence: null,
    };
    assert.deepEqual(asEventDraft(draft, 'draft'), draft);
    assert.throws(() => asEventDraft({ ...draft, status: 'raro' }, 'draft'), /draft\.status/);
  });

  it('asEventDraft valida bySetPos como el resto de RecurrenceRule', () => {
    const draft = {
      calendarId: 'c',
      title: 'Cita',
      allDay: false,
      start: 1,
      end: 2,
      timezone: 'UTC',
      location: '',
      description: '',
      status: 'confirmed',
      alarms: [],
      recurrence: {
        freq: 'MONTHLY',
        interval: 1,
        byDay: [],
        byMonthDay: null,
        bySetPos: { pos: 2, day: 'TU' },
        until: null,
        count: null,
        raw: null,
      },
    };
    assert.equal(asEventDraft(draft, 'draft').recurrence?.bySetPos?.day, 'TU');
    assert.throws(
      () => asEventDraft({ ...draft, recurrence: { ...draft.recurrence, bySetPos: { pos: 2, day: 'XX' } } }, 'draft'),
      /draft\.recurrence\.bySetPos\.day/,
    );
    assert.throws(
      () => asEventDraft({ ...draft, recurrence: { ...draft.recurrence, bySetPos: { pos: 'dos', day: 'TU' } } }, 'draft'),
      /draft\.recurrence\.bySetPos\.pos/,
    );
  });

  it('asSettingsPatch valida cada campo y su tipo o rango', () => {
    assert.deepEqual(asSettingsPatch({ syncIntervalMinutes: 10, skin: 'Sepia' }, 's'), {
      syncIntervalMinutes: 10,
      skin: 'Sepia',
    });
    assert.throws(() => asSettingsPatch({ syncIntervalMinutes: 999 }, 's'), /s\.syncIntervalMinutes/);
    assert.throws(() => asSettingsPatch({ syncIntervalMinutes: 0 }, 's'), /s\.syncIntervalMinutes/);
    assert.throws(() => asSettingsPatch({ syncIntervalMinutes: 1.5 }, 's'), /s\.syncIntervalMinutes/);
    assert.throws(() => asSettingsPatch({ defaultView: 'año' }, 's'), /s\.defaultView/);
    assert.throws(() => asSettingsPatch({ zoom: 500 }, 's'), /s\.zoom/);
    assert.throws(() => asSettingsPatch({ defaultAlarmMinutes: 20_000 }, 's'), /s\.defaultAlarmMinutes/);
    assert.throws(() => asSettingsPatch({ notifications: 'sí' }, 's'), /s\.notifications/);
    assert.deepEqual(asSettingsPatch({ skin: null, themesDir: null, defaultAlarmMinutes: null }, 's'), {
      skin: null,
      themesDir: null,
      defaultAlarmMinutes: null,
    });
  });

  it('asCalDavCredentials exige usuario y contraseña', () => {
    assert.deepEqual(asCalDavCredentials({ username: 'a', password: 'b' }, 'c'), { username: 'a', password: 'b' });
    assert.throws(() => asCalDavCredentials({ username: 'a' }, 'c'), /c\.password/);
  });

  it('asDiscoveredCalendars valida la forma de cada calendario', () => {
    const list = [{ url: 'https://x/', name: 'X', color: '#000000', readOnly: false, group: 'mine' }];
    assert.deepEqual(asDiscoveredCalendars(list, 'cals'), list);
    const bad = { url: 'https://x/', name: 'X', color: '#000000', readOnly: false, group: 'otro' };
    assert.throws(() => asDiscoveredCalendars([bad], 'cals'), /cals\.group/);
  });

  it('asCalendarPatch acepta solo los campos presentes', () => {
    assert.deepEqual(asCalendarPatch({ color: '#112233' }, 'patch'), { color: '#112233' });
    assert.deepEqual(asCalendarPatch({ highlighted: true }, 'patch'), { highlighted: true });
    assert.throws(() => asCalendarPatch({ hidden: 'sí' }, 'patch'), /patch\.hidden/);
    assert.throws(() => asCalendarPatch({ highlighted: 'sí' }, 'patch'), /patch\.highlighted/);
  });

  it('el color exige #rrggbb exacto', () => {
    assert.throws(() => asCalendarPatch({ color: 'azul' }, 'patch'), /patch\.color/);
    assert.throws(() => asCalendarPatch({ color: '#12345' }, 'patch'), /patch\.color/);
    assert.throws(
      () => asDiscoveredCalendars([{ url: 'u', name: 'n', color: '#12345678', readOnly: false, group: 'mine' }], 'cals'),
      /cals\.color/,
    );
  });
});

describe('validación por canal', () => {
  it('acepta los argumentos válidos de cada canal', () => {
    assert.deepEqual(validateInvokeArgs('getSnapshot', []), []);
    assert.deepEqual(validateInvokeArgs('getOccurrences', [{ start: 1, end: 2 }]), [{ start: 1, end: 2 }]);
    assert.deepEqual(validateInvokeArgs('search', ['cita']), ['cita']);
    assert.deepEqual(validateInvokeArgs('importIcs', ['c1', null]), ['c1', null]);
  });

  it('rechaza un argumento inválido nombrando el campo', () => {
    assert.throws(() => validateInvokeArgs('search', [3]), /Petición no válida: query\./);
    assert.throws(() => validateInvokeArgs('getDraft', [null]), /Petición no válida: ref\./);
    assert.throws(() => validateInvokeArgs('updateCalendar', ['c1', { hidden: 'sí' }]), /patch\.hidden/);
  });

  it('asCommand admite add-calendar', () => {
    assert.equal(asCommand('add-calendar', 'command'), 'add-calendar');
    assert.throws(() => asCommand('otra-cosa', 'command'), /Petición no válida: command\./);
  });

  it('valida las entradas compuestas de CalDAV', () => {
    const discover = { username: 'ana', password: 'secreta', urls: ['https://x/'] };
    assert.deepEqual(validateInvokeArgs('discoverCalDav', [discover]), [discover]);
    const add = {
      username: 'ana',
      password: 'secreta',
      calendars: [{ url: 'https://x/', name: 'X', color: '#000000', readOnly: false, group: 'mine' }],
    };
    assert.deepEqual(validateInvokeArgs('addCalDavCalendars', [add]), [add]);
    assert.throws(
      () => validateInvokeArgs('discoverCalDav', [{ username: 'ana', password: 'x', urls: [1] }]),
      /input\.urls/,
    );
  });

  it('valida el modo al editar en serie', () => {
    const ref = { calendarId: 'c', href: 'h', recurrenceId: null };
    const draft = {
      calendarId: 'c',
      title: 'Cita',
      allDay: false,
      start: 1,
      end: 2,
      timezone: 'UTC',
      location: '',
      description: '',
      status: 'confirmed',
      alarms: [],
      recurrence: null,
    };
    assert.throws(() => validateInvokeArgs('updateEvent', [ref, draft, 'otro']), /mode/);
  });
});

describe('resultado de IPC', () => {
  it('envuelve el éxito y el fallo', () => {
    assert.deepEqual(okResult(7), { ok: true, value: 7 });
    assert.deepEqual(errorResult(new Error('boom')), { ok: false, error: { message: 'boom' } });
    assert.deepEqual(errorResult('texto'), { ok: false, error: { message: 'texto' } });
  });
});
