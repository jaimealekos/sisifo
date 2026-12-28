// Selector de icono de carpeta raíz.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Button, FolderIcon, Icon, ICON_NAMES, ICON_TAGS, Modal } from '../components/index.ts';
import { interpretIcon, LUCIDE_COLORS, type LucideColor } from '../vault/config.ts';
import { locale, msg, t } from '../i18n/index.ts';
import {
  emojiArrow,
  filterEmojis,
  filterIcons,
  groupEmojis,
  loadEmojis,
  type EmojiArrowKey,
  type EmojiEntry,
} from './logic.ts';

const ICON_COLUMNS = 9;
const EMOJI_COLUMNS = 10;
const CELL = 44;
const GAP = 4;
const ROW = CELL + GAP;
const EMOJI_HEADER = 28;
const VIEWPORT = 380;
// Ancho del modal: la fila de emojis más la barra de desplazamiento vertical
// (10 px, shell.css) y el relleno lateral del modal (24 px a cada lado). Con
// menos, la rejilla desborda y sale una barra horizontal.
const SCROLLBAR = 10;
const MODAL_PADDING_X = 24;
const MODAL_WIDTH = EMOJI_COLUMNS * ROW - GAP + SCROLLBAR + 2 * MODAL_PADDING_X;

const COLOR_LABELS: Record<LucideColor, string> = {
  red: msg('Rojo'),
  orange: msg('Naranja'),
  yellow: msg('Amarillo'),
  green: msg('Verde'),
  cyan: msg('Cian'),
  blue: msg('Azul'),
  purple: msg('Morado'),
  pink: msg('Rosa'),
  gray: msg('Gris'),
};

type Tab = 'emoji' | 'icons';

