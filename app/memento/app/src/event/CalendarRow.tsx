// Fila del calendario de la ficha de evento.
import type { CalendarConfig } from '@memento/core';
import { Icon } from '../components/index.ts';
import { t } from '../i18n/index.ts';

function CalendarOptions(p: { label: string; calendars: CalendarConfig[] }) {
  if (p.calendars.length === 0) return null;
  return (
    <optgroup label={p.label}>
      {p.calendars.map((calendar) => (
        <option key={calendar.id} value={calendar.id}>
          {calendar.name}
        </option>
      ))}
    </optgroup>
  );
}

export function CalendarRow(p: {
  calendars: CalendarConfig[];
  value: string;
  onChange(calendarId: string): void;
}) {
  return (
    <div className="event-sheet-row">
      <span className="event-sheet-dot" aria-hidden="true" />
      <span className="event-sheet-value event-sheet-select">
        <select
          className="event-sheet-field"
          aria-label={t('Calendario')}
          value={p.value}
          onChange={(event) => p.onChange(event.target.value)}
        >
          <CalendarOptions label={t('Míos')} calendars={p.calendars.filter((calendar) => calendar.group === 'mine')} />
          <CalendarOptions label={t('Compartidos')} calendars={p.calendars.filter((calendar) => calendar.group === 'shared')} />
        </select>
        <Icon name="chevron-down" size={14} className="event-sheet-select-chevron" aria-hidden="true" />
      </span>
    </div>
  );
}
