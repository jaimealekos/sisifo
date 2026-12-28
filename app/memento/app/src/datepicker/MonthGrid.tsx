// Rejilla mensual del selector. Teclado itinerante:
// una sola parada de tabulación y flechas para moverse sin elegir.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { addDays, addMonths, dayKey, startOfDay, startOfWeek, zonedParts } from '@memento/core';
import { IconButton } from '@suite/ui';
import { monthMatrix, monthTitle } from '../layout/index.ts';
import { language, msg, t } from '../i18n/index.ts';
import type { DateRange, PickerSide } from './rangeEdit.ts';

const WEEKDAY_LETTERS_ES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const WEEKDAY_LETTERS_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_NAMES = [
  msg('lunes'), msg('martes'), msg('miércoles'), msg('jueves'), msg('viernes'), msg('sábado'), msg('domingo'),
];
const MONTHS = [
  msg('enero'), msg('febrero'), msg('marzo'), msg('abril'), msg('mayo'), msg('junio'),
  msg('julio'), msg('agosto'), msg('septiembre'), msg('octubre'), msg('noviembre'), msg('diciembre'),
];

/** Día que muestra la pestaña activa: en «Fin» todo el día, el último incluido. */
function activeDayOf(value: DateRange, side: PickerSide, tz: string): number {
  if (side === 'start') return startOfDay(value.start, tz);
  const last = value.allDay ? value.end - 1 : value.end;
  return startOfDay(Math.max(value.start, last), tz);
}

/** Nombre accesible de un día: «viernes, 9 de octubre de 2026». */
function dayLabel(day: number, tz: string): string {
  const p = zonedParts(day, tz);
  return t('{weekday}, {day} de {month} de {year}', {
    weekday: t(WEEKDAY_NAMES[p.weekday - 1] ?? ''),
    day: p.day,
    month: t(MONTHS[p.month - 1] ?? ''),
    year: p.year,
  });
}

