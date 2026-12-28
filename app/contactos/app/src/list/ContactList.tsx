// Lista virtualizada de contactos con búsqueda arriba.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { ContactEntry } from './grouping.ts';
import { layoutEntries, revealContact, visibleRows } from './virtual.ts';
import { ContactRow } from './ContactRow.tsx';

const FALLBACK_HEIGHT = 600;

export function ContactList(p: {
  entries: ContactEntry[];
  selectedKey: string | null;
  showAccount: boolean;
  query: string;
  onQueryChange(value: string): void;
  onSelect(key: string): void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(FALLBACK_HEIGHT);
  const layout = useMemo(() => layoutEntries(p.entries), [p.entries]);
  const rows = useMemo(
    () => visibleRows(layout, scrollTop, viewportHeight),
    [layout, scrollTop, viewportHeight],
  );
  const selectedIndex = p.entries.findIndex((entry) => entry.key === p.selectedKey);
  const lastRevealed = useRef<string | null>(null);

  useEffect(() => {
    const node = viewportRef.current;
    if (node === null) return;
    const measure = () => {
      const height = node.clientHeight > 0 ? node.clientHeight : window.innerHeight || FALLBACK_HEIGHT;
      if (height > 0) setViewportHeight(height);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    if (p.selectedKey === null) {
      lastRevealed.current = null;
      return;
    }
    if (lastRevealed.current === p.selectedKey || selectedIndex < 0) return;
    lastRevealed.current = p.selectedKey;
    const next = revealContact(layout, selectedIndex, scrollTop, viewportHeight);
    if (next !== scrollTop) {
      setScrollTop(next);
      if (viewportRef.current !== null) viewportRef.current.scrollTop = next;
    }
  }, [p.selectedKey, selectedIndex, layout, scrollTop, viewportHeight]);

  return (
    <section className="contact-list" aria-label={t('Lista de contactos')}>
      <div className="contact-search">
        <input
          id="contacts-search"
          type="search"
          className="contact-search-input"
          aria-label={t('Buscar contactos')}
          placeholder={t('Buscar')}
          value={p.query}
          onChange={(event) => p.onQueryChange(event.target.value)}
        />
      </div>
      <div
        ref={viewportRef}
        className="contact-list-viewport"
        role="listbox"
        aria-label={t('Contactos')}
        tabIndex={0}
        aria-activedescendant={selectedIndex >= 0 ? `contact-opt-${selectedIndex}` : undefined}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        {p.entries.length === 0 ? (
          <p className="contact-list-empty">{t('No hay contactos.')}</p>
        ) : (
          <div className="contact-list-canvas" style={{ height: layout.totalHeight }}>
            {rows.map((row) =>
              row.kind === 'letter' ? (
                <div
                  key={`letter-${row.letter}-${row.top}`}
                  className="contact-letter"
                  aria-hidden="true"
                  style={{ top: row.top, height: row.height }}
                >
                  {row.letter}
                </div>
              ) : (
                <div
                  key={row.entry.key}
                  className="contact-row-slot"
                  style={{ top: row.top, height: row.height }}
                >
                  <ContactRow
                    entry={row.entry}
                    selected={row.entry.key === p.selectedKey}
                    showAccount={p.showAccount}
                    rowId={`contact-opt-${row.contactIndex}`}
                    onSelect={() => p.onSelect(row.entry.key)}
                  />
                </div>
              ),
            )}
          </div>
        )}
      </div>
    </section>
  );
}
