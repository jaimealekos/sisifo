// Vista agenda: días con eventos en 30 días.
import { addDays, dayKey, startOfDay } from '@memento/core';
import type { CalendarConfig, Occurrence } from '@memento/core';
import { calendarClass } from '../theme/index.ts';
import { groupByDay, relativeDayLabel, timeLabel, viewRange } from '../layout/index.ts';
import { Button, Icon } from '../components/index.ts';
import { locale, t } from '../i18n/index.ts';
import type { ViewProps } from './index.ts';

/** «viernes 9 de octubre» (sin año ni coma, §3.3). */
function longDayTitle(day: number, tz: string): string {
  const text = new Intl.DateTimeFormat(locale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: tz,
  }).format(new Date(day));
  return text.replace(/,/g, '');
}

/** «9:30–10:30», «Todo el día» o «Día 2 de 3» para eventos de varios días. */
function agendaTime(o: Occurrence, day: number, tz: string): string {
  if (o.allDay) return t('Todo el día');
  const dayStart = startOfDay(day, tz);
  const dayEnd = addDays(dayStart, 1, tz);
  if (o.start < dayStart || o.end > dayEnd) {
    const total = Math.round((startOfDay(o.end - 1, tz) - startOfDay(o.start, tz)) / 86_400_000) + 1;
    const index = Math.round((dayStart - startOfDay(o.start, tz)) / 86_400_000) + 1;
    return t('Día {index} de {total}', { index, total });
  }
  return `${timeLabel(o.start, tz)}–${timeLabel(o.end, tz)}`;
}

export function AgendaView(p: ViewProps) {
  const range = viewRange('agenda', p.anchor, p.tz);
  const groups = groupByDay(p.occurrences, range, p.tz);
  const todayKey = dayKey(p.now, p.tz);

  if (groups.length === 0) {
    return (
      <section className="view view-agenda is-empty" aria-label={t('Agenda')}>
        <Icon name="calendar" size={32} strokeWidth={1.5} />
        <p className="agenda-empty-text">{t('No hay eventos en los próximos 30 días.')}</p>
        <Button
          variant="secondary"
          icon="plus"
          onClick={() => p.onCreate(p.now, p.now + 3_600_000, false, new DOMRect())}
        >
          {t('Nuevo evento')}
        </Button>
      </section>
    );
  }

  // Hoy siempre aparece, en su sitio cronológico, aunque no tenga eventos.
  if (p.now >= range.start && p.now < range.end && !groups.some((group) => group.key === todayKey)) {
    const todayStart = startOfDay(p.now, p.tz);
    const index = groups.findIndex((group) => group.day > todayStart);
    groups.splice(index === -1 ? groups.length : index, 0, { key: todayKey, day: todayStart, items: [] });
  }

  return (
    <section className="view view-agenda" aria-label={t('Agenda')}>
      <div className="agenda-column">
        {groups.map((group) => (
          <section className="agenda-day" key={group.key} aria-labelledby={`agenda-${group.key}`}>
            <h2 className="agenda-day-head" id={`agenda-${group.key}`}>
              <DayHeading day={group.day} now={p.now} tz={p.tz} isToday={group.key === todayKey} />
            </h2>
            {group.items.length === 0 ? (
              <p className="agenda-empty-row">{t('Nada más por hoy.')}</p>
            ) : (
              <ul className="agenda-list" role="list">
                {group.items.map((o) => (
                  <li key={`${o.key}-${group.key}`}>
                    <AgendaRow
                      occurrence={o}
                      calendar={p.calendars.get(o.calendarId)}
                      day={group.day}
                      now={p.now}
                      tz={p.tz}
                      onOpen={p.onOpen}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}

function DayHeading(p: { day: number; now: number; tz: string; isToday: boolean }) {
  if (p.isToday) {
    return (
      <>
        <span className="agenda-day-today">{t('Hoy')}</span>
        <span className="agenda-day-date">· {longDayTitle(p.day, p.tz)}</span>
      </>
    );
  }
  const relative = relativeDayLabel(p.day, p.now, p.tz);
  if (relative === t('Mañana')) {
    return (
      <>
        <span className="agenda-day-name">{t('Mañana')}</span>
        <span className="agenda-day-date">· {longDayTitle(p.day, p.tz)}</span>
      </>
    );
  }
  return <span className="agenda-day-name">{longDayTitle(p.day, p.tz)}</span>;
}

function AgendaRow(p: {
  occurrence: Occurrence;
  calendar: CalendarConfig | undefined;
  day: number;
  now: number;
  tz: string;
  onOpen(o: Occurrence, anchorRect: DOMRect): void;
}) {
  const past = p.occurrence.end <= p.now;
  const highlighted = p.calendar?.highlighted === true;
  const detail = [p.occurrence.location, p.calendar?.name].filter((value) => value !== undefined && value !== '').join(' · ');
  return (
    <button
      type="button"
      className={`agenda-row ${calendarClass(p.occurrence.calendarId)}${past ? ' is-past' : ''}${highlighted ? ' is-highlighted' : ''}`}
      aria-haspopup="dialog"
      aria-label={`${p.occurrence.title}, ${agendaTime(p.occurrence, p.day, p.tz)}${
        p.calendar ? t(', calendario {name}', { name: p.calendar.name }) : ''
      }${highlighted ? t(', destacado') : ''}`}
      onClick={(e) => p.onOpen(p.occurrence, e.currentTarget.getBoundingClientRect())}
    >
      <span className="agenda-time">{agendaTime(p.occurrence, p.day, p.tz)}</span>
      <span className="agenda-dot" aria-hidden="true" />
      <span className="agenda-body">
        <span className="agenda-title">{p.occurrence.title}</span>
        {detail !== '' ? <span className="agenda-detail">{detail}</span> : null}
      </span>
    </button>
  );
}
