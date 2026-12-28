import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuick, type QuickCalendar } from '../src/quick.ts';
import { addDays, zonedToUtc } from '../src/time.ts';

const MADRID = 'Europe/Madrid';
// miércoles 2026-10-14 10:00 Europe/Madrid (CEST, UTC+2).
const NOW = Date.UTC(2026, 9, 14, 8, 0);

const CALENDARS: QuickCalendar[] = [
  { id: 'cal-cumples', name: 'Ana Cumples' },
  { id: 'cal-freelance', name: 'Ana Freelance' },
  { id: 'cal-trabajo', name: 'Trabajo' },
];

const at = (year: number, month: number, day: number, hour = 0, minute = 0): number =>
  zonedToUtc({ year, month, day, hour, minute }, MADRID);

const run = (text: string, calendars: QuickCalendar[] = CALENDARS, defaultDuration?: number): ReturnType<typeof parseQuick> =>
  parseQuick(text, NOW, MADRID, calendars, defaultDuration);

const allDayRange = (year: number, month: number, day: number): { start: number; end: number } => ({
  start: at(year, month, day),
  end: addDays(at(year, month, day), 1, MADRID),
});

describe('parseQuick: criterios de aceptación', () => {
  it('1. «cena con Ana viernes 21h»', () => {
    const r = run('cena con Ana viernes 21h');
    assert.equal(r.title, 'cena con Ana');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 10, 16, 21));
    assert.equal(r.end, at(2026, 10, 16, 22));
  });

  it('2. «dentista mañana de 10 a 11:30 @Calle Mayor 3»', () => {
    const r = run('dentista mañana de 10 a 11:30 @Calle Mayor 3');
    assert.equal(r.title, 'dentista');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 10, 15, 10));
    assert.equal(r.end, at(2026, 10, 15, 11, 30));
    assert.equal(r.location, 'Calle Mayor 3');
  });

  it('3. «Cumple Ana 3 de marzo cada año #cumples»', () => {
    const r = run('Cumple Ana 3 de marzo cada año #cumples');
    assert.equal(r.title, 'Cumple Ana');
    assert.equal(r.allDay, true);
    assert.deepEqual([r.start, r.end], [at(2027, 3, 3), addDays(at(2027, 3, 3), 1, MADRID)]);
    assert.equal(r.recurrence?.freq, 'YEARLY');
    assert.equal(r.calendarId, 'cal-cumples');
  });

  it('4. «yoga todos los lunes y jueves a las 7 de la tarde durante 1h30»', () => {
    const r = run('yoga todos los lunes y jueves a las 7 de la tarde durante 1h30');
    assert.equal(r.title, 'yoga');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 10, 15, 19));
    assert.equal(r.end, at(2026, 10, 15, 20, 30));
    assert.equal(r.recurrence?.freq, 'WEEKLY');
    assert.deepEqual(r.recurrence?.byDay, ['MO', 'TH']);
  });

  it('5. «reunión el 12»', () => {
    const r = run('reunión el 12');
    assert.equal(r.title, 'reunión');
    assert.equal(r.allDay, true);
    assert.deepEqual([r.start, r.end], [at(2026, 11, 12), addDays(at(2026, 11, 12), 1, MADRID)]);
  });

  it('6. «llamar a Pedro» no reconoce nada', () => {
    const r = run('llamar a Pedro');
    assert.equal(r.title, 'llamar a Pedro');
    assert.equal(r.allDay, true);
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14), addDays(at(2026, 10, 14), 1, MADRID)]);
  });

  it('7. «comida hoy a las 9» adelanta a las 21:00 porque ya pasaron', () => {
    const r = run('comida hoy a las 9');
    assert.equal(r.title, 'comida');
    assert.equal(r.start, at(2026, 10, 14, 21));
    assert.equal(r.end, at(2026, 10, 14, 22));
  });

  it('8. «viaje 30/10 todo el día»', () => {
    const r = run('viaje 30/10 todo el día');
    assert.equal(r.title, 'viaje');
    assert.equal(r.allDay, true);
    assert.deepEqual([r.start, r.end], [at(2026, 10, 30), addDays(at(2026, 10, 30), 1, MADRID)]);
  });

  it('9. «turno de 22 a 6» cruza la medianoche', () => {
    const r = run('turno de 22 a 6');
    assert.equal(r.title, 'turno');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 22), at(2026, 10, 15, 6)]);
  });

  it('10. «próximo miércoles 9am» fuerza la semana siguiente', () => {
    const r = run('próximo miércoles 9am');
    assert.equal(r.title, '');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 21, 9), at(2026, 10, 21, 10)]);
  });

  it('11. «#inexistente algo» deja el token en el título', () => {
    const r = run('#inexistente algo');
    assert.equal(r.title, '#inexistente algo');
    assert.equal(r.calendarId, null);
  });

  it('12. spans de «cena viernes 21h» con índices exactos', () => {
    const r = run('cena viernes 21h');
    assert.deepEqual(r.spans, [
      { from: 5, to: 12, kind: 'date' },
      { from: 13, to: 16, kind: 'time' },
    ]);
  });
});

