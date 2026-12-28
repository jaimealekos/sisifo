import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  systemTimeZone,
  zonedParts,
  zonedToUtc,
  startOfDay,
  addDays,
  addMonths,
  startOfWeek,
  startOfMonth,
  dayKey,
  fromDayKey,
  isValidTimeZone,
  isoWeek,
} from '../src/time.ts';

const MADRID = 'Europe/Madrid';
const NEW_YORK = 'America/New_York';
const UNKNOWN = 'Marte/Olimpo';

const missingZone = (err: unknown): boolean =>
  err instanceof RangeError && err.message === `Zona horaria desconocida: "${UNKNOWN}".`;

describe('zonedParts', () => {
  it('devuelve las partes locales en Madrid y numera lunes=1 … domingo=7', () => {
    // lunes 2026-01-05 12:00 Madrid (CET, UTC+1) = 11:00Z
    const p = zonedParts(Date.UTC(2026, 0, 5, 11, 0), MADRID);
    assert.deepEqual(p, { year: 2026, month: 1, day: 5, hour: 12, minute: 0, second: 0, weekday: 1 });
    // domingo 2026-01-11 12:00 Madrid = 11:00Z
    assert.equal(zonedParts(Date.UTC(2026, 0, 11, 11, 0), MADRID).weekday, 7);
  });

  it('rechaza zonas horarias desconocidas', () => {
    assert.throws(() => zonedParts(0, UNKNOWN), missingZone);
  });
});

describe('zonedToUtc', () => {
  it('en la hora repetida del cambio a invierno elige la primera ocurrencia', () => {
    // 2026-10-25 02:30 Madrid ocurre dos veces; la primera es CEST (UTC+2) = 00:30Z.
    assert.equal(
      zonedToUtc({ year: 2026, month: 10, day: 25, hour: 2, minute: 30 }, MADRID),
      Date.UTC(2026, 9, 25, 0, 30),
    );
  });

  it('en la hora inexistente del cambio a verano desplaza hacia delante', () => {
    // 2026-03-29 02:30 no existe; se resuelve a 03:30 CEST (UTC+2) = 01:30Z.
    const resolved = zonedToUtc({ year: 2026, month: 3, day: 29, hour: 2, minute: 30 }, MADRID);
    assert.equal(resolved, Date.UTC(2026, 2, 29, 1, 30));
    const p = zonedParts(resolved, MADRID);
    assert.deepEqual([p.hour, p.minute], [3, 30]);
  });

  it('usa 00:00:00 por defecto', () => {
    // medianoche del 16 de julio en Madrid (CEST, UTC+2) = 22:00Z del día 15.
    assert.equal(zonedToUtc({ year: 2026, month: 7, day: 16 }, MADRID), Date.UTC(2026, 6, 15, 22, 0));
  });

  it('en Nueva York elige la primera 01:30 repetida (1-nov-2026)', () => {
    // 2026-11-01 01:30 ocurre dos veces; la primera es EDT (UTC-4) = 05:30Z.
    assert.equal(
      zonedToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, NEW_YORK),
      Date.UTC(2026, 10, 1, 5, 30),
    );
  });

  it('en Nueva York desplaza la 02:30 inexistente (8-mar-2026)', () => {
    // 2026-03-08 02:30 no existe; se resuelve a 03:30 EDT (UTC-4) = 07:30Z.
    const resolved = zonedToUtc({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, NEW_YORK);
    assert.equal(resolved, Date.UTC(2026, 2, 8, 7, 30));
    const p = zonedParts(resolved, NEW_YORK);
    assert.deepEqual([p.hour, p.minute], [3, 30]);
  });

  it('rechaza zonas horarias desconocidas', () => {
    assert.throws(() => zonedToUtc({ year: 2026, month: 1, day: 1 }, UNKNOWN), missingZone);
  });
});

