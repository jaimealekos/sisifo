// Paleta de comandos.
import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '../../components/index.ts';
import type { Command } from '../commands.ts';
import { fuzzyMatch } from '../fuzzy.ts';
import { useShell } from '../AppState.ts';
import { locale, t } from '../../i18n/index.ts';

interface Row {
  command: Command;
  score: number;
}

export function CommandPalette() {
  const shell = useShell();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const rows = useMemo<Row[]>(() => {
    const visible = shell.commands.filter((command) => command.hidden !== true);
    if (query.trim() === '') return visible.map((command) => ({ command, score: 0 }));
    const scored: Row[] = [];
    for (const command of visible) {
      const match = fuzzyMatch(query, command.name);
      if (match !== null) scored.push({ command, score: match.score });
    }
    scored.sort((a, b) => b.score - a.score || a.command.name.localeCompare(b.command.name, locale()));
    return scored;
  }, [query, shell]);

  const selectedIndex = Math.min(selected, Math.max(0, rows.length - 1));

  const run = (index: number): void => {
    const row = rows[index];
    if (row === undefined) return;
    shell.closePalette();
    shell.runCommand(row.command);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected(Math.min(rows.length - 1, selectedIndex + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected(Math.max(0, selectedIndex - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(selectedIndex);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      shell.closePalette();
    }
  };

  return (
    <div className="palette-overlay" role="dialog" aria-label={t('Paleta de comandos')} aria-modal="true">
      <div className="palette">
        <div className="palette-input-row">
          <Icon name="terminal" size={18} />
          <input
            className="palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-label={t('Escribe un comando')}
            placeholder={t('Escribe un comando…')}
            value={query}
            autoFocus
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className="palette-list" id="palette-list" role="listbox">
          {rows.length === 0 ? (
            <p className="palette-no-match">{t('Ningún comando coincide con «{query}».', { query })}</p>
          ) : (
            rows.map((row, index) => (
              <button
                type="button"
                key={row.command.id}
                role="option"
                aria-selected={index === selectedIndex}
                className={`palette-row${index === selectedIndex ? ' is-selected' : ''}`}
                onMouseMove={() => setSelected(index)}
                onClick={() => run(index)}
              >
                <span className="palette-row-name">{row.command.name}</span>
                {row.command.shortcut !== undefined ? <span className="palette-key">{row.command.shortcut}</span> : null}
              </button>
            ))
          )}
        </div>
        <div className="palette-footer">
          <span>{t('↑ ↓ moverse')}</span>
          <span>{t('↵ ejecutar')}</span>
          <span>{t('Esc cerrar')}</span>
        </div>
      </div>
    </div>
  );
}