describe('parseQuick: decisiones de diseño', () => {
  it('1. el periodo del fin del rango aplica a ambos extremos (tarde)', () => {
    const r = run('reunión de 9 a 10 de la tarde');
    assert.equal(r.title, 'reunión');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 21), at(2026, 10, 14, 22)]);
  });

  it('1. el periodo del fin del rango aplica a ambos extremos (mañana)', () => {
    const r = run('reunión de 9 a 10 de la mañana');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 9), at(2026, 10, 14, 10)]);
  });

  it('2. un número suelto no es fecha', () => {
    const r = run('comprar 3 kilos de pan');
    assert.equal(r.title, 'comprar 3 kilos de pan');
    assert.equal(r.allDay, true);
    assert.equal(run('reunión 12').title, 'reunión 12');
    assert.equal(run('reunión el 12').start, at(2026, 11, 12));
  });

  it('3. «del 3 al 5 de noviembre» abarca días enteros', () => {
    const r = run('del 3 al 5 de noviembre');
    assert.equal(r.allDay, true);
    assert.deepEqual([r.start, r.end], [at(2026, 11, 3), at(2026, 11, 6)]);
  });

  it('3. «del 3 de nov al 2 de dic» cruza de mes', () => {
    const r = run('viaje del 3 de nov al 2 de dic');
    assert.deepEqual([r.start, r.end], [at(2026, 11, 3), at(2026, 12, 3)]);
  });

  it('3. «3-5 nov» es un rango de días', () => {
    const r = run('feria 3-5 nov');
    assert.deepEqual([r.start, r.end], [at(2026, 11, 3), at(2026, 11, 6)]);
  });

  it('3. dos fechas sin rango: solo la primera y la otra en el título', () => {
    const r = run('reunión el 12 y el 14');
    assert.equal(r.start, at(2026, 11, 12));
    assert.equal(r.title, 'reunión y el 14');
  });

  it('4. «a las 5» siempre es por la tarde', () => {
    assert.equal(run('gimnasio a las 5').start, at(2026, 10, 14, 17));
    assert.equal(run('gimnasio a las 5:30').start, at(2026, 10, 14, 17, 30));
    assert.equal(run('gimnasio mañana a las 5').start, at(2026, 10, 15, 17));
  });

  it('4. «a las 9» de un día futuro es por la mañana', () => {
    assert.equal(run('gimnasio mañana a las 9').start, at(2026, 10, 15, 9));
    assert.equal(run('gimnasio hoy a las 9').start, at(2026, 10, 14, 21));
  });

  it('5. periodo suelto tras un día', () => {
    assert.equal(run('concierto sábado noche').start, at(2026, 10, 17, 21));
    assert.equal(run('concierto sábado tarde').start, at(2026, 10, 17, 17));
    assert.equal(run('reunión lunes mañana').start, at(2026, 10, 19, 9));
    assert.equal(run('reunión el lunes por la mañana').start, at(2026, 10, 19, 9));
  });
});

