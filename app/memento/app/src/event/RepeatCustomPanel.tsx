// Panel «Personalizada» de la repetición: intervalo, unidad, días y fin
//.
import type { Weekday } from '@memento/core';
import { language, msg, t } from '../i18n/index.ts';
import { MAX_COUNT, MAX_INTERVAL, type EndMode, type RepeatFields, type RepeatUnit } from './repeatRule.ts';

const WEEKDAY_ORDER: Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const WEEKDAY_LETTERS_ES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const WEEKDAY_LETTERS_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_FULL: Record<Weekday, string> = {
  MO: msg('lunes'), TU: msg('martes'), WE: msg('miércoles'), TH: msg('jueves'),
  FR: msg('viernes'), SA: msg('sábado'), SU: msg('domingo'),
};

export function RepeatCustomPanel(p: {
  fields: RepeatFields;
  onChange(fields: RepeatFields): void;
}) {
  const { fields } = p;
  const set = (partial: Partial<RepeatFields>) => p.onChange({ ...fields, ...partial });

  const toggleDay = (day: Weekday) => {
    if (fields.days.includes(day) && fields.days.length === 1) return;
    const next = fields.days.includes(day) ? fields.days.filter((d) => d !== day) : [...fields.days, day];
    set({ days: WEEKDAY_ORDER.filter((d) => next.includes(d)) });
  };

  const endRadio = (mode: EndMode) => (
    <input
      type="radio"
      name="repeat-end"
      checked={fields.endMode === mode}
      onChange={() => set({ endMode: mode })}
    />
  );

  return (
    <div className="event-sheet-repeat">
      <div className="event-sheet-repeat-row">
        <span>{t('Cada')}</span>
        <input
          className="event-sheet-number"
          type="number"
          min={1}
          max={MAX_INTERVAL}
          aria-label={t('Intervalo')}
          value={fields.interval}
          onChange={(event) => set({ interval: event.target.value })}
        />
        <select
          className="event-sheet-unit"
          aria-label={t('Unidad')}
          value={fields.unit}
          onChange={(event) => set({ unit: event.target.value as RepeatUnit })}
        >
          <option value="DAILY">{t('días')}</option>
          <option value="WEEKLY">{t('semanas')}</option>
          <option value="MONTHLY">{t('meses')}</option>
          <option value="YEARLY">{t('años')}</option>
        </select>
      </div>
      {fields.unit === 'WEEKLY' ? (
        <div className="event-sheet-repeat-days">
          {WEEKDAY_ORDER.map((day, index) => (
            <button
              key={day}
              type="button"
              className={`event-sheet-day${fields.days.includes(day) ? ' is-on' : ''}`}
              aria-pressed={fields.days.includes(day)}
              aria-label={t(WEEKDAY_FULL[day])}
              onClick={() => toggleDay(day)}
            >
              {(language() === 'en' ? WEEKDAY_LETTERS_EN : WEEKDAY_LETTERS_ES)[index]}
            </button>
          ))}
        </div>
      ) : null}
      <div className="event-sheet-repeat-end">
        <span>{t('Fin')}</span>
        <label>
          {endRadio('never')}
          {t('Nunca')}
        </label>
        <label>
          {endRadio('until')}
          {t('El')}
          <input
            type="text"
            aria-label={t('Fin de repetición')}
            value={fields.until}
            placeholder={t('AAAA-MM-DD')}
            onChange={(event) => set({ until: event.target.value })}
          />
        </label>
        <label>
          {endRadio('count')}
          {t('Tras')}
          <input
            type="number"
            min={1}
            max={MAX_COUNT}
            aria-label={t('Número de veces')}
            value={fields.count}
            onChange={(event) => set({ count: event.target.value })}
          />
          {t('veces')}
        </label>
      </div>
    </div>
  );
}