export function MonthGrid(p: {
  value: DateRange;
  side: PickerSide;
  tz: string;
  now: number;
  weekNumbers: boolean;
  onSelectDay(day: number): void;
}) {
  const titleId = useId();
  const activeDay = activeDayOf(p.value, p.side, p.tz);
  const [focusDay, setFocusDay] = useState(() => activeDay);
  const [anchor, setAnchor] = useState(() => activeDay);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef(true);
  const previousSide = useRef(p.side);

  // Al cambiar de pestaña, el foco vuelve al día del nuevo extremo.
  useEffect(() => {
    if (previousSide.current === p.side) return;
    previousSide.current = p.side;
    pendingFocus.current = true;
    setFocusDay(activeDay);
    setAnchor(activeDay);
  }, [p.side, activeDay]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    refs.current.get(dayKey(focusDay, p.tz))?.focus();
  }, [focusDay, anchor, p.tz]);

  const moveFocus = (day: number) => {
    pendingFocus.current = true;
    setFocusDay(day);
    setAnchor(day);
  };

  const startKey = dayKey(p.value.start, p.tz);
  const endKey = dayKey(Math.max(p.value.start, p.value.end - 1), p.tz);
  const multiDay = startKey !== endKey;
  const activeKey = dayKey(activeDay, p.tz);
  const { weeks } = monthMatrix(anchor, p.now, p.tz);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        moveFocus(addDays(focusDay, -1, p.tz));
        break;
      case 'ArrowRight':
        event.preventDefault();
        moveFocus(addDays(focusDay, 1, p.tz));
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveFocus(addDays(focusDay, -7, p.tz));
        break;
      case 'ArrowDown':
        event.preventDefault();
        moveFocus(addDays(focusDay, 7, p.tz));
        break;
      case 'Home':
        event.preventDefault();
        moveFocus(startOfWeek(focusDay, p.tz));
        break;
      case 'End':
        event.preventDefault();
        moveFocus(addDays(startOfWeek(focusDay, p.tz), 6, p.tz));
        break;
      case 'PageUp':
        event.preventDefault();
        moveFocus(addMonths(focusDay, event.shiftKey ? -12 : -1, p.tz));
        break;
      case 'PageDown':
        event.preventDefault();
        moveFocus(addMonths(focusDay, event.shiftKey ? 12 : 1, p.tz));
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (!isDisabled(dayKey(focusDay, p.tz))) p.onSelectDay(focusDay);
        break;
      default:
        break;
    }
  };

  const stepMonth = (delta: number) => {
    const next = addMonths(anchor, delta, p.tz);
    moveFocus(next);
  };

  const isDisabled = (key: string) => p.side === 'end' && key < startKey;

  return (
    <div className="dp-calendar">
      <div className="dp-month">
        <span className="dp-month-title" id={titleId} aria-live="polite">
          {monthTitle(anchor, p.tz)}
        </span>
        <span className="dp-month-spacer" />
        <IconButton icon="chevron-left" size="sm" label={t('Mes anterior')} shortcut={t('Re Pág')} onClick={() => stepMonth(-1)} />
        <IconButton icon="chevron-right" size="sm" label={t('Mes siguiente')} shortcut={t('Av Pág')} onClick={() => stepMonth(1)} />
      </div>
      <div className="dp-weekdays" aria-hidden="true">
        {p.weekNumbers ? <span className="dp-weeknum-head" /> : null}
        {(language() === 'en' ? WEEKDAY_LETTERS_EN : WEEKDAY_LETTERS_ES).map((letter, index) => (
          <span key={`${index}-${letter}`} className="dp-weekday" role="columnheader" aria-label={t(WEEKDAY_NAMES[index] ?? '')}>
            {letter}
          </span>
        ))}
      </div>
      <div
        className="dp-grid"
        role="grid"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        style={p.weekNumbers ? { gridTemplateColumns: 'var(--dp-weeknum-w) repeat(7, var(--dp-cell))' } : undefined}
      >
        {weeks.map((week) => (
          <div className="dp-week" role="row" key={week.days[0]?.key}>
            {p.weekNumbers ? (
              <span className="dp-weeknum" role="rowheader" title={t('Semana {week}', { week: week.isoWeek })}>
                {week.isoWeek}
              </span>
            ) : null}
            {week.days.map((day) => {
              const selected = day.key === activeKey;
              const disabled = isDisabled(day.key);
              const band = multiDay
                ? day.key === startKey
                  ? ' is-band-start'
                  : day.key === endKey
                    ? ' is-band-end'
                    : day.key > startKey && day.key < endKey
                      ? ' is-band-full'
                      : ''
                : '';
              const marks = [
                dayLabel(day.day, p.tz),
                day.isToday ? t(', hoy') : '',
                day.key === startKey ? t(', inicio') : '',
                day.key === endKey && multiDay ? t(', fin') : '',
                band !== '' ? t(', dentro del evento') : '',
              ].join('');
              return (
                <button
                  key={day.key}
                  type="button"
                  role="gridcell"
                  ref={(node) => {
                    if (node === null) refs.current.delete(day.key);
                    else refs.current.set(day.key, node);
                  }}
                  className={`dp-day${day.inMonth ? '' : ' is-outside'}${selected ? ' is-selected' : ''}${day.isToday ? ' is-today' : ''}${day.key === startKey && !selected ? ' is-start' : ''}${day.key === endKey && multiDay && !selected ? ' is-end' : ''}${band}`}
                  tabIndex={day.key === dayKey(focusDay, p.tz) ? 0 : -1}
                  aria-label={`${marks}, ${disabled ? t('no disponible') : t('elegir')}`}
                  aria-selected={selected}
                  aria-current={day.isToday ? 'date' : undefined}
                  aria-disabled={disabled ? true : undefined}
                  onClick={() => {
                    if (disabled) return;
                    p.onSelectDay(day.day);
                  }}
                >
                  <span className="dp-day-num">{day.isToday ? <span className="dp-today-dot" aria-hidden="true" /> : null}{zonedParts(day.day, p.tz).day}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
