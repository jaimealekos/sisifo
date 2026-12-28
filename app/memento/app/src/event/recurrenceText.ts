// Textos de repetición y de fecha propios de la ficha y la creación rápida
//. Los formatos cortos se
// componen a mano, como pide §11, para quitar los puntos de las abreviaturas.
import { dayKey, zonedParts } from '@memento/core';
import type { Occurrence, RecurrenceRule, Weekday } from '@memento/core';
import { msg, t } from '../i18n/index.ts';
import { timeLabel, weekdayShort } from '../layout/index.ts';

const MONTHS = [
  msg('enero'), msg('febrero'), msg('marzo'), msg('abril'), msg('mayo'), msg('junio'),
  msg('julio'), msg('agosto'), msg('septiembre'), msg('octubre'), msg('noviembre'), msg('diciembre'),
];
const MONTHS_SHORT = [
  msg('ene'), msg('feb'), msg('mar'), msg('abr'), msg('may'), msg('jun'),
  msg('jul'), msg('ago'), msg('sept'), msg('oct'), msg('nov'), msg('dic'),
];

const WEEKDAY_ORDER: Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const WEEKDAY_NAMES: Record<Weekday, string> = {
  MO: msg('lunes'), TU: msg('martes'), WE: msg('miércoles'), TH: msg('jueves'),
  FR: msg('viernes'), SA: msg('sábado'), SU: msg('domingo'),
};
const WEEKDAYS_FULL = [
  msg('domingo'), msg('lunes'), msg('martes'), msg('miércoles'), msg('jueves'), msg('viernes'), msg('sábado'),
];
const POSITIONS: Record<number, string> = {
  1: msg('primer'), 2: msg('segundo'), 3: msg('tercer'), 4: msg('cuarto'), 5: msg('quinto'), '-1': msg('último'),
};

/** 1 = lunes … 7 = domingo → «MO» … «SU». */
export function weekdayCode(day: number): Weekday {
  return WEEKDAY_ORDER[day - 1] ?? 'MO';
}

/** «martes», «lunes y miércoles», «lunes, miércoles y viernes». */
export function joinList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0] ?? '';
  return t('{items} y {last}', {
    items: items.slice(0, -1).join(', '),
    last: items[items.length - 1] ?? '',
  });
}

/** «31 dic 2026» */
export function shortDate(t: number, tz: string): string {
  const p = zonedParts(t, tz);
  return `${p.day} ${monthShort(p)} ${p.year}`;
}

/** «vie 9 oct» */
export function shortDay(t: number, tz: string): string {
  const p = zonedParts(t, tz);
  return `${weekdayShort(p.weekday - 1)} ${p.day} ${monthShort(p)}`;
}

/** «vie 9 oct 21:00» */
export function shortDayTime(t: number, tz: string): string {
  return `${shortDay(t, tz)} ${timeLabel(t, tz)}`;
}

function monthName(index: number): string {
  return t(MONTHS[index] ?? '');
}

function monthShort(p: { month: number }): string {
  return t(MONTHS_SHORT[p.month - 1] ?? '');
}

/** «vie 9 oct 2026» */
export function shortDayYear(t: number, tz: string): string {
  return `${shortDay(t, tz)} ${zonedParts(t, tz).year}`;
}

/** «vie 9 oct 21:00 – 22:00» (mismo día) o «vie 9 oct 21:00 – sáb 10 oct 2:00». */
export function shortRange(start: number, end: number, tz: string): string {
  const startLabel = shortDayTime(start, tz);
  const last = Math.max(start, end - 1);
  if (dayKey(start, tz) === dayKey(last, tz)) return `${startLabel} – ${timeLabel(end, tz)}`;
  return `${startLabel} – ${shortDayTime(end, tz)}`;
}

/**
 * Fecha de un evento para la ficha (§4.1):
 * «viernes, 9 de octubre · 17:30–18:30», «Todo el día · viernes, 9 de octubre»,
 * «vie 6 oct 9:00 – jue 8 oct 18:00».
 */
