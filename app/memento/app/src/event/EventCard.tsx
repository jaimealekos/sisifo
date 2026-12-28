// Ficha del evento en popover.
import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CalendarConfig, Occurrence } from '@memento/core';
import { Icon, IconButton, useFitInViewport } from '../components/index.ts';
import { calendarClass } from '../theme/index.ts';
import { t } from '../i18n/index.ts';
import { eventDateText, joinList } from './recurrenceText.ts';

const POPOVER_W = 320;
const MARGIN = 8;

/** Coloca el popover junto a la referencia sin salirse de la ventana (§4.1). */
export function popoverPosition(anchor: DOMRect, width: number): { left: number; top: number } {
  const viewportW = window.innerWidth || 1024;
  const viewportH = window.innerHeight || 768;
  let left = anchor.right + MARGIN;
  if (left + width > viewportW - MARGIN) left = anchor.left - width - MARGIN;
  left = Math.max(MARGIN, Math.min(left, viewportW - width - MARGIN));
  const top = Math.max(MARGIN, Math.min(anchor.top, viewportH - MARGIN));
  return { left, top };
}

/** «10 min antes», «1 h antes», «1 día antes». */
function alarmLabel(minutes: number): string {
  if (minutes === 0) return t('Al empezar');
  if (minutes < 60) return t('{minutes} min antes', { minutes });
  if (minutes < 1440) return t('{hours} h antes', { hours: minutes / 60 });
  const days = minutes / 1440;
  return days === 1 ? t('1 día antes') : t('{days} días antes', { days });
}

export function EventCard(p: {
  occurrence: Occurrence;
  calendar: CalendarConfig;
  tz: string;
  anchorRect: DOMRect;
  recurrenceText?: string; // regla legible de la serie; si falta, texto genérico
  onEdit(): void;
  onDuplicate(): void;
  onDelete(): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const position = popoverPosition(p.anchorRect, POPOVER_W);
  useFitInViewport(ref);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.focus();
    return () => {
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const node = ref.current;
      if (node === null || !(event.target instanceof Node) || node.contains(event.target)) return;
      // El popover del selector vive en otro portal: su clic no cierra la ficha (§8.6).
      if (event.target instanceof Element && event.target.closest('[data-floating-child]') !== null) return;
      p.onClose();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [p.onClose]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      p.onClose();
    }
  };

  const location = p.occurrence.location;
  const description = p.occurrence.description;
  const isLink = /^https?:\/\//.test(location);
  const cancelled = p.occurrence.status === 'cancelled';
  const provisional = p.occurrence.status === 'tentative';

  return createPortal(
    <div
      ref={ref}
      className={`event-card-popover ${calendarClass(p.calendar.id)}`}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={{ left: position.left, top: position.top, width: POPOVER_W }}
      onKeyDown={onKeyDown}
    >
      <div className="event-card-head">
        <span className="event-card-dot" aria-hidden="true" />
        <span className="event-card-calendar">{p.calendar.name}</span>
        {p.calendar.readOnly ? <Icon name="lock" size={12} className="event-card-lock" /> : null}
        <span className="event-card-spacer" />
        {p.calendar.readOnly ? null : (
          <>
            <IconButton icon="pencil" label={t('Editar')} shortcut="E" onClick={() => p.onEdit()} />
            <IconButton icon="copy" label={t('Duplicar')} onClick={() => p.onDuplicate()} />
            <IconButton icon="trash-2" label={t('Eliminar')} shortcut={t('Supr')} onClick={() => p.onDelete()} />
          </>
        )}
      </div>
      <h3 className={`event-card-title${cancelled ? ' is-cancelled' : ''}`} id={titleId}>
        {p.occurrence.title}
        {cancelled ? <span className="event-card-badge is-error">{t('Cancelado')}</span> : null}
        {provisional ? <span className="event-card-badge is-tentative">{t('Provisional')}</span> : null}
      </h3>
      <p className="event-card-date">{eventDateText(p.occurrence, p.tz)}</p>
      {p.occurrence.isRecurring ? (
        <p className="event-card-detail">
          <Icon name="repeat" size={16} className="event-card-detail-icon" />
          {p.recurrenceText ?? t('Se repite')}
        </p>
      ) : null}
      {location !== '' ? (
        <p className="event-card-detail">
          <Icon name="map-pin" size={16} className="event-card-detail-icon" />
          {isLink ? (
            <a href={location} target="_blank" rel="noreferrer">
              {location}
            </a>
          ) : (
            location
          )}
        </p>
      ) : null}
      {p.occurrence.alarms.length > 0 ? (
        <p className="event-card-detail">
          <Icon name="bell" size={16} className="event-card-detail-icon" />
          {joinList(p.occurrence.alarms.map((alarm) => alarmLabel(alarm.minutesBefore)))}
        </p>
      ) : null}
      {description !== '' ? (
        <p className="event-card-detail event-card-description">
          <Icon name="align-left" size={16} className="event-card-detail-icon" />
          {description}
        </p>
      ) : null}
      {p.calendar.readOnly ? (
        <p className="event-card-status">
          <Icon name="lock" size={14} />
          {t('Calendario de solo lectura')}
        </p>
      ) : null}
    </div>,
    document.body,
  );
}
