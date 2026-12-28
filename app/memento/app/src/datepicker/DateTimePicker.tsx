// Popover del selector: pestañas Inicio/Fin, calendario, horas, atajos y pie
//.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { zonedParts } from '@memento/core';
import { Button, Icon, trapTab } from '@suite/ui';
import { dayTitle, timeLabel } from '../layout/index.ts';
import { shortDay, shortDayTime } from '../event/recurrenceText.ts';
import { MonthGrid } from './MonthGrid.tsx';
import { TimeList } from './TimeList.tsx';
import { t } from '../i18n/index.ts';
import {
  durationLabel,
  moveStart,
  rangeErrorMessage,
  setDay,
  setEnd,
  setTime,
  shiftPreset,
  timeOptions,
  toggleAllDay,
  type DateRange,
  type PickerSide,
} from './rangeEdit.ts';

export interface DateTimePickerProps {
  value: DateRange;
  mode?: 'range' | 'single';
  side: PickerSide;
  tz: string;
  eventZone?: string;
  now: number;
  weekNumbers: boolean;
  anchorRect: DOMRect;
  onChange(next: DateRange): void;
  onAccept(): void;
  onCancel(): void;
  trigger: HTMLElement | null;
}

const MARGIN = 8;
const DAY_MS = 86_400_000;
const WIDTH_RANGE = 453; // --dp-w
const WIDTH_DATE = 276; // --dp-w-date
const WEEKNUM_W = 24; // --dp-weeknum-w
const HEIGHT_RANGE = 432;
const HEIGHT_DATE = 340;
const NARROW_BREAKPOINT = 469; // §12: por debajo, una sola columna
const LIVE_DELAY_MS = 300; // §11: resumen 300 ms después del último cambio

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Último día que ocupa el evento (para etiquetas de «Fin»). */
function lastDay(range: DateRange): number {
  return Math.max(range.start, range.end - 1);
}

/** Ancho del popover según el contenido y la ventana (§12). */
function pickerWidth(allDay: boolean, weekNumbers: boolean, singleColumn: boolean): number {
  const base = allDay || singleColumn ? WIDTH_DATE : WIDTH_RANGE;
  return base + (weekNumbers ? WEEKNUM_W : 0);
}

/** Alto estimado para decidir si cabe arriba o abajo (§12). */
function pickerHeight(allDay: boolean, singleColumn: boolean): number {
  if (allDay) return HEIGHT_DATE;
  return singleColumn ? 612 : HEIGHT_RANGE;
}

interface Placement {
  left: number;
  top: number;
  maxHeight: number | null;
}

/** Debajo si cabe; si no, encima; si no cabe en ninguno, el lado con más espacio (§12). */
function pickerPosition(anchor: DOMRect, width: number, height: number): Placement {
  const viewportW = window.innerWidth || 1024;
  const viewportH = window.innerHeight || 768;
  const left = Math.max(MARGIN, Math.min(anchor.left, viewportW - width - MARGIN));
  const below = anchor.bottom + 4;
  const belowSpace = viewportH - MARGIN - below;
  const aboveSpace = anchor.top - MARGIN - 4;
  if (height <= belowSpace) return { left, top: below, maxHeight: null };
  if (height <= aboveSpace) return { left, top: anchor.top - height - 4, maxHeight: null };
  if (belowSpace >= aboveSpace) return { left, top: below, maxHeight: Math.max(8, belowSpace - 8) };
  const maxHeight = Math.max(8, aboveSpace - 8);
  return { left, top: Math.max(MARGIN, anchor.top - 4 - maxHeight), maxHeight };
}

/** Ciudad legible a partir del identificador IANA. */
function cityOf(tz: string): string {
  const tail = tz.split('/').pop() ?? tz;
  return tail.replace(/_/g, ' ');
}

/** Resumen para el lector de pantalla (§11). */
function liveSummary(range: DateRange, tz: string, single: boolean): string {
  if (single) {
    return range.allDay
      ? t('Todo el día, {date}.', { date: dayTitle(range.start, tz) })
      : `${dayTitle(range.start, tz)}, ${timeLabel(range.start, tz)}.`;
  }
  const start = `${dayTitle(range.start, tz)}, ${timeLabel(range.start, tz)}`;
  const end = range.allDay
    ? t('{date}, todo el día', { date: dayTitle(lastDay(range), tz) })
    : timeLabel(range.end, tz);
  return t('Inicio {start}. Fin {end}.', { start, end });
}

