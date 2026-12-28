// Vista mes con barras multi-día y filas con hora.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { addDays, dayKey, zonedParts } from '@memento/core';
import type { CalendarConfig, Occurrence } from '@memento/core';
import {
  dayTitle,
  isMultiDayOrAllDay,
  layoutMonth,
  monthMatrix,
  weekdayShort,
} from '../layout/index.ts';
import { EventChip } from './EventChip.tsx';
import { MorePopover } from './MorePopover.tsx';
import { useDragEvent } from './useDragEvent.ts';
import { language, locale, msg, t } from '../i18n/index.ts';
import type { ViewProps } from './index.ts';

const EV_H = 22;
const EV_GAP = 2;
const LANE_TOP = 32;
const DAY_PAD = 4;
const DEFAULT_MAX_LANES = 3;

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Etiqueta del día 1: «1 oct». */
function firstDayLabel(day: number, tz: string): string {
  const month = new Intl.DateTimeFormat(locale(), { month: 'short', timeZone: tz }).format(new Date(day));
  return `${zonedParts(day, tz).day} ${month}`;
}

function dayAria(day: number, tz: string): string {
  const title = dayTitle(day, tz);
  return language() === 'en' ? title : lowerFirst(title);
}

function moreEventsLabel(count: number, day: number, tz: string): string {
  const date = dayAria(day, tz);
  return count === 1
    ? t('1 evento más el {date}', { date })
    : t('{count} eventos más el {date}', { count, date });
}

function pct(n: number): string {
  return `${(n / 7) * 100}%`;
}

