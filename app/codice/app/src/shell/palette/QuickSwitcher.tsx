// Selector rápido de notas.
import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '../../components/index.ts';
import { fuzzyMatch } from '../fuzzy.ts';
import { useShell } from '../AppState.ts';
import { locale, t } from '../../i18n/index.ts';

function visibleName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

function isHidden(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'));
}

export function QuickSwitcher() {
  const shell = useShell();
  const mode = shell.switcher?.mode ?? 'file';
  const source = shell.switcher?.source ?? null;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const candidates = useMemo(() => {
    if (mode === 'folder') {
      const folders = new Set<string>();
      for (const path of shell.files.keys()) {
        const segments = path.split('/');
        for (let i = 1; i < segments.length; i += 1) folders.add(segments.slice(0, i).join('/'));
      }
      folders.add('');
      return [...folders].map((path) => ({ path, name: path === '' ? t('Raíz del vault') : path.split('/').pop() ?? path }));
    }
    return [...shell.files.keys()]
      .filter((path) => !isHidden(path))
      .map((path) => ({ path, name: visibleName(path) }));
  }, [mode, shell.files]);

  const matches = useMemo(() => {
    if (query.trim() === '') return candidates.slice(0, 50);
    const scored: { path: string; name: string; score: number }[] = [];
    for (const candidate of candidates) {
      const match = fuzzyMatch(query, candidate.name);
      if (match !== null) scored.push({ ...candidate, score: match.score });
    }
    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, locale()));
    return scored.slice(0, 50);
  }, [query, candidates]);

  const allowCreate = mode === 'file' && query.trim() !== '' && matches.length === 0;
  const rowCount = matches.length + (allowCreate ? 1 : 0);
  const selectedIndex = Math.min(selected, Math.max(0, rowCount - 1));

  const create = (): void => {
    if (!allowCreate) return;
    const current = shell.activePath ?? '';
    const folder = current.includes('/') ? current.slice(0, current.lastIndexOf('/')) : '';
    void shell.createNote(folder, query.trim());
    shell.closeSwitcher();
  };

  const activate = (index: number, ctrl: boolean): void => {
    if (allowCreate && index === matches.length) {
      create();
      return;
    }
    const match = matches[index];
    if (match === undefined) return;
    if (mode === 'folder') {
      if (source !== null) void shell.move(source, match.path);
    } else {
      shell.openPath(match.path, { newTab: ctrl });
    }
    shell.closeSwitcher();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected(Math.min(rowCount - 1, selectedIndex + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected(Math.max(0, selectedIndex - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) create();
      else activate(selectedIndex, event.ctrlKey || event.metaKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      shell.closeSwitcher();
    }
  };

  const placeholder = mode === 'folder' ? t('Mover a la carpeta…') : t('Busca una nota por nombre…');

  return (
    <div className="palette-overlay" role="dialog" aria-label={t('Selector rápido')} aria-modal="true">
      <div className="palette">
        <div className="palette-input-row">
          <Icon name={mode === 'folder' ? 'folder-input' : 'file-search'} size={18} />
          <input
            className="palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="switcher-list"
            aria-label={placeholder}
            placeholder={placeholder}
            value={query}
            autoFocus
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className="palette-list" id="switcher-list" role="listbox">
          {allowCreate ? (
            <p className="palette-no-match">{t('No hay ninguna nota llamada «{query}».', { query })}</p>
          ) : null}
          {matches.map((match, index) => (
            <button
              type="button"
              key={match.path === '' ? '__root__' : match.path}
              role="option"
              aria-selected={index === selectedIndex}
              className={`palette-row${index === selectedIndex ? ' is-selected' : ''}`}
              onMouseMove={() => setSelected(index)}
              onClick={() => activate(index, false)}
            >
              {mode === 'folder' ? <Icon name="folder" size={16} /> : null}
              <span className="palette-row-name">{match.name}</span>
              {mode === 'file' && match.path.includes('/') ? (
                <span className="palette-row-path">{match.path.slice(0, match.path.lastIndexOf('/'))}</span>
              ) : null}
            </button>
          ))}
          {allowCreate ? (
            <button
              type="button"
              role="option"
              aria-selected={selectedIndex === matches.length}
              className={`palette-row is-create${selectedIndex === matches.length ? ' is-selected' : ''}`}
              onMouseMove={() => setSelected(matches.length)}
              onClick={() => create()}
            >
              <Icon name="file-plus" size={16} />
              <span className="palette-row-name">{t('Crear nota «{query}»', { query })}</span>
              <span className="palette-key">{t('Mayús ↵')}</span>
            </button>
          ) : null}
        </div>
        <div className="palette-footer">
          {mode === 'folder' ? (
            <span>{t('↵ mover · Esc cerrar')}</span>
          ) : (
            <>
              <span>{t('↵ abrir')}</span>
              <span>{t('Ctrl ↵ abrir en pestaña nueva')}</span>
              <span>{t('Mayús ↵ crear')}</span>
              <span>{t('Esc cerrar')}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
