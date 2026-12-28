// Vistas semana y día: franja de todo el día y rejilla horaria.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { addDays, dayKey, startOfDay, zonedParts } from '@memento/core';
import { dayTitle, isAllDayBand, layoutMonth, layoutTimed, weekdayShort } from '../layout/index.ts';
import type { MonthCell } from '../layout/index.ts';
import { EventChip } from './EventChip.tsx';
import { MorePopover } from './MorePopover.tsx';
import { useDragEvent } from './useDragEvent.ts';
import { language, locale, t } from '../i18n/index.ts';
import type { ViewProps } from './index.ts';

const HOUR_H = 48; // --hour-h
const GUTTER_W = 56; // --gutter-w
const BLOCK_MIN_H = 22; // --block-min-h
const BLOCK_RIGHT_GAP = 6;
const STEP_MIN = 15;
const ALDAY_ROWS = 3; // --allday-rows
const COMPACT_H = 38; // por debajo, una sola línea

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function minutesOf(t: number, tz: string): number {
  const p = zonedParts(t, tz);
  return p.hour * 60 + p.minute;
}

function snap(minutes: number): number {
  return Math.round(minutes / STEP_MIN) * STEP_MIN;
}

/** Zona horaria abreviada («GMT+2») para el margen de la cabecera. */
function timezoneAbbr(tz: string): string {
  const parts = new Intl.DateTimeFormat(locale(), { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date());
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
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

/** Días visibles de la vista (7 en semana, 1 en día). */
function visibleDays(p: ViewProps): number[] {
  const count = p.view === 'day' ? 1 : 7;
  const start =
    p.view === 'day'
      ? startOfDay(p.anchor, p.tz)
      : addDays(p.anchor, -(zonedParts(p.anchor, p.tz).weekday - 1), p.tz);
  return Array.from({ length: count }, (_, i) => addDays(startOfDay(start, p.tz), i, p.tz));
}

/** Ancho al que puede extenderse un bloque hacia la derecha si las columnas siguientes están libres. */
function expandedEnd<T extends { column: number; columns: number; top: number; height: number }>(
  placement: T,
  siblings: T[],
): number {
  let end = placement.column + 1;
  for (let col = placement.column + 1; col < placement.columns; col++) {
    const blocked = siblings.some(
      (other) =>
        other !== placement &&
        other.column === col &&
        other.top < placement.top + placement.height &&
        other.top + other.height > placement.top,
    );
    if (blocked) break;
    end = col + 1;
  }
  return end;
}

export function TimeGridView(p: ViewProps) {
  const days = visibleDays(p);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [clock, setClock] = useState(p.now);
  const [creating, setCreating] = useState<{ day: number; start: number; end: number } | null>(null);
  const [allDayExpanded, setAllDayExpanded] = useState(false);
  const [bandMore, setBandMore] = useState<{ day: number; rect: DOMRect } | null>(null);
  const createRef = useRef<{ dayIndex: number; startMin: number; currentMin: number; moved: boolean } | null>(null);
  const drag = useDragEvent({ tz: p.tz, onMove: p.onMove });

  useEffect(() => setClock(p.now), [p.now]);
  // Refresco alineado al minuto.
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    const timeout = setTimeout(() => {
      setClock(Date.now());
      interval = setInterval(() => setClock(Date.now()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      clearTimeout(timeout);
      if (interval !== null) clearInterval(interval);
    };
  }, []);

  const nowMinutes = minutesOf(clock, p.tz);
  const todayKey = dayKey(clock, p.tz);
  const anchorKey = dayKey(p.anchor, p.tz);

  // Desplazamiento inicial: solo al cambiar de vista o de día ancla.
  useEffect(() => {
    const node = scrollRef.current;
    if (node === null) return;
    const inView = todayKey === anchorKey;
    node.scrollTop = inView ? Math.max(0, (nowMinutes / 60) * HOUR_H - node.clientHeight / 3) : 7 * HOUR_H;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.view, anchorKey]);

  const columnWidth = (): number => {
    const node = scrollRef.current;
    if (node === null) return 0;
    return (node.clientWidth - GUTTER_W) / days.length;
  };

  const minutesAt = (clientY: number): number | null => {
    const node = scrollRef.current;
    if (node === null) return null;
    const rect = node.getBoundingClientRect();
    const y = clientY - rect.top + node.scrollTop;
    return Math.max(0, Math.min(1440, (y / HOUR_H) * 60));
  };

  const dayIndexAt = (clientX: number): number => {
    const node = scrollRef.current;
    if (node === null || days.length <= 1) return 0;
    const rect = node.getBoundingClientRect();
    const width = rect.width - GUTTER_W;
    if (width <= 0) return 0;
    const index = Math.floor((clientX - rect.left - GUTTER_W) / (width / days.length));
    return Math.max(0, Math.min(days.length - 1, index));
  };

  const onCreateAt = (dayIndex: number, startMin: number, endMin: number, rect: DOMRect) => {
    const day = days[dayIndex] ?? days[0];
    if (day === undefined) return;
    p.onCreate(day + startMin * 60_000, day + endMin * 60_000, false, rect);
  };

  useEffect(() => {
    const onPointerUp = () => {
      const c = createRef.current;
      createRef.current = null;
      setCreating(null);
      if (c === null || !c.moved) return;
      const a = Math.min(c.startMin, snap(c.currentMin));
      const b = Math.max(c.startMin + STEP_MIN, snap(c.currentMin));
      onCreateAt(c.dayIndex, a, b, scrollRef.current?.getBoundingClientRect() ?? new DOMRect());
    };
    document.addEventListener('pointerup', onPointerUp);
    return () => document.removeEventListener('pointerup', onPointerUp);
  });

  const timed = layoutTimed(days, p.occurrences, p.tz);
  const band = p.occurrences.filter((o) => isAllDayBand(o));
  const bandCells: MonthCell[] = days.map((day) => ({
    day,
    key: dayKey(day, p.tz),
    inMonth: true,
    isToday: dayKey(day, p.tz) === todayKey,
    isWeekend: zonedParts(day, p.tz).weekday >= 6,
  }));
  const bandMaxLanes = allDayExpanded ? Math.max(1, band.length) : ALDAY_ROWS;
  const bandLayout = layoutMonth([bandCells], band, bandMaxLanes, p.tz);
  const bandOverflows = Object.keys(bandLayout.hidden).length > 0;

  return (
    <section
      className="view view-time"
      aria-label={p.view === 'day' ? t('Vista día') : t('Vista semana')}
      style={{ '--timegrid-days': String(days.length) } as CSSProperties}
    >
      <div className="timegrid-head" role="row">
        <div className="timegrid-head-gutter" aria-hidden="true">
          <span className="timegrid-tz">{timezoneAbbr(p.tz)}</span>
        </div>
        {days.map((day) => {
          const parts = zonedParts(day, p.tz);
          const isToday = dayKey(day, p.tz) === todayKey;
          const isWeekend = parts.weekday >= 6;
          return (
            <button
              key={day}
              type="button"
              className={`timegrid-head-day${isToday ? ' is-today' : ''}${isWeekend ? ' is-weekend' : ''}`}
              aria-label={dayAria(day, p.tz)}
              onClick={() => p.onPickDay(day)}
            >
              <span className="timegrid-head-dow">{weekdayShort(parts.weekday - 1)}</span>
              <span className="timegrid-head-num">{parts.day}</span>
            </button>
          );
        })}
      </div>
      <div className="allday-band">
        <div className="allday-label" aria-hidden="true">
          {t('todo el día')}
          {bandOverflows || allDayExpanded ? (
            <span className="allday-toggle-wrap">
              <button
                type="button"
                className="allday-toggle"
                aria-label={allDayExpanded ? t('Mostrar menos') : t('Mostrar todos los eventos de día entero')}
                onClick={() => setAllDayExpanded((open) => !open)}
              >
                {allDayExpanded ? '–' : '+'}
              </button>
            </span>
          ) : null}
        </div>
        <div className="allday-grid">
          {bandLayout.placements.map((placement) => {
            const o = placement.occurrence;
            return (
              <EventChip
                key={`${o.key}-${placement.col}`}
                occurrence={o}
                calendar={p.calendars.get(o.calendarId)}
                tz={p.tz}
                now={p.now}
                variant="bar"
                dragging={drag.draggingKey === o.key}
                selected={p.selected !== null && p.selected.href === o.href && p.selected.calendarId === o.calendarId}
                style={{ gridColumn: `${placement.col + 1} / span ${placement.span}`, gridRow: String(placement.lane + 1) }}
                onOpen={p.onOpen}
                onPointerDown={(e) => drag.begin(o, p.calendars.get(o.calendarId), e, { mode: 'band', dayWidth: columnWidth() })}
              />
            );
          })}
          {days.map((day, index) => {
            const count = bandLayout.hidden[dayKey(day, p.tz)] ?? 0;
            if (count === 0) return null;
            return (
              <button
                key={`band-more-${day}`}
                type="button"
                className="more allday-more"
                style={{ gridColumn: String(index + 1), gridRow: String(bandMaxLanes) }}
                aria-label={moreEventsLabel(count, day, p.tz)}
                onClick={(e) => setBandMore({ day, rect: e.currentTarget.getBoundingClientRect() })}
              >
                +{count}
              </button>
            );
          })}
        </div>
      </div>
      <div
        className="timegrid-scroll"
        ref={scrollRef}
        role="grid"
        aria-label={p.view === 'day' ? t('Rejilla del día') : t('Rejilla de la semana')}
        onDoubleClick={(e) => {
          const minutes = minutesAt(e.clientY);
          if (minutes === null) return;
          const startMin = Math.floor(minutes / STEP_MIN) * STEP_MIN;
          onCreateAt(dayIndexAt(e.clientX), startMin, startMin + 60, e.currentTarget.getBoundingClientRect());
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('.ev, .ev-handle') !== null) return;
          const minutes = minutesAt(e.clientY);
          if (minutes === null) return;
          createRef.current = {
            dayIndex: dayIndexAt(e.clientX),
            startMin: Math.floor(minutes / STEP_MIN) * STEP_MIN,
            currentMin: minutes,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const c = createRef.current;
          if (c === null) return;
          const minutes = minutesAt(e.clientY);
          if (minutes === null) return;
          c.currentMin = minutes;
          c.moved = true;
          const day = days[c.dayIndex] ?? days[0];
          if (day !== undefined) {
            const a = Math.min(c.startMin, snap(minutes));
            const b = Math.max(c.startMin + STEP_MIN, snap(minutes));
            setCreating({ day, start: day + a * 60_000, end: day + b * 60_000 });
          }
        }}
      >
        <div className="timegrid-gutter" aria-hidden="true">
          {Array.from({ length: 24 }, (_, h) => (
            <div className="timegrid-hour-label" key={h} style={{ top: h * HOUR_H }}>
              {h === 0 ? '' : `${h}:00`}
            </div>
          ))}
          {days.some((day) => dayKey(day, p.tz) === todayKey) ? (
            <div className="timegrid-now-margin" style={{ top: (nowMinutes / 60) * HOUR_H }}>
              {`${zonedParts(clock, p.tz).hour}:${String(zonedParts(clock, p.tz).minute).padStart(2, '0')}`}
            </div>
          ) : null}
        </div>
        <div className="timegrid-cols">
          {days.map((day, dayIndex) => {
            const isToday = dayKey(day, p.tz) === todayKey;
            const isWeekend = zonedParts(day, p.tz).weekday >= 6;
            const blocks = timed.filter((placement) => placement.dayIndex === dayIndex);
            const isDrop = drag.dropDays.some((d) => dayKey(d, p.tz) === dayKey(day, p.tz));
            return (
              <div
                className={`timegrid-col${isWeekend ? ' is-weekend' : ''}${isDrop ? ' is-drop' : ''}`}
                role="gridcell"
                aria-label={dayAria(day, p.tz)}
                key={day}
              >
                {Array.from({ length: 48 }, (_, half) => (
                  <div
                    className={`timegrid-hour-line${half % 2 === 1 ? ' is-half' : ''}`}
                    key={half}
                    style={{ top: (half * HOUR_H) / 2 }}
                  />
                ))}
                {blocks.map((placement) => {
                  const o = placement.occurrence;
                  const top = (placement.top / 60) * HOUR_H;
                  const height = Math.max((placement.height / 60) * HOUR_H - 2, BLOCK_MIN_H);
                  const colWidth = 100 / placement.columns;
                  const endCol = expandedEnd(placement, blocks);
                  const style: CSSProperties = {
                    position: 'absolute',
                    top,
                    height,
                    left: `calc(${placement.column * colWidth}% + 2px)`,
                    width: `calc(${(endCol - placement.column) * colWidth}% - ${BLOCK_RIGHT_GAP + 2}px)`,
                  };
                  return (
                    <div className="ev-block-wrap" style={style} key={`${o.key}-${placement.dayIndex}`}>
                      <EventChip
                        occurrence={o}
                        calendar={p.calendars.get(o.calendarId)}
                        tz={p.tz}
                        now={p.now}
                        variant="block"
                        compact={height < COMPACT_H}
                        dragging={drag.draggingKey === o.key}
                        selected={p.selected !== null && p.selected.href === o.href && p.selected.calendarId === o.calendarId}
                        style={{ position: 'absolute', inset: 0 }}
                        onOpen={p.onOpen}
                        onPointerDown={(e) =>
                          drag.begin(o, p.calendars.get(o.calendarId), e, {
                            mode: 'grid',
                            kind: 'move',
                            dayWidth: columnWidth(),
                          })
                        }
                        onDoubleClick={(e) => e.stopPropagation()}
                      />
                      <span
                        className="ev-handle ev-handle-top"
                        aria-hidden="true"
                        onPointerDown={(e) =>
                          drag.begin(o, p.calendars.get(o.calendarId), e, { mode: 'grid', kind: 'resize-start' })
                        }
                      />
                      <span
                        className="ev-handle ev-handle-bottom"
                        aria-hidden="true"
                        onPointerDown={(e) =>
                          drag.begin(o, p.calendars.get(o.calendarId), e, { mode: 'grid', kind: 'resize-end' })
                        }
                      />
                    </div>
                  );
                })}
                {isToday ? (
                  <div className="timegrid-now" aria-hidden="true" style={{ top: (nowMinutes / 60) * HOUR_H }}>
                    <span className="timegrid-now-dot" />
                  </div>
                ) : days.length > 1 && p.view === 'week' ? (
                  <div className="timegrid-now is-faint" aria-hidden="true" style={{ top: (nowMinutes / 60) * HOUR_H }} />
                ) : null}
                {creating !== null && dayKey(creating.day, p.tz) === dayKey(day, p.tz) ? (
                  <div
                    className="ev-create"
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: (minutesOf(creating.start, p.tz) / 60) * HOUR_H,
                      height: Math.max(((minutesOf(creating.end, p.tz) - minutesOf(creating.start, p.tz)) / 60) * HOUR_H - 2, BLOCK_MIN_H),
                      left: 2,
                      right: BLOCK_RIGHT_GAP,
                    }}
                  >
                    {t('Nuevo evento')}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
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
      {bandMore !== null ? (
        <MorePopover
          day={bandMore.day}
          occurrences={band.filter((o) => o.start < addDays(bandMore.day, 1, p.tz) && o.end > bandMore.day)}
          calendars={p.calendars}
          tz={p.tz}
          now={p.now}
          anchorRect={bandMore.rect}
          isToday={dayKey(bandMore.day, p.tz) === todayKey}
          onOpen={p.onOpen}
          onCreate={(rect) => {
            p.onCreate(bandMore.day, addDays(bandMore.day, 1, p.tz), true, rect);
            setBandMore(null);
          }}
          onClose={() => setBandMore(null)}
        />
      ) : null}
    </section>
  );
}
