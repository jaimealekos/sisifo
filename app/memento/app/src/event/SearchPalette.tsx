// Buscador (Ctrl+K).
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { zonedParts } from '@memento/core';
import type { CalendarConfig, Occurrence } from '@memento/core';
import { Icon } from '../components/index.ts';
import { calendarClass } from '../theme/index.ts';
import { timeLabel } from '../layout/index.ts';
import { t } from '../i18n/index.ts';
import { shortDay } from './recurrenceText.ts';

const SEARCH_DELAY_MS = 150;
const GROUP_LIMIT = 6;

/** Quita las tildes para comparar (búsqueda insensible a mayúsculas y tildes). */
function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

/** Resalta la coincidencia sin distinguir mayúsculas ni tildes. */
function highlight(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (needle === '') return text;
  const index = fold(text).indexOf(fold(needle));
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark className="search-mark">{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  );
}

/** «vie 16 oct · 21:00»; con el año si es de otro año. */
function whenText(o: Occurrence, tz: string, now: number): string {
  const start = zonedParts(o.start, tz);
  const current = zonedParts(now, tz);
  const day = `${shortDay(o.start, tz)}${start.year !== current.year ? ` ${start.year}` : ''}`;
  return o.allDay ? `${day} · ${t('Todo el día')}` : `${day} ${timeLabel(o.start, tz)}`;
}

export function SearchPalette(p: {
  search(q: string): Promise<Occurrence[]>;
  calendars: Map<string, CalendarConfig>;
  tz: string;
  now: number;
  onPick(o: Occurrence): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Occurrence[]>([]);
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      p.search(query).then(
        (found) => {
          if (cancelled) return;
          setResults(found);
          setSelected(0);
          setExpanded(false);
          setError(null);
        },
        (cause: unknown) => {
          if (cancelled) return;
          setResults([]);
          setError(cause instanceof Error ? cause.message : t('No se pudo buscar. Inténtalo de nuevo.'));
        },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, p.search]);

  const upcoming: Occurrence[] = [];
  const past: Occurrence[] = [];
  for (const occurrence of results) {
    if (occurrence.end < p.now) past.push(occurrence);
    else upcoming.push(occurrence);
  }
  const shownUpcoming = expanded ? upcoming : upcoming.slice(0, GROUP_LIMIT);
  const shownPast = expanded ? past : past.slice(0, GROUP_LIMIT);
  const visible = [...shownUpcoming, ...shownPast];
  const hidden = upcoming.length - shownUpcoming.length + past.length - shownPast.length;

  const pick = (index: number) => {
    const occurrence = visible[index];
    if (occurrence !== undefined) p.onPick(occurrence);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected((current) => Math.min(current + 1, visible.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(selected);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      p.onClose();
    }
  };

  const row = (occurrence: Occurrence, index: number) => {
    const calendar = p.calendars.get(occurrence.calendarId);
    const isPast = occurrence.end < p.now;
    return (
      <div
        key={occurrence.key}
        id={`${listId}-${index}`}
        role="option"
        aria-selected={index === selected}
        className={`search-row${index === selected ? ' is-selected' : ''}${calendar !== undefined ? ` ${calendarClass(calendar.id)}` : ''}`}
        onMouseMove={() => setSelected(index)}
        onMouseDown={(event) => {
          event.preventDefault();
          pick(index);
        }}
      >
        <span className="search-dot" aria-hidden="true" />
        <span className={`search-title${isPast ? ' is-past' : ''}`}>{highlight(occurrence.title, query)}</span>
        <span className="search-when">{whenText(occurrence, p.tz, p.now)}</span>
      </div>
    );
  };

  return createPortal(
    <div
      className="palette-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) p.onClose();
      }}
    >
      <div className="search-palette" role="dialog" aria-label={t('Buscar')}>
        <div className="search-field">
          <Icon name="search" size={18} className="search-icon" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={t('Buscar')}
            aria-expanded={visible.length > 0}
            aria-controls={listId}
            aria-activedescendant={visible.length > 0 ? `${listId}-${selected}` : undefined}
            placeholder={t('Buscar eventos, fechas o comandos…')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        <p className="search-count sr-only" aria-live="polite">
          {results.length > 0
            ? (results.length === 1 ? t('1 resultado') : t('{count} resultados', { count: results.length }))
            : ''}
        </p>
        {error !== null ? (
          <p className="search-empty">{error}</p>
        ) : visible.length === 0 ? (
          query.trim() === '' ? null : (
            <p className="search-empty">{t('Nada coincide con «{query}».', { query })}</p>
          )
        ) : (
          <div className="search-list" role="listbox" id={listId} aria-label={t('Resultados')}>
            {upcoming.length > 0 ? <div className="search-group" role="presentation">{t('Próximos')}</div> : null}
            {shownUpcoming.map((occurrence, index) => row(occurrence, index))}
            {past.length > 0 ? <div className="search-group" role="presentation">{t('Pasados')}</div> : null}
            {shownPast.map((occurrence, index) => row(occurrence, shownUpcoming.length + index))}
            {hidden > 0 ? (
              <button type="button" className="search-more" onClick={() => setExpanded(true)}>
                {t('Ver {count} más', { count: hidden })}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