describe('parseQuick: formas de la gramática', () => {
  it('«pasado mañana»', () => {
    const r = run('cita pasado mañana');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 16), addDays(at(2026, 10, 16), 1, MADRID)]);
  });

  it('«12 marzo» sin «de»', () => {
    assert.equal(run('examen 12 marzo').start, at(2027, 3, 12));
  });

  it('«12/3/2027» con año explícito', () => {
    assert.equal(run('examen 12/3/2027').start, at(2027, 3, 12));
  });

  it('«12-3» como fecha, no como rango', () => {
    assert.equal(run('examen 12-3').start, at(2027, 3, 12));
  });

  it('«21.30»', () => {
    assert.equal(run('cena 21.30').start, at(2026, 10, 14, 21, 30));
  });

  it('«9pm»', () => {
    assert.equal(run('cena 9pm').start, at(2026, 10, 14, 21));
  });

  it('«10:00-11:30»', () => {
    const r = run('clase 10:00-11:30');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 10), at(2026, 10, 14, 11, 30)]);
  });

  it('«que viene» fuerza la semana siguiente', () => {
    assert.equal(run('cita viernes que viene').start, at(2026, 10, 23));
  });

  it('«semanal»', () => {
    const r = run('reunión semanal');
    assert.equal(r.recurrence?.freq, 'WEEKLY');
    assert.equal(r.allDay, true);
  });

  it('«cada día»', () => {
    assert.equal(run('diario cada día').recurrence?.freq, 'DAILY');
  });

  it('«todos los días»', () => {
    assert.equal(run('diario todos los días').recurrence?.freq, 'DAILY');
  });

  it('«@lugar» consume hasta el final', () => {
    const r = run('cena @Restaurante El Puerto');
    assert.equal(r.title, 'cena');
    assert.equal(r.location, 'Restaurante El Puerto');
  });

  it('limpieza de conectores junto a lo reconocido', () => {
    assert.equal(run('cita con Ana para el lunes').title, 'cita con Ana');
  });

  it('defaultDurationMinutes=30', () => {
    const r = run('cena viernes 21h', CALENDARS, 30);
    assert.equal(r.end, at(2026, 10, 16, 21, 30));
  });

  it('duración explícita en minutos', () => {
    const r = run('café hoy a las 9 30 min');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 21), at(2026, 10, 14, 21, 30)]);
  });
});

describe('parseQuick: casos límite', () => {
  it('el lugar se corta antes de otro token reconocido', () => {
    const r = run('cena @bar 21h');
    assert.equal(r.title, 'cena');
    assert.equal(r.location, 'bar');
    assert.equal(r.start, at(2026, 10, 14, 21));
  });

  it('calendario por prefijo de cualquier palabra del nombre', () => {
    const r = run('#freelance presupuesto');
    assert.equal(r.calendarId, 'cal-freelance');
    assert.equal(r.title, 'presupuesto');
  });

  it('rango con «entre las … y las …»', () => {
    const r = run('clase entre las 10 y las 12');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 10), at(2026, 10, 14, 12)]);
  });

  it('rango compacto «10-12h»', () => {
    const r = run('clase 10-12h');
    assert.deepEqual([r.start, r.end], [at(2026, 10, 14, 10), at(2026, 10, 14, 12)]);
  });

  it('recurrencia «cada 2 semanas» fija el intervalo', () => {
    const r = run('revisión cada 2 semanas');
    assert.equal(r.recurrence?.freq, 'WEEKLY');
    assert.equal(r.recurrence?.interval, 2);
  });

  it('«cada lunes» empieza el próximo lunes', () => {
    const r = run('gimnasio cada lunes');
    assert.equal(r.start, at(2026, 10, 19));
    assert.deepEqual(r.recurrence?.byDay, ['MO']);
  });

  it('mediodía y medianoche', () => {
    assert.equal(run('comida mediodía').start, at(2026, 10, 14, 12));
    assert.equal(run('turno medianoche').start, at(2026, 10, 14, 0));
  });

  it('las 9 de la mañana no se adelanta', () => {
    assert.equal(run('reunión mañana a las 9 de la mañana').start, at(2026, 10, 15, 9));
  });

  it('«todo el día» marca el día completo', () => {
    const r = run('evento todo el día');
    assert.equal(r.allDay, true);
    assert.equal(r.title, 'evento');
  });

  it('no lanza nunca: frases arbitrarias', () => {
    for (const text of ['', '   ', '???', 'a las', 'cada', 'el ', '32/13']) {
      assert.doesNotThrow(() => run(text));
    }
  });
});