export function eventDateText(o: Occurrence, tz: string): string {
  const p = zonedParts(o.start, tz);
  const weekday = t(WEEKDAYS_FULL[p.weekday % 7] ?? '');
  const month = monthName(p.month - 1);
  if (o.allDay) {
    const endP = zonedParts(Math.max(o.start, o.end - 1), tz);
    if (p.year === endP.year && p.month === endP.month && p.day === endP.day) {
      return t('Todo el día · {weekday}, {day} de {month}', { weekday, day: p.day, month });
    }
    const endWeekday = t(WEEKDAYS_FULL[endP.weekday % 7] ?? '');
    if (p.year === endP.year && p.month === endP.month) {
      return t('Del {startWeekday} {startDay} al {endWeekday} {endDay} de {month}', {
        startWeekday: weekday,
        startDay: p.day,
        endWeekday,
        endDay: endP.day,
        month: monthName(endP.month - 1),
      });
    }
    return t('Del {startWeekday} {startDay} de {startMonth} al {endWeekday} {endDay} de {endMonth}', {
      startWeekday: weekday,
      startDay: p.day,
      startMonth: month,
      endWeekday,
      endDay: endP.day,
      endMonth: monthName(endP.month - 1),
    });
  }
  const last = Math.max(o.start, o.end - 1);
  if (dayKey(o.start, tz) === dayKey(last, tz)) {
    return t('{weekday}, {day} de {month} · {start}–{end}', {
      weekday,
      day: p.day,
      month,
      start: timeLabel(o.start, tz),
      end: timeLabel(o.end, tz),
    });
  }
  return `${shortDay(o.start, tz)}, ${timeLabel(o.start, tz)} – ${shortDay(o.end, tz)}, ${timeLabel(o.end, tz)}`;
}

/** «Cada semana el martes», «Cada 2 semanas el lunes y el miércoles», «Cada día, 10 veces»… */
export function recurrenceText(rule: RecurrenceRule, start: number, tz: string): string {
  const p = zonedParts(start, tz);
  const dayList = (days: Weekday[]): string =>
    joinList(days.map((day) => t('el {weekday}', { weekday: t(WEEKDAY_NAMES[day]) })));
  let text: string;
  switch (rule.freq) {
    case 'WEEKLY': {
      const days = dayList(rule.byDay.length > 0 ? rule.byDay : [weekdayCode(p.weekday)]);
      text = rule.interval === 1
        ? t('Cada semana {days}', { days })
        : t('Cada {interval} semanas {days}', { interval: rule.interval, days });
      break;
    }
    case 'MONTHLY': {
      if (rule.bySetPos !== null) {
        const position = rule.bySetPos.pos in POSITIONS
          ? t(POSITIONS[rule.bySetPos.pos] ?? '')
          : String(rule.bySetPos.pos);
        const weekday = t(WEEKDAY_NAMES[rule.bySetPos.day]);
        text = rule.interval === 1
          ? t('Cada mes el {position} {weekday}', { position, weekday })
          : t('Cada {interval} meses el {position} {weekday}', { interval: rule.interval, position, weekday });
      } else if (rule.byMonthDay !== null) {
        text = rule.interval === 1
          ? t('Cada mes el día {day}', { day: rule.byMonthDay })
          : t('Cada {interval} meses el día {day}', { interval: rule.interval, day: rule.byMonthDay });
      } else if (rule.byDay.length > 0) {
        const days = dayList(rule.byDay);
        text = rule.interval === 1
          ? t('Cada mes {days}', { days })
          : t('Cada {interval} meses {days}', { interval: rule.interval, days });
      } else {
        text = rule.interval === 1
          ? t('Cada mes el día {day}', { day: p.day })
          : t('Cada {interval} meses el día {day}', { interval: rule.interval, day: p.day });
      }
      break;
    }
    case 'YEARLY': {
      const day = rule.byMonthDay ?? p.day;
      const month = monthName(p.month - 1);
      text = rule.interval === 1
        ? t('Cada año el {day} de {month}', { day, month })
        : t('Cada {interval} años el {day} de {month}', { interval: rule.interval, day, month });
      break;
    }
    case 'DAILY':
    default: {
      text = rule.interval === 1
        ? t('Cada día')
        : t('Cada {interval} días', { interval: rule.interval });
      break;
    }
  }
  if (rule.count !== null) {
    text = rule.count === 1
      ? t('{text}, {count} vez', { text, count: rule.count })
      : t('{text}, {count} veces', { text, count: rule.count });
  } else if (rule.until !== null) {
    text = t('{text}, hasta el {date}', { text, date: shortDate(rule.until, tz) });
  }
  return text;
}