describe('startOfDay y startOfMonth', () => {
  it('startOfDay da la medianoche local', () => {
    const t = Date.UTC(2026, 6, 15, 22, 30); // 2026-07-16 00:30 Madrid
    assert.equal(startOfDay(t, MADRID), Date.UTC(2026, 6, 15, 22, 0));
    assert.deepEqual(zonedParts(startOfDay(t, MADRID), MADRID), {
      year: 2026, month: 7, day: 16, hour: 0, minute: 0, second: 0, weekday: 4,
    });
  });

  it('startOfMonth da el día 1 a medianoche', () => {
    const p = zonedParts(startOfMonth(Date.UTC(2026, 2, 15, 10, 0), MADRID), MADRID);
    assert.deepEqual([p.year, p.month, p.day, p.hour], [2026, 3, 1, 0]);
  });

  it('rechazan zonas horarias desconocidas', () => {
    assert.throws(() => startOfDay(0, UNKNOWN), missingZone);
    assert.throws(() => startOfMonth(0, UNKNOWN), missingZone);
  });
});

describe('addDays', () => {
  it('conserva la hora local aunque cambie el horario de verano', () => {
    const base = Date.UTC(2026, 2, 28, 9, 0); // 2026-03-28 10:00 Madrid (CET)
    const result = addDays(base, 1, MADRID);
    assert.equal(result, Date.UTC(2026, 2, 29, 8, 0)); // 10:00 CEST
    assert.equal(result - base, 23 * 3_600_000); // 23 h reales
    const p = zonedParts(result, MADRID);
    assert.deepEqual([p.year, p.month, p.day, p.hour], [2026, 3, 29, 10]);
  });

  it('admite desplazamientos negativos y cruces de mes', () => {
    const t = Date.UTC(2026, 0, 1, 11, 0); // 2026-01-01 12:00 Madrid
    const p = zonedParts(addDays(t, -1, MADRID), MADRID);
    assert.deepEqual([p.year, p.month, p.day, p.hour], [2025, 12, 31, 12]);
  });

  it('rechaza zonas horarias desconocidas', () => {
    assert.throws(() => addDays(0, 1, UNKNOWN), missingZone);
  });
});

describe('addMonths', () => {
  it('recorta al último día del mes (febrero no bisiesto y bisiesto)', () => {
    const jan2027 = Date.UTC(2027, 0, 31, 11, 0); // 31 ene 2027 12:00 Madrid
    assert.deepEqual(zonedParts(addMonths(jan2027, 1, MADRID), MADRID), {
      year: 2027, month: 2, day: 28, hour: 12, minute: 0, second: 0, weekday: 7,
    });
    const jan2028 = Date.UTC(2028, 0, 31, 11, 0);
    assert.deepEqual(zonedParts(addMonths(jan2028, 1, MADRID), MADRID), {
      year: 2028, month: 2, day: 29, hour: 12, minute: 0, second: 0, weekday: 2,
    });
  });

  it('cruza el fin de año en ambos sentidos', () => {
    const dec = Date.UTC(2026, 11, 15, 11, 0); // 2026-12-15 12:00 Madrid
    let p = zonedParts(addMonths(dec, 1, MADRID), MADRID);
    assert.deepEqual([p.year, p.month, p.day, p.hour], [2027, 1, 15, 12]);
    p = zonedParts(addMonths(Date.UTC(2026, 0, 15, 11, 0), -1, MADRID), MADRID);
    assert.deepEqual([p.year, p.month, p.day, p.hour], [2025, 12, 15, 12]);
  });

  it('cruza el cambio a verano conservando la hora local', () => {
    const base = Date.UTC(2026, 2, 15, 9, 0); // 2026-03-15 10:00 Madrid (CET, UTC+1)
    const result = addMonths(base, 1, MADRID); // 2026-04-15 10:00 Madrid (CEST, UTC+2)
    assert.equal(result, Date.UTC(2026, 3, 15, 8, 0));
    const p = zonedParts(result, MADRID);
    assert.deepEqual([p.year, p.month, p.day, p.hour, p.minute], [2026, 4, 15, 10, 0]);
  });

  it('rechaza zonas horarias desconocidas', () => {
    assert.throws(() => addMonths(0, 1, UNKNOWN), missingZone);
  });
});