describe('parseQuick: día de la semana con fecha explícita', () => {
  // martes 2026-10-13 10:00 Europe/Madrid (CEST, UTC+2).
  const TUESDAY = Date.UTC(2026, 9, 13, 8, 0);
  const runTuesday = (text: string): ReturnType<typeof parseQuick> => parseQuick(text, TUESDAY, MADRID, CALENDARS);

  it('«Tarea domingo 29 de noviembre» manda la fecha', () => {
    const r = runTuesday('Tarea domingo 29 de noviembre');
    assert.equal(r.title, 'Tarea');
    assert.equal(r.allDay, true);
    assert.deepEqual([r.start, r.end], [at(2026, 11, 29), addDays(at(2026, 11, 29), 1, MADRID)]);
  });

  it('«Cena el domingo 29 de noviembre a las 21» conserva la hora', () => {
    const r = runTuesday('Cena el domingo 29 de noviembre a las 21');
    assert.equal(r.title, 'Cena');
    assert.equal(r.allDay, false);
    assert.equal(r.start, at(2026, 11, 29, 21));
  });

  it('«Tarea domingo, 29/11» admite la coma y la barra', () => {
    const r = runTuesday('Tarea domingo, 29/11');
    assert.equal(r.title, 'Tarea');
    assert.equal(r.start, at(2026, 11, 29));
  });

  it('«Tarea domingo 29/11» y «Tarea el domingo, 29 de noviembre»', () => {
    assert.equal(runTuesday('Tarea domingo 29/11').start, at(2026, 11, 29));
    const r = runTuesday('Tarea el domingo, 29 de noviembre');
    assert.equal(r.title, 'Tarea');
    assert.equal(r.start, at(2026, 11, 29));
  });

  it('si el día de la semana no coincide, gana la fecha', () => {
    assert.equal(runTuesday('Tarea lunes 29 de noviembre').start, at(2026, 11, 29));
  });

  it('el fragmento date abarca día de la semana y fecha', () => {
    const text = 'Tarea domingo 29 de noviembre';
    const r = runTuesday(text);
    assert.deepEqual(r.spans, [{ from: 6, to: text.length, kind: 'date' }]);
  });

  it('«Tarea domingo» sigue dando el próximo domingo', () => {
    assert.equal(runTuesday('Tarea domingo').start, at(2026, 10, 18));
  });

  it('un número suelto tras el día de la semana no es fecha', () => {
    const r = runTuesday('Tarea domingo 21h');
    assert.equal(r.start, at(2026, 10, 18, 21));
    for (const text of ['Tarea domingo 29', 'Tarea domingo el 29']) {
      const bare = runTuesday(text);
      assert.equal(bare.start, at(2026, 10, 18), text);
      assert.ok(bare.title.startsWith('Tarea'), text);
    }
  });

  it('«Tarea domingo 1-5 de noviembre» se lee como rango, no como 1 de mayo', () => {
    const r = runTuesday('Tarea domingo 1-5 de noviembre');
    assert.equal(r.start, at(2026, 11, 1));
    assert.equal(r.end, at(2026, 11, 6));
  });

  it('«Tarea domingo que viene 29 de noviembre» manda la fecha', () => {
    const r = runTuesday('Tarea domingo que viene 29 de noviembre');
    assert.equal(r.title, 'Tarea');
    assert.equal(r.start, at(2026, 11, 29));
  });
});
