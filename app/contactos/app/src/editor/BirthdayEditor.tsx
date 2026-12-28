// Editor del cumpleaños con año opcional según la libreta.
import type { Capabilities, PartialDate } from '@contactos/core';
import { t } from '../i18n/index.ts';

export function BirthdayEditor(p: {
  caps: Capabilities;
  value: PartialDate | null;
  onChange(next: PartialDate | null): void;
}) {
  const day = p.value === null ? '' : String(p.value.day === 0 ? '' : p.value.day);
  const month = p.value === null ? '' : String(p.value.month === 0 ? '' : p.value.month);
  const year = p.value === null || p.value.year === null ? '' : String(p.value.year);

  const update = (patch: { day?: string; month?: string; year?: string }) => {
    const nextDay = patch.day ?? day;
    const nextMonth = patch.month ?? month;
    const nextYear = patch.year ?? year;
    if (nextDay.trim() === '' && nextMonth.trim() === '' && nextYear.trim() === '') {
      p.onChange(null);
      return;
    }
    const dayNumber = Number.parseInt(nextDay, 10);
    const monthNumber = Number.parseInt(nextMonth, 10);
    const yearNumber = Number.parseInt(nextYear, 10);
    const parsedYear = nextYear.trim() === '' || !Number.isFinite(yearNumber) ? null : yearNumber;
    const yearValue = p.caps.birthdayWithoutYear ? parsedYear : (parsedYear ?? null);
    p.onChange({
      year: yearValue,
      month: Number.isFinite(monthNumber) ? monthNumber : 0,
      day: Number.isFinite(dayNumber) ? dayNumber : 0,
    });
  };

  return (
    <div className="editor-birthday">
      <label className="editor-field">
        <span>{t('Día')}</span>
        <input
          className="editor-input"
          type="number"
          min={1}
          max={31}
          value={day}
          onChange={(event) => update({ day: event.target.value })}
        />
      </label>
      <label className="editor-field">
        <span>{t('Mes')}</span>
        <input
          className="editor-input"
          type="number"
          min={1}
          max={12}
          value={month}
          onChange={(event) => update({ month: event.target.value })}
        />
      </label>
      <label className="editor-field">
        <span>{t('Año')}</span>
        <input
          className="editor-input"
          type="number"
          min={1}
          max={9999}
          value={year}
          onChange={(event) => update({ year: event.target.value })}
        />
      </label>
      {p.caps.birthdayWithoutYear ? <p className="editor-hint">{t('El año es opcional.')}</p> : null}
    </div>
  );
}
