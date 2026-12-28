// Barra, fila o bloque de un evento con sus estados.
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { CalendarConfig, Occurrence } from '@memento/core';
import { calendarClass } from '../theme/index.ts';
import { rangeLabel, timeLabel } from '../layout/index.ts';
import { t } from '../i18n/index.ts';

export type EventVariant = 'row' | 'bar' | 'block';

export interface EventChipProps {
  occurrence: Occurrence;
  calendar: CalendarConfig | undefined;
  tz: string;
  now: number;
  variant: EventVariant;
  selected?: boolean;
  dragging?: boolean;
  past?: boolean;
  continuesBefore?: boolean;
  continuesAfter?: boolean;
  conflict?: boolean;
  compact?: boolean;
  col?: number;
  span?: number;
  style?: CSSProperties;
  onOpen(o: Occurrence, anchorRect: DOMRect): void;
  onPointerDown?(e: ReactPointerEvent<HTMLButtonElement>): void;
  onDoubleClick?(e: ReactMouseEvent<HTMLButtonElement>): void;
}

/** «título, intervalo, calendario, estado» para el `aria-label` (§11). */
export function eventChipLabel(
  o: Occurrence,
  calendar: CalendarConfig | undefined,
  tz: string,
  now: number,
  conflict = false,
): string {
  const parts = [o.title, rangeLabel(o, tz)];
  if (calendar !== undefined) parts.push(t('calendario {name}', { name: calendar.name }));
  if (calendar?.highlighted === true) parts.push(t('destacado'));
  if (o.status === 'cancelled') parts.push(t('cancelado'));
  else if (o.status === 'tentative') parts.push(t('provisional'));
  else if (o.end <= now) parts.push(t('pasado'));
  if (conflict) parts.push(t('en conflicto'));
  return parts.join(', ');
}

export function EventChip(p: EventChipProps) {
  const readOnly = p.calendar?.readOnly === true || p.occurrence.readOnly;
  const highlighted = p.calendar?.highlighted === true;
  const past = p.past === true || p.occurrence.end <= p.now;
  const classes = [
    'ev',
    `ev-${p.variant}`,
    calendarClass(p.occurrence.calendarId),
    p.compact === true ? 'is-compact' : '',
    highlighted ? 'is-highlighted' : '',
    p.selected === true ? 'is-selected' : '',
    p.dragging === true ? 'is-dragging' : '',
    past ? 'is-past' : '',
    p.occurrence.status === 'cancelled' ? 'is-cancelled' : '',
    p.occurrence.status === 'tentative' ? 'is-tentative' : '',
    p.continuesBefore === true ? 'cont-l' : '',
    p.continuesAfter === true ? 'cont-r' : '',
    readOnly ? 'is-readonly' : '',
  ]
    .filter((name) => name.length > 0)
    .join(' ');

  const time = p.occurrence.allDay ? '' : timeLabel(p.occurrence.start, p.tz);
  const interval = `${timeLabel(p.occurrence.start, p.tz)}–${timeLabel(p.occurrence.end, p.tz)}`;

  return (
    <button
      type="button"
      className={classes}
      style={p.style}
      data-col={p.col}
      data-span={p.span}
      data-readonly={readOnly ? 'true' : 'false'}
      aria-haspopup="dialog"
      aria-label={eventChipLabel(p.occurrence, p.calendar, p.tz, p.now, p.conflict === true)}
      onClick={(e) => p.onOpen(p.occurrence, e.currentTarget.getBoundingClientRect())}
      onPointerDown={p.onPointerDown}
      onDoubleClick={p.onDoubleClick}
    >
      {p.variant === 'row' ? (
        <>
          {highlighted ? null : <span className="ev-dot" aria-hidden="true" />}
          {time !== '' ? <span className="ev-time">{time}</span> : null}
          <span className="ev-title">{p.occurrence.title}</span>
        </>
      ) : p.variant === 'bar' ? (
        <>
          {time !== '' ? <span className="ev-time">{time}</span> : null}
          <span className="ev-title">{p.occurrence.title}</span>
        </>
      ) : p.compact === true ? (
        <>
          <span className="ev-block-title">{p.occurrence.title}</span>
          {p.occurrence.allDay ? null : <span className="ev-block-time"> · {time}</span>}
        </>
      ) : (
        <>
          <span className="ev-block-title">{p.occurrence.title}</span>
          <span className="ev-block-time">{interval}</span>
          {p.occurrence.location !== '' ? <span className="ev-block-loc">{p.occurrence.location}</span> : null}
        </>
      )}
      {p.conflict === true ? <span className="ev-conflict" aria-hidden="true" /> : null}
    </button>
  );
}
