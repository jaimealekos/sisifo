// Filas de avisos de la ficha de evento.
import type { Alarm } from '@memento/core';
import { Icon, IconButton } from '../components/index.ts';
import { msg, t } from '../i18n/index.ts';

export const MAX_ALARMS = 5;
export const DEFAULT_ALARM_MINUTES = 10;

const ALARM_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: msg('Al empezar') },
  { value: 5, label: msg('5 min antes') },
  { value: 10, label: msg('10 min antes') },
  { value: 15, label: msg('15 min antes') },
  { value: 30, label: msg('30 min antes') },
  { value: 60, label: msg('1 h antes') },
  { value: 1440, label: msg('1 día antes') },
];

export function AlarmRows(p: {
  alarms: Alarm[];
  onChange(alarms: Alarm[]): void;
}) {
  return (
    <>
      {p.alarms.map((alarm, index) => (
        <div className="event-sheet-row" key={index}>
          {index === 0 ? (
            <Icon name="bell" size={16} className="event-sheet-row-icon" aria-hidden="true" />
          ) : (
            <span className="event-sheet-row-icon" aria-hidden="true" />
          )}
          <span className="event-sheet-value event-sheet-select">
            <select
              className="event-sheet-field"
              aria-label={t('Aviso {number}', { number: index + 1 })}
              value={alarm.minutesBefore}
              onChange={(event) => {
                const minutes = Number(event.target.value);
                p.onChange(p.alarms.map((item, i) => (i === index ? { minutesBefore: minutes } : item)));
              }}
            >
              {ALARM_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.label)}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" size={14} className="event-sheet-select-chevron" aria-hidden="true" />
          </span>
          <IconButton
            icon="x"
            label={t('Quitar aviso {number}', { number: index + 1 })}
            onClick={() => p.onChange(p.alarms.filter((_, i) => i !== index))}
          />
        </div>
      ))}

      {p.alarms.length < MAX_ALARMS ? (
        <button
          type="button"
          className="event-sheet-add"
          onClick={() => p.onChange([...p.alarms, { minutesBefore: DEFAULT_ALARM_MINUTES }])}
        >
          <Icon name="bell" size={16} className="event-sheet-row-icon" aria-hidden="true" />
          {t('Añadir aviso')}
        </button>
      ) : null}
    </>
  );
}