export function DateTimePicker(p: DateTimePickerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tablistId = useId();
  const single = p.mode === 'single';
  const [tab, setTab] = useState<PickerSide>(p.side);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [viewportW, setViewportW] = useState(() => window.innerWidth || 1024);
  const remembered = useRef<DateRange | null>(null);
  const tabRefs = useRef(new Map<PickerSide, HTMLButtonElement>());

  const side: PickerSide = single ? 'start' : tab;
  const rangeError = rangeErrorMessage(p.value);

  // El popover se recoloca al cambiar el tamaño de la ventana (§12).
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth || 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Clic fuera: acepta. El clic en el disparador no cuenta (lo gestiona el campo).
  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const node = rootRef.current;
      if (node === null || !(event.target instanceof Node)) return;
      if (node.contains(event.target)) return;
      if (p.trigger !== null && p.trigger.contains(event.target)) return;
      p.onAccept();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [p]);

  // El resumen espera 300 ms desde el último cambio (§11).
  useEffect(() => {
    const timer = setTimeout(() => setLiveMessage(liveSummary(p.value, p.tz, single)), LIVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [p.value.start, p.value.end, p.value.allDay, p.tz, single]);

  // En modo `single` el valor es una fecha sola: `end` sigue siempre al `start`.
  const change = (next: DateRange) => p.onChange(single ? { ...next, end: next.start } : next);

  const selectDay = (day: number) => {
    setError(null);
    change(setDay(p.value, side, day, p.tz));
  };

  const pickTime = (at: number, close: boolean) => {
    if (side === 'start') {
      change(moveStart(p.value, at, p.tz));
      setNotice(null);
    } else {
      const result = setEnd(p.value, at, p.tz);
      change(result.range);
      setNotice(result.rolledToNextDay
        ? t('Termina al día siguiente ({date}).', { date: shortDay(result.range.end, p.tz) })
        : null);
    }
    setError(null);
    if (close) p.onAccept();
  };

  const applyTyped = (hour: number, minute: number, close: boolean) => {
    const result = setTime(p.value, side, hour, minute, p.tz);
    change(result.range);
    setError(null);
    if (result.normalizedFrom !== null) {
      const land = zonedParts(side === 'start' ? result.range.start : result.range.end, p.tz);
      setNotice(t('Las {time} no existen ese día por el cambio de hora. Queda a las {landing}.', {
        time: result.normalizedFrom,
        landing: `${land.hour}:${pad2(land.minute)}`,
      }));
    } else if (result.rolledToNextDay) {
      setNotice(t('Termina al día siguiente ({date}).', { date: shortDay(result.range.end, p.tz) }));
    } else {
      setNotice(null);
    }
    if (close) p.onAccept();
  };

  const setAllDay = (on: boolean) => {
    if (on) {
      if (!p.value.allDay) remembered.current = p.value;
      change(toggleAllDay(p.value, true, null, p.tz));
    } else {
      change(toggleAllDay(p.value, false, remembered.current, p.tz));
    }
    setError(null);
  };

  const preset = (kind: 'today' | 'tomorrow' | 'week') => {
    change(shiftPreset(p.value, kind, p.now, p.tz));
    setNotice(null);
  };

  const onTabsKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const next: PickerSide = tab === 'start' ? 'end' : 'start';
    setTab(next);
    tabRefs.current.get(next)?.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // Esc cierra solo el popover: no debe llegar al editor ni a los atajos globales.
      event.preventDefault();
      event.stopPropagation();
      p.onCancel();
      return;
    }
    if (event.key === 'Tab') {
      trapTab(event, rootRef.current);
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      // Acepta y deja pasar la tecla: la ficha rápida o el editor guardan.
      p.onAccept();
      return;
    }
    if (event.defaultPrevented) return;
    const inField = event.target instanceof HTMLElement && event.target.tagName === 'INPUT';
    if (event.key === 'Enter' && !inField) {
      event.preventDefault();
      event.stopPropagation();
      p.onAccept();
      return;
    }
    if (!inField && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 't') preset('today');
      else if (key === 'm') preset('tomorrow');
      else if (key === 's') preset('week');
    }
  };

  const tabValue = (which: PickerSide): string => {
    if (p.value.allDay) return shortDay(which === 'start' ? p.value.start : lastDay(p.value), p.tz);
    return shortDayTime(which === 'start' ? p.value.start : p.value.end, p.tz);
  };

  const singleColumn = viewportW < NARROW_BREAKPOINT;
  const width = pickerWidth(p.value.allDay, p.weekNumbers, singleColumn);
  const height = pickerHeight(p.value.allDay, singleColumn);
  const position = pickerPosition(p.anchorRect, width, height);
  const options = p.value.allDay ? [] : timeOptions(p.value, side, p.tz);
  const selectedAt = side === 'start' ? p.value.start : p.value.end;
  const duration =
    !p.value.allDay && p.value.end - p.value.start < DAY_MS ? durationLabel(p.value.end - p.value.start) : null;
  const eventNotice =
    p.eventZone !== undefined && p.eventZone !== p.tz
      ? t('En hora de {zone}: {start}–{end} ({date}).', {
          zone: cityOf(p.eventZone),
          start: timeLabel(p.value.start, p.eventZone),
          end: timeLabel(p.value.end, p.eventZone),
          date: shortDay(p.value.start, p.eventZone),
        })
      : null;
  const message = error ?? rangeError ?? eventNotice ?? notice;

  return createPortal(
    <div
      ref={rootRef}
      className="dp-popover"
      role="dialog"
      aria-modal="true"
      aria-label={t('Fecha y hora del evento')}
      data-floating-child=""
      style={{ left: position.left, top: position.top, width, maxHeight: position.maxHeight ?? undefined }}
      onKeyDown={onKeyDown}
    >
      {single ? null : (
        <div className="dp-tabs" role="tablist" aria-label={t('Qué cambiar')} onKeyDown={onTabsKeyDown}>
          {(['start', 'end'] as PickerSide[]).map((which) => (
            <button
              key={which}
              type="button"
              role="tab"
              id={`${tablistId}-${which}`}
              ref={(node) => {
                if (node === null) tabRefs.current.delete(which);
                else tabRefs.current.set(which, node);
              }}
              aria-selected={tab === which}
              aria-controls={`${tablistId}-panel`}
              className={`dp-tab${tab === which ? ' is-active' : ''}${which === 'end' && rangeError !== null ? ' is-error' : ''}`}
              aria-label={t('{side}, {value}', {
                side: which === 'start' ? t('Inicio') : t('Fin'),
                value: tabValue(which),
              })}
              onClick={() => setTab(which)}
            >
              <span className="dp-tab-label">
                {which === 'end' && duration !== null
                  ? t('Fin · {duration}', { duration })
                  : which === 'start' ? t('Inicio') : t('Fin')}
              </span>
              <span className="dp-tab-value">
                {which === 'end' && rangeError !== null ? (
                  <Icon name="circle-alert" size={12} className="dp-tab-error-icon" aria-hidden="true" />
                ) : null}
                <span className="dp-tab-value-text">{tabValue(which)}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <div
        className="dp-body"
        id={`${tablistId}-panel`}
        role={single ? undefined : 'tabpanel'}
        aria-labelledby={single ? undefined : `${tablistId}-${side}`}
      >
        <MonthGrid value={p.value} side={side} tz={p.tz} now={p.now} weekNumbers={p.weekNumbers} onSelectDay={selectDay} />
        {p.value.allDay ? null : (
          <>
            <span className="dp-separator" aria-hidden="true" />
            <TimeList
              label={side === 'start' ? t('Hora de inicio') : t('Hora de fin')}
              options={options}
              selectedAt={selectedAt}
              tz={p.tz}
              onChangeAt={(at) => pickTime(at, false)}
              onPickClose={(at) => pickTime(at, true)}
              onFieldApply={applyTyped}
              onParseError={() => {
                setError(t('Escribe la hora como 9:30 o 21:00.'));
                setNotice(null);
              }}
            />
          </>
        )}
      </div>

      {message !== null ? (
        <p className={`dp-message${rangeError !== null || error !== null ? ' is-error' : ''}`} role={rangeError !== null || error !== null ? 'alert' : undefined} aria-live="polite">
          <Icon name={rangeError !== null || error !== null ? 'circle-alert' : 'info'} size={14} className="dp-message-icon" />
          {message}
        </p>
      ) : null}

      <div className="dp-presets">
        <button type="button" className="dp-chip" title={t('Mover el evento a hoy (T)')} aria-label={t('Mover el evento a hoy (T)')} onClick={() => preset('today')}>
          {t('Hoy')}
        </button>
        <button type="button" className="dp-chip" title={t('Mover el evento a mañana (M)')} aria-label={t('Mover el evento a mañana (M)')} onClick={() => preset('tomorrow')}>
          {t('Mañana')}
        </button>
        <button type="button" className="dp-chip" title={t('Mover el evento una semana más tarde (S)')} aria-label={t('Mover el evento una semana más tarde (S)')} onClick={() => preset('week')}>
          {t('+1 semana')}
        </button>
      </div>

      <div className="dp-footer">
        <label className="dp-allday">
          <input type="checkbox" checked={p.value.allDay} onChange={(event) => setAllDay(event.target.checked)} />
          {t('Todo el día')}
        </label>
        <span className="dp-footer-spacer" />
        <Button variant="primary" onClick={() => p.onAccept()}>
          {t('Listo')}
        </Button>
      </div>

      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>
    </div>,
    document.body,
  );
}
