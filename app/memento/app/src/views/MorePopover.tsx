// Popover «+N más» de un día del mes.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { zonedParts } from '@memento/core';
import type { CalendarConfig, Occurrence } from '@memento/core';
import { dayTitle, isMultiDayOrAllDay } from '../layout/index.ts';
import { IconButton, useFitInViewport } from '../components/index.ts';
import { EventChip } from './EventChip.tsx';
import { language, locale, t } from '../i18n/index.ts';

const WIDTH = 280; // --day-popover-w
const MARGIN = 8;

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** «viernes 9» */
function shortDay(day: number, tz: string): string {
  const p = zonedParts(day, tz);
  const weekday = new Intl.DateTimeFormat(locale(), { weekday: 'long', timeZone: tz }).format(new Date(day));
  return `${weekday} ${p.day}`;
}

function dayAria(day: number, tz: string): string {
  const title = dayTitle(day, tz);
  return language() === 'en' ? title : lowerFirst(title);
}

export function MorePopover(p: {
  day: number;
  occurrences: Occurrence[];
  calendars: Map<string, CalendarConfig>;
  tz: string;
  now: number;
  anchorRect: DOMRect;
  isToday: boolean;
  onOpen(o: Occurrence, anchorRect: DOMRect): void;
  onCreate(anchorRect: DOMRect): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFitInViewport(ref);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const node = ref.current;
      if (node !== null && event.target instanceof Node && !node.contains(event.target)) p.onClose();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [p.onClose]);

  const viewportW = window.innerWidth || 1024;
  const left = Math.max(MARGIN, Math.min(p.anchorRect.left - 1, viewportW - WIDTH - MARGIN));
  const top = Math.max(MARGIN, p.anchorRect.top - 1);

  return createPortal(
    <div
      ref={ref}
      className="day-popover"
      role="dialog"
      aria-label={t('Eventos del {date}', { date: dayAria(p.day, p.tz) })}
      style={{ left, top, width: WIDTH }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          p.onClose();
        }
      }}
    >
      <div className="day-popover-head">
        <h2 className={p.isToday ? 'is-today' : undefined}>{shortDay(p.day, p.tz)}</h2>
        <span className="day-popover-spacer" />
        <IconButton icon="plus" size="sm" label={t('Nuevo evento este día')} onClick={() => p.onCreate(p.anchorRect)} />
        <IconButton icon="x" size="sm" label={t('Cerrar (Esc)')} onClick={() => p.onClose()} />
      </div>
      <div className="day-popover-list">
        {p.occurrences.map((o) => (
          <EventChip
            key={o.key}
            occurrence={o}
            calendar={p.calendars.get(o.calendarId)}
            tz={p.tz}
            now={p.now}
            variant={isMultiDayOrAllDay(o, p.tz) ? 'bar' : 'row'}
            onOpen={p.onOpen}
          />
        ))}
      </div>
    </div>,
    document.body,
  );
}