export function MonthView(p: ViewProps & { maxLanes?: number }) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  const [moreDay, setMoreDay] = useState<{ day: number; key: string; rect: DOMRect } | null>(null);

  useEffect(() => {
    const node = gridRef.current;
    if (node === null || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const week = node.querySelector('.month-week');
      const height = week instanceof HTMLElement ? week.clientHeight : 0;
      if (height > 0) setMeasured(Math.max(1, Math.floor((height - LANE_TOP + EV_GAP) / (EV_H + EV_GAP))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const maxLanes = p.maxLanes ?? measured ?? DEFAULT_MAX_LANES;
  const weeks = monthMatrix(p.anchor, p.now, p.tz).weeks;
  const layout = layoutMonth(
    weeks.map((week) => week.days),
    p.occurrences,
    maxLanes,
    p.tz,
    (o) => p.calendars.get(o.calendarId)?.highlighted === true,
  );
  const drag = useDragEvent({ tz: p.tz, onMove: p.onMove });
  const todayKey = dayKey(p.now, p.tz);
  const todayCol = zonedParts(p.now, p.tz).weekday - 1;

  return (
    <section className="view view-month" aria-label={t('Vista mes')}>
      <div className="month-grid" role="grid" aria-labelledby="period-title" ref={gridRef}>
        <div className={`month-weekdays${p.weekNumbers ? ' is-with-weeknums' : ''}`} role="row">
          {p.weekNumbers ? <span className="month-wn-head" role="columnheader" aria-label={t('Semana')} /> : null}
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span
              className={`month-weekday${i === todayCol ? ' is-today' : ''}`}
              role="columnheader"
              aria-label={t(WEEKDAY_NAMES[i] ?? '')}
              key={i}
            >
              {weekdayShort(i)}
            </span>
          ))}
        </div>
        {weeks.map((week, weekIndex) => {
          const placements = layout.placements.filter((pl) => pl.week === weekIndex);
          return (
            <div className="month-week-row" role="row" key={week.isoWeek}>
              {p.weekNumbers ? (
                <button
                  type="button"
                  className="month-wn"
                  role="rowheader"
                  title={t('Semana {week}', { week: week.isoWeek })}
                  aria-label={t('Semana {week}', { week: week.isoWeek })}
                  onClick={() => {
                    const day = week.days[0]?.day ?? p.anchor;
                    if (p.onPickWeek !== undefined) p.onPickWeek(day);
                    else p.onPickDay(day);
                  }}
                >
                  {week.isoWeek}
                </button>
              ) : null}
              <div className="month-week">
                <div className="month-days">
                  {week.days.map((cell) => (
                    <div
                      key={cell.key}
                      role="gridcell"
                      className={[
                        'month-day',
                        cell.inMonth ? 'is-month' : 'is-out',
                        cell.isWeekend ? 'is-weekend' : '',
                        cell.isToday ? 'is-today' : '',
                        drag.dropDays.includes(cell.day) ? 'is-drop' : '',
                      ]
                        .filter((name) => name.length > 0)
                        .join(' ')}
                      aria-current={cell.isToday ? 'date' : undefined}
                      onDoubleClick={(e) =>
                        p.onCreate(cell.day, addDays(cell.day, 1, p.tz), true, e.currentTarget.getBoundingClientRect())
                      }
                    >
                      <button
                        type="button"
                        className={`month-day-num${zonedParts(cell.day, p.tz).day === 1 ? ' is-first' : ''}`}
                        aria-label={dayAria(cell.day, p.tz)}
                        onClick={() => p.onPickDay(cell.day)}
                      >
                        {zonedParts(cell.day, p.tz).day === 1 ? firstDayLabel(cell.day, p.tz) : zonedParts(cell.day, p.tz).day}
                      </button>
                      <button
                        type="button"
                        className="month-day-add"
                        aria-label={t('Nuevo evento el {date}', { date: dayAria(cell.day, p.tz) })}
                        onClick={(e) =>
                          p.onCreate(cell.day, addDays(cell.day, 1, p.tz), true, e.currentTarget.getBoundingClientRect())
                        }
                      >
                        <span aria-hidden="true">+</span>
                      </button>
                    </div>
                  ))}
                </div>
                <div className="month-events">
                  {placements.map((pl) => {
                    const o = pl.occurrence;
                    const bar = isMultiDayOrAllDay(o, p.tz);
                    const left = bar && pl.continuesBefore ? pct(pl.col) : `calc(${pct(pl.col)} + ${DAY_PAD}px)`;
                    const rightBase = 7 - pl.col - pl.span;
                    const right = bar && pl.continuesAfter ? pct(rightBase) : `calc(${pct(rightBase)} + ${DAY_PAD}px)`;
                    const style: CSSProperties = {
                      position: 'absolute',
                      left,
                      right,
                      top: LANE_TOP + pl.lane * (EV_H + EV_GAP),
                      height: EV_H,
                    };
                    return (
                      <EventChip
                        key={`${o.key}-${weekIndex}-${pl.col}`}
                        occurrence={o}
                        calendar={p.calendars.get(o.calendarId)}
                        tz={p.tz}
                        now={p.now}
                        variant={bar ? 'bar' : 'row'}
                        dragging={drag.draggingKey === o.key}
                        selected={p.selected !== null && p.selected.href === o.href && p.selected.calendarId === o.calendarId}
                        past={!week.days[pl.col]?.inMonth}
                        continuesBefore={pl.continuesBefore}
                        continuesAfter={pl.continuesAfter}
                        col={pl.col}
                        span={pl.span}
                        style={style}
                        onOpen={p.onOpen}
                        onPointerDown={(e) => {
                          const weekNode = gridRef.current?.querySelector('.month-week');
                          drag.begin(o, p.calendars.get(o.calendarId), e, {
                            mode: 'month',
                            span: pl.span,
                            weekHeight: weekNode instanceof HTMLElement ? weekNode.clientHeight : 0,
                          });
                        }}
                      />
                    );
                  })}
                  {week.days.map((cell, dayIndex) => {
                    const count = layout.hidden[cell.key] ?? 0;
                    if (count === 0) return null;
                    const left = `calc(${pct(dayIndex)} + ${DAY_PAD}px)`;
                    const right = `calc(${pct(6 - dayIndex)} + ${DAY_PAD}px)`;
                    return (
                      <button
                        key={`more-${cell.key}`}
                        type="button"
                        className="more"
                        style={{
                          position: 'absolute',
                          left,
                          right,
                          top: LANE_TOP + (maxLanes - 1) * (EV_H + EV_GAP),
                          height: EV_H,
                        }}
                        aria-label={moreEventsLabel(count, cell.day, p.tz)}
                        onClick={(e) => setMoreDay({ day: cell.day, key: cell.key, rect: e.currentTarget.getBoundingClientRect() })}
                      >
                        {t('+{count} más', { count })}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {drag.preview !== null ? (
        <div
          className="ev-ghost"
          aria-hidden="true"
          style={{ left: drag.preview.x, top: drag.preview.y, width: drag.preview.width }}
        >
          <span className="ev-ghost-title">{drag.preview.occurrence.title}</span>
          <span className="ev-ghost-target">{drag.preview.label}</span>
        </div>
      ) : null}
      {moreDay !== null ? (
        <MorePopover
          day={moreDay.day}
          occurrences={p.occurrences.filter(
            (o) => o.start < addDays(moreDay.day, 1, p.tz) && o.end > moreDay.day,
          )}
          calendars={p.calendars}
          tz={p.tz}
          now={p.now}
          anchorRect={moreDay.rect}
          isToday={moreDay.key === todayKey}
          onOpen={p.onOpen}
          onCreate={(rect) => {
            p.onCreate(moreDay.day, addDays(moreDay.day, 1, p.tz), true, rect);
            setMoreDay(null);
          }}
          onClose={() => setMoreDay(null)}
        />
      ) : null}
    </section>
  );
}

const WEEKDAY_NAMES = [
  msg('lunes'), msg('martes'), msg('miércoles'), msg('jueves'), msg('viernes'), msg('sábado'), msg('domingo'),
];