interface EmojiRow {
  key: string;
  header?: string;
  items?: EmojiEntry[];
  top: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function IconPicker(p: {
  folder: string;
  current: string | null;
  onPick: (icon: string | null) => void;
  onClose: () => void;
}) {
  const initial = useMemo(() => interpretIcon(p.current ?? ''), [p.current]);
  const [tab, setTab] = useState<Tab>(initial.kind === 'lucide' ? 'icons' : 'emoji');
  const [query, setQuery] = useState('');
  const [emojis, setEmojis] = useState<readonly EmojiEntry[] | null>(null);
  const [selectedEmoji, setSelectedEmoji] = useState<string | null>(initial.kind === 'emoji' ? initial.value : null);
  const [selectedIcon, setSelectedIcon] = useState<string | null>(initial.kind === 'lucide' ? initial.name : null);
  const [color, setColor] = useState<LucideColor | null>(initial.kind === 'lucide' ? initial.color : null);
  const [scrollTop, setScrollTop] = useState(0);
  const [emojiScrollTop, setEmojiScrollTop] = useState(0);
  const iconGrid = useRef<HTMLDivElement>(null);
  const emojiGrid = useRef<HTMLDivElement>(null);

  // Los datos de emojibase (compacto + shortcodes) se cargan solo al abrir la pestaña Emoji (§5.6).
  useEffect(() => {
    if (tab !== 'emoji' || emojis !== null) return;
    let alive = true;
    void loadEmojis()
      .then((data) => {
        if (alive) setEmojis(data);
      })
      .catch((error: unknown) => {
        console.error('[ui-dialogs] No se han podido cargar los emojis', error);
        if (alive) setEmojis([]);
      });
    return () => {
      alive = false;
    };
  }, [tab, emojis]);

  const filteredIcons = useMemo(() => filterIcons(ICON_NAMES, ICON_TAGS, query), [query]);
  const iconRows = Math.ceil(filteredIcons.length / ICON_COLUMNS);
  const firstIconRow = Math.max(0, Math.floor(scrollTop / ROW));
  const lastIconRow = Math.min(iconRows, firstIconRow + Math.ceil(VIEWPORT / ROW) + 1);
  const visibleIcons: { name: string; index: number }[] = [];
  for (let row = firstIconRow; row < lastIconRow; row += 1) {
    for (let column = 0; column < ICON_COLUMNS; column += 1) {
      const index = row * ICON_COLUMNS + column;
      const name = filteredIcons[index];
      if (name !== undefined) visibleIcons.push({ name, index });
    }
  }

  const emojiMatches = useMemo(
    () => (emojis === null ? [] : filterEmojis(emojis, query)),
    [emojis, query],
  );
  const emojiGroups = useMemo(
    () => (query.trim() === '' ? groupEmojis(emojiMatches) : null),
    [emojiMatches, query],
  );
  const emojiFlat = useMemo(
    () => (emojiGroups === null ? emojiMatches : emojiGroups.flatMap((group) => group.items)),
    [emojiGroups, emojiMatches],
  );
  const emojiNavGroups = useMemo(
    () => (emojiGroups === null ? [{ label: '', items: emojiMatches }] : emojiGroups),
    [emojiGroups, emojiMatches],
  );
  // Filas virtualizadas: la cabecera de grupo es una fila de 28 px y cada fila de celdas, 48 px.
  const emojiRows = useMemo(() => {
    const rows: EmojiRow[] = [];
    let top = 0;
    if (emojiGroups !== null) {
      for (const group of emojiGroups) {
        rows.push({ key: `h-${group.label}`, header: group.label, top });
        top += EMOJI_HEADER;
        for (let i = 0; i < group.items.length; i += EMOJI_COLUMNS) {
          rows.push({ key: `${group.label}-${i}`, items: group.items.slice(i, i + EMOJI_COLUMNS), top });
          top += ROW;
        }
      }
    } else {
      for (let i = 0; i < emojiMatches.length; i += EMOJI_COLUMNS) {
        rows.push({ key: `m-${i}`, items: emojiMatches.slice(i, i + EMOJI_COLUMNS), top });
        top += ROW;
      }
    }
    return { rows, total: top };
  }, [emojiGroups, emojiMatches]);
  const visibleEmojiRows = emojiRows.rows.filter(
    (row) =>
      row.top < emojiScrollTop + VIEWPORT &&
      row.top + (row.header !== undefined ? EMOJI_HEADER : ROW) > emojiScrollTop,
  );

  const result =
    tab === 'emoji'
      ? selectedEmoji
      : selectedIcon === null
        ? null
        : color === null
          ? selectedIcon
          : `${selectedIcon}:${color}`;
  const canChoose = result !== null && result !== p.current;

  const iconIndex = selectedIcon === null ? -1 : filteredIcons.indexOf(selectedIcon);

  const chooseValue = (value: string | null): void => {
    p.onPick(value);
    p.onClose();
  };
  const chooseIcon = (name: string): void => chooseValue(color === null ? name : `${name}:${color}`);

  const moveIconTo = (index: number): void => {
    setSelectedIcon(filteredIcons[clamp(index, 0, filteredIcons.length - 1)] ?? null);
  };
  const moveIcon = (delta: number): void => {
    moveIconTo(iconIndex < 0 ? 0 : iconIndex + delta);
  };

  const moveEmoji = (key: EmojiArrowKey): void => {
    const next = emojiArrow(emojiNavGroups, selectedEmoji, key);
    if (next !== null) setSelectedEmoji(next);
  };
  const moveEmojiRows = (rows: number): void => {
    let current = selectedEmoji;
    for (let i = 0; i < Math.abs(rows); i += 1) {
      const next = emojiArrow(emojiNavGroups, current, rows > 0 ? 'ArrowDown' : 'ArrowUp');
      if (next === null || next === current) break;
      current = next;
    }
    if (current !== selectedEmoji) setSelectedEmoji(current);
  };

  const submit = (): void => {
    if (tab === 'emoji') {
      const emoji = emojiFlat.find((entry) => entry.unicode === selectedEmoji);
      if (emoji !== undefined) chooseValue(emoji.unicode);
      return;
    }
    const name = filteredIcons[iconIndex];
    if (name !== undefined) chooseIcon(name);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (tab === 'emoji') {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      } else if (event.key === 'Home') {
        event.preventDefault();
        setSelectedEmoji(emojiFlat[0]?.unicode ?? null);
      } else if (event.key === 'End') {
        event.preventDefault();
        setSelectedEmoji(emojiFlat[emojiFlat.length - 1]?.unicode ?? null);
      } else if (event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        moveEmojiRows(event.key === 'PageDown' ? 8 : -8);
      } else if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
      ) {
        event.preventDefault();
        moveEmoji(event.key as EmojiArrowKey);
      }
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveIcon(ICON_COLUMNS);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveIcon(-ICON_COLUMNS);
        break;
      case 'ArrowRight':
        event.preventDefault();
        moveIcon(1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        moveIcon(-1);
        break;
      case 'Home':
        event.preventDefault();
        moveIconTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveIconTo(Number.MAX_SAFE_INTEGER);
        break;
      case 'PageDown':
        event.preventDefault();
        moveIcon(ICON_COLUMNS * 8);
        break;
      case 'PageUp':
        event.preventDefault();
        moveIcon(-ICON_COLUMNS * 8);
        break;
      case 'Enter':
        event.preventDefault();
        submit();
        break;
      default:
        break;
    }
  };