describe('startOfWeek', () => {
  it('de un domingo devuelve el lunes anterior a las 00:00 locales', () => {
    const sunday = Date.UTC(2026, 0, 11, 11, 0); // domingo 2026-01-11 12:00 Madrid
    const monday = startOfWeek(sunday, MADRID);
    assert.equal(monday, Date.UTC(2026, 0, 4, 23, 0)); // lunes 05 00:00 CET
    assert.deepEqual(zonedParts(monday, MADRID), {
      year: 2026, month: 1, day: 5, hour: 0, minute: 0, second: 0, weekday: 1,
    });
  });

  it('de un lunes devuelve ese mismo día a medianoche', () => {
    const monday = Date.UTC(2026, 0, 5, 11, 0); // lunes 2026-01-05 12:00 Madrid
    assert.deepEqual(zonedParts(startOfWeek(monday, MADRID), MADRID), {
      year: 2026, month: 1, day: 5, hour: 0, minute: 0, second: 0, weekday: 1,
    });
  });

  it('rechaza zonas horarias desconocidas', () => {
    assert.throws(() => startOfWeek(0, UNKNOWN), missingZone);
  });
});

describe('dayKey y fromDayKey', () => {
  it('son inversas en Madrid y en Nueva York', () => {
    const instant = Date.UTC(2026, 6, 15, 22, 30); // 2026-07-16 00:30 Madrid, 18:30 Nueva York
    for (const tz of [MADRID, NEW_YORK]) {
      const key = dayKey(instant, tz);
      assert.equal(dayKey(fromDayKey(key, tz), tz), key);
      assert.equal(fromDayKey(key, tz), startOfDay(instant, tz));
    }
    assert.equal(dayKey(instant, MADRID), '2026-07-16');
    assert.equal(dayKey(instant, NEW_YORK), '2026-07-15');
  });

  it('fromDayKey devuelve la medianoche local', () => {
    assert.deepEqual(zonedParts(fromDayKey('2026-07-16', MADRID), MADRID), {
      year: 2026, month: 7, day: 16, hour: 0, minute: 0, second: 0, weekday: 4,
    });
  });

  it('rechaza formatos y fechas no válidas', () => {
    for (const bad of ['2026-13-01', '2026-02-30', '2026-00-10', '2026-1-01', 'garbage', '2026/01/01', '']) {
      assert.throws(
        () => fromDayKey(bad, MADRID),
        (err: unknown) => err instanceof RangeError
          && err.message === `Fecha no válida: "${bad}". Formato esperado AAAA-MM-DD.`,
      );
    }
  });

  it('rechaza zonas horarias desconocidas con una fecha válida', () => {
    assert.throws(() => fromDayKey('2026-01-01', UNKNOWN), missingZone);
  });

  it('dayKey rechaza zonas horarias desconocidas', () => {
    assert.throws(() => dayKey(0, UNKNOWN), missingZone);
  });
});

describe('isoWeek', () => {
  it('calcula la semana ISO según el contrato', () => {
    assert.equal(isoWeek(Date.UTC(2026, 11, 31, 11, 0), MADRID), 53); // jueves 2026-12-31
    assert.equal(isoWeek(Date.UTC(2027, 0, 4, 11, 0), MADRID), 1); // lunes 2027-01-04
    assert.equal(isoWeek(Date.UTC(2027, 0, 3, 11, 0), MADRID), 53); // domingo 2027-01-03
  });

  it('rechaza zonas horarias desconocidas', () => {
    assert.throws(() => isoWeek(0, UNKNOWN), missingZone);
  });
});

describe('isValidTimeZone y systemTimeZone', () => {
  it('distingue zonas IANA de nombres inventados y desfases', () => {
    assert.equal(isValidTimeZone(MADRID), true);
    assert.equal(isValidTimeZone(NEW_YORK), true);
    assert.equal(isValidTimeZone('UTC'), true);
    assert.equal(isValidTimeZone(UNKNOWN), false);
    assert.equal(isValidTimeZone('+01:00'), false);
    assert.equal(isValidTimeZone(''), false);
  });

  it('systemTimeZone devuelve una zona válida', () => {
    assert.equal(isValidTimeZone(systemTimeZone()), true);
  });
});

describe('rendimiento', () => {
  it('20.000 zonedToUtc por debajo de 500 ms', () => {
    const start = performance.now();
    for (let i = 0; i < 20_000; i += 1) {
      zonedToUtc({ year: 2026, month: 7, day: 16, hour: 12 }, MADRID);
    }
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 500, `tardó ${elapsed.toFixed(1)} ms`);
  });
});
