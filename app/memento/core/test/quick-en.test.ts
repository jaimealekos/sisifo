import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../src/i18n/index.ts';
import { parseQuick, type QuickCalendar } from '../src/quick.ts';
import { addDays, zonedToUtc } from '../src/time.ts';

const MADRID = 'Europe/Madrid';
const NOW = Date.UTC(2026, 9, 14, 8, 0); // miércoles 14 de octubre de 2026, 10:00 en Madrid
const CALENDARS: QuickCalendar[] = [
  { id: 'cal-cumples', name: 'Ana Cumples' },
  { id: 'cal-trabajo', name: 'Trabajo' },
];

const at = (year: number, month: number, day: number, hour = 0, minute = 0): number =>
  zonedToUtc({ year, month, day, hour, minute }, MADRID);

const run = (text: string): ReturnType<typeof parseQuick> => parseQuick(text, NOW, MADRID, CALENDARS);

describe('parseQuick en inglés', () => {
  beforeEach(() => setLanguage('en'));
  afterEach(() => setLanguage('es'));

  it('«dinner friday 9pm»', () => {
    const r = run('dinner friday 9pm');
    assert.equal(r.title, 'dinner');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 10, 16, 21));
    assert.equal(r.end, at(2026, 10, 16, 22));
  });

  it('«tomorrow 18:30»', () => {
    const r = run('tomorrow 18:30');
    assert.equal(r.title, '');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 10, 15, 18, 30));
    assert.equal(r.end, at(2026, 10, 15, 19, 30));
  });

  it('«mon 10-11»', () => {
    const r = run('mon 10-11');
    assert.equal(r.title, '');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 10, 19, 10));
    assert.equal(r.end, at(2026, 10, 19, 11));
  });

  it('«jan 5»', () => {
    const r = run('examen jan 5');
    assert.equal(r.title, 'examen');
    assert.equal(r.allDay, true);
    assert.equal(r.start, at(2027, 1, 5));
    assert.equal(r.end, addDays(at(2027, 1, 5), 1, MADRID));
  });

  it('«in 3 days»', () => {
    const r = run('viaje in 3 days');
    assert.equal(r.title, 'viaje');
    assert.equal(r.allDay, true);
    assert.equal(r.start, at(2026, 10, 17));
    assert.equal(r.end, addDays(at(2026, 10, 17), 1, MADRID));
  });
});

describe('parseQuick: cada idioma, solo su vocabulario', () => {
  const at = Date.UTC(2026, 11, 26, 9, 0);
  const parse = (text: string) => parseQuick(text, at, 'Europe/Madrid', []);

  it('en castellano, las palabras inglesas se quedan en el título', () => {
    setLanguage('es');
    const plain = parse('cena viernes 21h');
    for (const word of ['Sun', 'noon', 'midnight', 'Sat', 'morning', 'Dec']) {
      const result = parse(`cena ${word} viernes 21h`);
      assert.equal(result.title, `cena ${word}`);
      assert.equal(result.start, plain.start);
    }
  });

  it('en inglés, «Mar 5» es 5 de marzo y no martes', () => {
    setLanguage('en');
    try {
      const result = parse('Dentist Mar 5 at 10am');
      assert.equal(result.title, 'Dentist');
      assert.equal(result.start, Date.UTC(2027, 2, 5, 9, 0));
    } finally {
      setLanguage('es');
    }
  });
});