  const onChangeQuery = (value: string): void => {
    setQuery(value);
    setSelectedEmoji(null);
    setSelectedIcon(null);
    setScrollTop(0);
    setEmojiScrollTop(0);
    if (iconGrid.current !== null) iconGrid.current.scrollTop = 0;
    if (emojiGrid.current !== null) emojiGrid.current.scrollTop = 0;
  };

  // Mantiene visible el icono o el emoji elegido al abrir.
  useEffect(() => {
    if (tab !== 'icons' || iconIndex < 0) return;
    const grid = iconGrid.current;
    if (grid === null) return;
    const top = Math.floor(iconIndex / ICON_COLUMNS) * ROW;
    if (top < grid.scrollTop) grid.scrollTop = top;
    else if (top + ROW > grid.scrollTop + VIEWPORT) grid.scrollTop = top + ROW - VIEWPORT;
  }, [tab, iconIndex]);

  useEffect(() => {
    if (tab !== 'emoji' || selectedEmoji === null) return;
    const row = emojiRows.rows.find((entry) => entry.items?.some((emoji) => emoji.unicode === selectedEmoji));
    const grid = emojiGrid.current;
    if (row === undefined || grid === null) return;
    if (row.top < grid.scrollTop) grid.scrollTop = Math.max(0, row.top - EMOJI_HEADER);
    else if (row.top + ROW > grid.scrollTop + VIEWPORT) grid.scrollTop = row.top + ROW - VIEWPORT;
  }, [tab, selectedEmoji, emojiRows]);

  const previewName =
    tab === 'emoji'
      ? (emojiFlat.find((emoji) => emoji.unicode === selectedEmoji)?.label ?? '')
      : (selectedIcon ?? '');

  const count =
    tab === 'emoji' ? (query.trim() === '' ? emojiFlat.length : emojiMatches.length) : filteredIcons.length;
  const formattedCount = count.toLocaleString(locale());
  const countText =
    tab === 'emoji'
      ? query.trim() === ''
        ? count === 1
          ? t('1 emoji')
          : t('{count} emojis', { count: formattedCount })
        : count === 1
          ? t('1 resultado')
          : t('{count} resultados', { count: formattedCount })
      : query === ''
        ? count === 1
          ? t('1 icono')
          : t('{count} iconos', { count: formattedCount })
        : count === 1
          ? t('1 resultado')
          : t('{count} resultados', { count: formattedCount });

  const renderEmojiCell = (emoji: EmojiEntry, column: number) => {
    const selected = emoji.unicode === selectedEmoji;
    return (
      <button
        type="button"
        key={emoji.unicode}
        role="option"
        aria-label={emoji.label}
        title={emoji.label}
        aria-selected={selected}
        className={`icon-cell emoji-cell${selected ? ' is-selected' : ''}`}
        style={{ left: column * ROW }}
        onClick={() => setSelectedEmoji(emoji.unicode)}
        onDoubleClick={() => chooseValue(emoji.unicode)}
      >
        <span className="emoji-glyph">{emoji.unicode}</span>
      </button>
    );
  };

  const emptyText =
    tab === 'emoji'
      ? t('Ningún emoji coincide con «{query}».', { query })
      : t('Ningún icono coincide con «{query}». Prueba con su nombre en inglés.', { query });

