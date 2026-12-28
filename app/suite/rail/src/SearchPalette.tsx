// Cuadro de «Buscar en todo»: campo con icono, grupos por app en el orden del rail y
// navegación con flechas que cruza grupos y da la vuelta.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Icon } from '@suite/ui';
import { AppIcon } from './AppIcon.tsx';
import type { SearchResult } from '../../src/suite-contract.ts';
import type { RailAppState, SisifoBridge } from '../../src/suite-preload.ts';
import { useSearch, type SearchClock } from './use-search.ts';
import { t } from './i18n/index.ts';

export interface SearchPaletteProps {
  apps: ReadonlyArray<Pick<RailAppState, 'id' | 'name' | 'icon'>>;
  bridge: Pick<SisifoBridge, 'search' | 'onSearchPart' | 'openResult'>;
  onActivate: (id: string) => void;
  onClose: () => void;
  onOverlay?: (on: boolean) => void;
  /** Reloj inyectable para las pruebas. */
  clock?: SearchClock;
}

interface FlatItem {
  app: Pick<RailAppState, 'id' | 'name' | 'icon'>;
  result: SearchResult;
}

export function SearchPalette({ apps, bridge, onActivate, onClose, onOverlay, clock }: SearchPaletteProps) {
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (index: number): string => `${baseId}-option-${index}`;
  const [previous] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const inputRef = useRef<HTMLInputElement>(null);
  const { query, setQuery, status, results, failed, pending } = useSearch({ bridge, clock });
  const [active, setActive] = useState(0);

  useEffect(() => {
    onOverlay?.(true);
    return () => onOverlay?.(false);
  }, [onOverlay]);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      if (previous !== null && previous.isConnected) previous.focus();
    };
  }, [previous]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  const groups = useMemo(() => {
    let index = 0;
    return apps.flatMap((app) => {
      const appResults = results[app.id] ?? [];
      const appFailed = failed[app.id] === true;
      if (appResults.length === 0 && !appFailed) return [];
      const rows = appResults.map((result) => ({ result, index: index++ }));
      return [{ app, failed: appFailed, rows }];
    });
  }, [apps, results, failed]);

  const flat = useMemo<FlatItem[]>(
    () =>
      groups.flatMap((group) =>
        group.rows.map((row) => ({ app: group.app, result: row.result })),
      ),
    [groups],
  );

  useEffect(() => {
    if (flat.length === 0) {
      if (active !== 0) setActive(0);
    } else if (active >= flat.length) {
      setActive(flat.length - 1);
    }
  }, [active, flat.length]);

  useEffect(() => {
    document.getElementById(`${baseId}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, baseId]);

  const text = query.trim();
  const searching = status === 'debouncing' || status === 'searching';
  const shortQuery = text.length < 2;
  const noResults = !shortQuery && !searching && status === 'done' && groups.length === 0;
  const hasGroups = groups.length > 0;
  const activeItem = flat[active];

  const open = (item: FlatItem): void => {
    onClose();
    onActivate(item.app.id);
    bridge.openResult(item.app.id, item.result.id);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Tab') {
      // El campo es el único control: el foco no sale de él.
      event.preventDefault();
      return;
    }
    if (flat.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => (current + 1) % flat.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) => (current - 1 + flat.length) % flat.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActive(flat.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeItem !== undefined) open(activeItem);
    }
  };

  /** Pulsar fuera cierra; pulsar dentro no quita el foco del campo. */
  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) onClose();
    if (event.target !== inputRef.current) event.preventDefault();
  };

  return (
    <div className="search-layer" onKeyDown={onKeyDown} onMouseDown={onMouseDown}>
      <div className="search-palette" role="dialog" aria-label={t('Buscar en todo')}>
        <div className="search-field">
          <Icon name="search" size={16} strokeWidth={2} className="search-field-icon" />
          <input
            ref={inputRef}
            className="search-input"
            type="text"
            role="combobox"
            aria-label={t('Buscar en todo')}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={flat.length > 0}
            aria-activedescendant={
              flat.length > 0 && active >= 0 && active < flat.length ? optionId(active) : undefined
            }
            placeholder={t('Buscar en todo')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div id={listId} role="listbox" aria-label={t('Resultados')} className="search-results">
          {shortQuery ? (
            <p className="search-message" role="status">
              {t('Escribe al menos dos caracteres')}
            </p>
          ) : status === 'error' ? (
            <p className="search-message" role="alert">
              {t('No se pudo buscar.')}
            </p>
          ) : noResults ? (
            <p className="search-message" role="status">
              {t('Sin resultados')}
            </p>
          ) : searching && !hasGroups ? (
            <p className="search-message" role="status">
              {t('Buscando…')}
            </p>
          ) : (
            groups.map((group) => {
              const titleId = `${baseId}-group-${group.app.id}`;
              return (
                <div
                  key={group.app.id}
                  className="search-group"
                  role="group"
                  aria-labelledby={titleId}
                >
                  <div className="search-group-title" id={titleId}>
                    <AppIcon name={group.app.icon} size={16} className="search-group-icon" />
                    <span>{group.app.name}</span>
                  </div>
                  {group.failed ? (
                    <p className="search-group-error" role="status">
                      {t('No se pudo buscar en {app}', { app: group.app.name })}
                    </p>
                  ) : null}
                  {group.rows.map((row) => {
                    const item = flat[row.index]!;
                    const selected = row.index === active;
                    return (
                      <div
                        key={`${group.app.id}-${row.result.id}-${row.index}`}
                        id={optionId(row.index)}
                        className={`search-row${selected ? ' is-active' : ''}`}
                        role="option"
                        aria-selected={selected}
                        onMouseMove={() => setActive(row.index)}
                        onClick={() => open(item)}
                      >
                        <span className="search-row-title">{row.result.title}</span>
                        {row.result.detail !== '' ? (
                          <span className="search-row-detail">{row.result.detail}</span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
        {searching && hasGroups ? (
          <p className="search-progress" role="status">
            {t('Buscando…')}
          </p>
        ) : null}
        {pending.length > 0 ? (
          <span className="sr-only" aria-live="polite">
            {t('Buscando en {count} apps', { count: pending.length })}
          </span>
        ) : null}
      </div>
    </div>
  );
}
