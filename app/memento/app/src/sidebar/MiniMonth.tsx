// Mini-mes de la columna: 6 semanas, hoy en círculo, densidad y números de semana
//.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { dayKey, zonedParts } from '@memento/core';
import { IconButton } from '../components/index.ts';
import { dayTitle, monthMatrix, monthTitle } from '../layout/index.ts';
import { language, t } from '../i18n/index.ts';

const WEEKDAYS_ES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const WEEKDAYS_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const CELL_COUNT = 42;

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** «octubre de 2026» a partir de «Octubre 2026». */
function monthLabel(anchor: number, tz: string): string {
  const title = monthTitle(anchor, tz);
  const space = title.indexOf(' ');
  if (space < 0) return title.toLowerCase();
  const month = title.slice(0, space);
  return t('{month} de {year}', {
    month: language() === 'en' ? month : lowerFirst(month),
    year: title.slice(space + 1),
  });
}

export function MiniMonth(p: {
  anchor: number;
  miniAnchor: number;
  now: number;
  tz: string;
  density: Record<string, string[]>;
  weekNumbers: boolean;
  onPickDay(day: number): void;
  onMiniMonthStep(delta: number): void;
}) {
  const { weeks } = monthMatrix(p.miniAnchor, p.now, p.tz);
  const days = weeks.flatMap((week) => week.days);
  const anchorKey = dayKey(p.anchor, p.tz);
  const todayIndex = days.findIndex((cell) => cell.isToday);
  const selectedIndex = days.findIndex((cell) => cell.key === anchorKey);
  const initial = todayIndex >= 0 ? todayIndex : selectedIndex >= 0 ? selectedIndex : 0;

  const [focused, setFocused] = useState(initial);
  const cells = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setFocused(initial);
  }, [initial]);

  const focusCell = (index: number) => {
    const clamped = Math.max(0, Math.min(index, CELL_COUNT - 1));
    setFocused(clamped);
    cells.current[clamped]?.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const weekStart = Math.floor(focused / 7) * 7;
    if (event.key === 'Home') {
      event.preventDefault();
      focusCell(weekStart);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusCell(weekStart + 6);
    } else if (event.key in step) {
      event.preventDefault();
      focusCell(focused + (step[event.key] ?? 0));
    } else if (event.key === 'Enter' || event.key === ' ') {
      const cell = days[focused];
      if (cell !== undefined) {
        event.preventDefault();
        p.onPickDay(cell.day);
      }
    }
  };

  const clampedFocused = Math.max(0, Math.min(focused, CELL_COUNT - 1));

  return (
    <section className="mini" aria-label={t('Mini calendario')}>
      <header className="mini-header">
        <span className="mini-title">{monthTitle(p.miniAnchor, p.tz)}</span>
        <IconButton icon="chevron-left" size="sm" label={t('Mes anterior')} onClick={() => p.onMiniMonthStep(-1)} />
        <IconButton icon="chevron-right" size="sm" label={t('Mes siguiente')} onClick={() => p.onMiniMonthStep(1)} />
      </header>
      <div
        className={`mini-grid${p.weekNumbers ? ' has-week-numbers' : ''}`}
        role="grid"
        aria-label={t('Mini calendario, {month}', { month: monthLabel(p.miniAnchor, p.tz) })}
        onKeyDown={onKeyDown}
      >
        <div className="mini-row mini-weekdays" role="row">
          {p.weekNumbers ? <span className="mini-weekday-spacer" role="columnheader" aria-label={t('Semana')} /> : null}
          {(language() === 'en' ? WEEKDAYS_EN : WEEKDAYS_ES).map((initial, index) => (
            <span className="mini-weekday" role="columnheader" key={index}>
              {initial}
            </span>
          ))}
        </div>
        {weeks.map((week, weekIndex) => (
          <div className="mini-row" role="row" key={week.isoWeek}>
            {p.weekNumbers ? (
              <span className="mini-weeknum" role="rowheader" title={t('Semana {week}', { week: week.isoWeek })}>
                {week.isoWeek}
              </span>
            ) : null}
            {week.days.map((cell, dayIndex) => {
              const index = weekIndex * 7 + dayIndex;
              const colors = (p.density[cell.key] ?? []).slice(0, 3);
              const classes = [
                'mini-cell',
                cell.inMonth ? 'is-month' : 'is-out',
                cell.isToday ? 'is-today' : '',
                cell.key === anchorKey ? 'is-selected' : '',
              ]
                .filter((name) => name.length > 0)
                .join(' ');
              return (
                <button
                  key={cell.key}
                  ref={(node) => {
                    cells.current[index] = node;
                  }}
                  type="button"
                  role="gridcell"
                  className={classes}
                  tabIndex={index === clampedFocused ? 0 : -1}
                  aria-label={language() === 'en'
                    ? dayTitle(cell.day, p.tz)
                    : lowerFirst(dayTitle(cell.day, p.tz))}
                  aria-current={cell.isToday ? 'date' : undefined}
                  aria-selected={cell.key === anchorKey}
                  onFocus={() => setFocused(index)}
                  onClick={() => p.onPickDay(cell.day)}
                >
                  <span className="mini-num">{zonedParts(cell.day, p.tz).day}</span>
                  {colors.length > 0 ? (
                    <span className="mini-dots" aria-hidden="true">
                      {colors.map((color, colorIndex) => (
                        <span className="mini-dot" key={colorIndex} style={{ background: color }} />
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