  return (
    <Modal
      title={t('Icono de «{folder}»', { folder: p.folder })}
      width={MODAL_WIDTH}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="ghost" disabled={p.current === null} onClick={() => chooseValue(null)}>
            {t('Quitar icono')}
          </Button>
          <span className="spacer" />
          <Button variant="secondary" onClick={p.onClose}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" disabled={!canChoose} onClick={() => chooseValue(result)}>
            {t('Elegir')}
          </Button>
        </>
      }
    >
      <div className="dialog-form">
        <div className="segmented icon-picker-tabs" role="tablist" aria-label={t('Tipo de icono')}>
          {(['emoji', 'icons'] as const).map((value) => (
            <button
              type="button"
              key={value}
              role="tab"
              aria-selected={tab === value}
              className={`segmented-option${tab === value ? ' is-selected' : ''}`}
              onClick={() => setTab(value)}
            >
              {value === 'emoji' ? t('Emoji') : t('Iconos')}
            </button>
          ))}
        </div>

        <input
          className="text-field-input"
          aria-label={tab === 'emoji' ? t('Buscar emoji') : t('Buscar icono')}
          placeholder={
            tab === 'emoji'
              ? t('Buscar emoji: libro, cine, receta…')
              : t('Buscar icono en inglés: book, calendar, star…')
          }
          autoFocus
          value={query}
          onChange={(event) => onChangeQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />

        {tab === 'emoji' ? (
          <div
            ref={emojiGrid}
            className="icon-grid"
            role="listbox"
            aria-label={t('Emojis')}
            style={{ height: VIEWPORT }}
            onScroll={(event) => setEmojiScrollTop(event.currentTarget.scrollTop)}
          >
            {emojiFlat.length === 0 && query.trim() !== '' ? (
              <p className="icon-empty">{emptyText}</p>
            ) : (
              <div className="icon-grid-inner" style={{ height: emojiRows.total }}>
                {visibleEmojiRows.map((row) =>
                  row.header !== undefined ? (
                    <div className="emoji-group-header" role="presentation" key={row.key} style={{ top: row.top }}>
                      {row.header}
                    </div>
                  ) : (
                    <div className="emoji-row" key={row.key} style={{ top: row.top }}>
                      {row.items!.map((emoji, column) => renderEmojiCell(emoji, column))}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="icon-colors" role="group" aria-label={t('Color')}>
              <button
                type="button"
                aria-label={t('Sin color')}
                title={t('Sin color')}
                className={`icon-color icon-color-none${color === null ? ' is-selected' : ''}`}
                onClick={() => setColor(null)}
              />
              {LUCIDE_COLORS.map((entry) => (
                <button
                  type="button"
                  key={entry}
                  aria-label={t(COLOR_LABELS[entry])}
                  title={t(COLOR_LABELS[entry])}
                  className={`icon-color${color === entry ? ' is-selected' : ''}`}
                  style={{ background: `var(--color-${entry})` }}
                  onClick={() => setColor(entry)}
                />
              ))}
            </div>
            <div
              ref={iconGrid}
              className="icon-grid icon-grid-lucide"
              role="listbox"
              aria-label={t('Iconos')}
              style={{ height: VIEWPORT }}
              onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
            >
              {filteredIcons.length === 0 ? (
                <p className="icon-empty">{emptyText}</p>
              ) : (
                <div className="icon-grid-inner" style={{ height: iconRows * ROW }}>
                  {visibleIcons.map(({ name, index }) => (
                    <button
                      type="button"
                      key={name}
                      role="option"
                      aria-label={name}
                      title={name}
                      aria-selected={index === iconIndex}
                      className={`icon-cell${index === iconIndex ? ' is-selected' : ''}`}
                      style={{
                        left: (index % ICON_COLUMNS) * ROW,
                        top: Math.floor(index / ICON_COLUMNS) * ROW,
                      }}
                      onClick={() => setSelectedIcon(name)}
                      onDoubleClick={() => chooseIcon(name)}
                    >
                      <Icon
                        name={name}
                        size={20}
                        style={color !== null ? { color: `var(--color-${color})` } : undefined}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        <div className="icon-status">
          <span className="icon-status-preview">
            {result !== null ? <FolderIcon value={result} size={16} /> : null}
            <span className="icon-status-name">{previewName}</span>
          </span>
          <span>{countText}</span>
        </div>
      </div>
    </Modal>
  );
}
