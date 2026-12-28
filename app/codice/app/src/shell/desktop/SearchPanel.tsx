// Búsqueda en el vault.
import { useEffect, useMemo, useState } from 'react';
import { decodeText } from '@codice/core';
import { Icon, IconButton, Menu, type MenuItem } from '../../components/index.ts';
import { searchVault, type SearchResult, type SearchSort } from '../search.ts';
import { fileKind } from '../../vault/index.ts';
import { useShell } from '../AppState.ts';
import { msg, t } from '../../i18n/index.ts';

const SORTS: { id: SearchSort; label: string }[] = [
  { id: 'relevance', label: msg('Por relevancia') },
  { id: 'name', label: msg('Por nombre') },
  { id: 'mtime', label: msg('Modificado recientemente') },
];

/** Milisegundos de espera tras la última tecla antes de buscar. */
const SEARCH_DEBOUNCE_MS = 200;

export function SearchPanel() {
  const shell = useShell();
  const [query, setQuery] = useState(shell.searchQuery ?? '');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [sort, setSort] = useState<SearchSort>('relevance');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number } | null>(null);

  const textFiles = useMemo(
    () => [...shell.files.keys()].filter((path) => fileKind(path) === 'markdown' || fileKind(path) === 'text'),
    [shell.files],
  );

  useEffect(() => {
    if (shell.searchQuery !== null) setQuery(shell.searchQuery);
  }, [shell.searchQuery]);

  useEffect(() => {
    if (query.trim() === '') {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      void (async () => {
        const entries = await Promise.all(
          textFiles.map(async (path) => {
            const stat = await shell.host.stat(path);
            const text = decodeText(await shell.host.read(path)) ?? '';
            return { path, text, mtime: stat?.mtime ?? 0 };
          }),
        );
        setResults(searchVault(entries, query, { caseSensitive, sort }));
        setSearching(false);
      })().catch(() => setSearching(false));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, caseSensitive, sort, textFiles, shell.host]);

  const totalHits = results.reduce((count, result) => count + result.hits.length, 0);
  const sortMenuItems: MenuItem[] = SORTS.map((option) => ({
    id: option.id,
    label: t(option.label),
    checked: sort === option.id,
  }));

  return (
    <div className="search-panel">
      <div className="search-header">
        <input
          className="search-input"
          type="search"
          aria-label={t('Buscar en el vault')}
          placeholder={t('Buscar en el vault…')}
          value={query}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="search-tools">
          <IconButton
            icon="case-sensitive"
            label={t('Distinguir mayúsculas')}
            active={caseSensitive}
            onClick={() => setCaseSensitive((value) => !value)}
          />
          <IconButton
            icon="arrow-up-down"
            label={t('Ordenar')}
            onClick={(event) => {
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              setSortMenu({ x: rect.left, y: rect.bottom });
            }}
          />
        </div>
      </div>
      {query.trim() === '' ? (
        <p className="search-empty">{t('Escribe para buscar en el texto y en los nombres de todas las notas.')}</p>
      ) : searching ? (
        <p className="search-summary">
          <Icon name="loader" size={14} className="spin" /> {t('Buscando…')}
        </p>
      ) : results.length === 0 ? (
        <div className="search-no-results">
          <Icon name="search-x" size={24} />
          <p>{t('Sin resultados para «{query}».', { query })}</p>
        </div>
      ) : (
        <>
          <p className="search-summary">
            {t('{hits} resultados en {files} notas', { hits: totalHits, files: results.length })}
          </p>
          <div className="search-results">
            {results.map((result) => (
              <div className="search-group" key={result.path}>
                <button
                  type="button"
                  className="search-file"
                  onClick={() => shell.openPath(result.path)}
                >
                  <span className="search-file-name">{result.path.slice(result.path.lastIndexOf('/') + 1)}</span>
                  <span className="search-file-count">{result.hits.length}</span>
                </button>
                {(result.hits.length > 0 ? result.hits : [{ line: 0, preview: '', matchStart: 0, matchEnd: 0 }]).map(
                  (hit, index) => (
                    <button
                      type="button"
                      className="search-hit"
                      key={`${result.path}-${index}`}
                      onClick={() => shell.openPath(result.path)}
                    >
                      {hit.preview === '' ? (
                        <span className="search-hit-name">{t('Coincide en el nombre')}</span>
                      ) : (
                        <>
                          <span>{hit.preview.slice(0, hit.matchStart)}</span>
                          <mark>{hit.preview.slice(hit.matchStart, hit.matchEnd)}</mark>
                          <span>{hit.preview.slice(hit.matchEnd)}</span>
                        </>
                      )}
                    </button>
                  ),
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {sortMenu !== null ? (
        <Menu
          items={sortMenuItems}
          anchor={sortMenu}
          onClose={() => setSortMenu(null)}
          onSelect={(id) => setSort(id as SearchSort)}
        />
      ) : null}
    </div>
  );
}
