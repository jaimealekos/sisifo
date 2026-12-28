// Mapa del vault: una tesela por fichero, agrupadas por carpeta de primer nivel
//.
import { memo, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { FileSyncKind, FileSyncState } from '@codice/core';
import { FolderIcon } from '../../../components/index.ts';
import { fileTooltip, isRecent, type FolderGroup } from './sync-model.ts';
import { t } from '../../../i18n/index.ts';

const ARROW_KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
/** Distancia en px desde el borde de la ventana a partir de la cual el tooltip deja de centrarse. */
const TOOLTIP_EDGE_PX = 180;
/** Separación en px entre la tesela y el tooltip. */
const TOOLTIP_GAP_PX = 6;

/** Tesela bajo el ratón: ruta y punto de anclaje del tooltip, en coordenadas de la ventana. */
type Hover = { path: string; x: number; y: number; below: boolean };

export function VaultMap(p: {
  groups: FolderGroup[];
  activeKind: FileSyncKind | null;
  now: number;
  dense: boolean;
  syncing: boolean;
  folderIcons: Record<string, string>;
  onOpenFile(path: string): void;
  onFilterPath(path: string): void;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Rejilla con un solo tabstop: grupo e índice de la tesela enfocada.
  const [focus, setFocus] = useState<{ group: string; index: number } | null>(null);
  // Tooltip propio en vez de `title`: aparece al instante y no parpadea cuando el texto cambia cada segundo.
  const [hover, setHover] = useState<Hover | null>(null);
  const firstGroup = p.groups.find((group) => group.files.length > 0);
  const byPath = useMemo(() => new Map(p.groups.flatMap((group) => group.files.map((file) => [file.path, file]))), [p.groups]);
  const hovered = hover === null ? undefined : byPath.get(hover.path);

  // Al desplazar, la tesela se mueve y el tooltip quedaría suelto: se oculta.
  useEffect(() => {
    if (hover === null) return;
    const hide = (): void => setHover(null);
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, [hover]);

  const onMouseOver = (event: MouseEvent<HTMLElement>): void => {
    const tile = (event.target as HTMLElement).closest<HTMLElement>('.sync-tile');
    const path = tile?.dataset.path;
    if (tile === null || tile === undefined || path === undefined) {
      setHover(null);
      return;
    }
    if (hover?.path === path) return;
    const rect = tile.getBoundingClientRect();
    const below = rect.top < TOOLTIP_EDGE_PX / 2;
    setHover({ path, x: rect.left + rect.width / 2, y: below ? rect.bottom + TOOLTIP_GAP_PX : rect.top - TOOLTIP_GAP_PX, below });
  };

  const toggle = (path: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const onGridKeyDown = (group: FolderGroup, event: KeyboardEvent<HTMLDivElement>): void => {
    if (!ARROW_KEYS.includes(event.key)) return;
    event.preventDefault();
    const tiles = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.sync-tile'));
    const current = tiles.indexOf(document.activeElement as HTMLElement);
    if (current === -1) return;
    let next = current;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(tiles.length - 1, current + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, current - 1);
    else if (event.key === 'Home') next = 0;
    else next = tiles.length - 1;
    setFocus({ group: group.path, index: next });
    tiles[next]?.focus();
  };

  return (
    <section className={`sync-map${p.syncing ? ' is-syncing' : ''}`} aria-label={t('Mapa del vault')}
      onMouseOver={onMouseOver}
      onMouseLeave={() => setHover(null)}
    >
      {p.groups.map((group) => {
        const open = !group.collapsed || expanded.has(group.path);
        const icon = p.folderIcons[group.path] ?? null;
        const focused = focus?.group === group.path;
        const defaultTab = focus === null && group.path === firstGroup?.path;
        return (
          <div className="sync-map-group" key={group.path}>
            <button
              type="button"
              className="sync-map-group-head"
              aria-expanded={open}
              onClick={() => toggle(group.path)}
            >
              {icon !== null ? <FolderIcon value={icon} size={14} /> : null}
              <span className="sync-map-group-name">{group.label}</span>
              <span className="sync-map-group-count">
                {group.files.length}
                {group.failed > 0 ? t(' · {count} con error', { count: group.failed }) : ''}
              </span>
            </button>
            {open ? (
              <div
                className={`sync-map-grid${p.dense ? ' is-dense' : ''}`}
                role="grid"
                aria-label={group.label}
                onKeyDown={(event) => onGridKeyDown(group, event)}
              >
                {group.files.map((file, index) => (
                  <Tile
                    key={file.path}
                    file={file}
                    now={p.now}
                    dimmed={p.activeKind !== null && p.activeKind !== file.kind}
                    tabIndex={focused ? (focus.index === index ? 0 : -1) : defaultTab ? (index === 0 ? 0 : -1) : -1}
                    onFocus={() => setFocus({ group: group.path, index })}
                    onOpenFile={p.onOpenFile}
                    onFilterPath={p.onFilterPath}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      {hover !== null && hovered !== undefined ? <TileTooltip hover={hover} text={fileTooltip(hovered, p.now)} /> : null}
    </section>
  );
}

const Tile = memo(function Tile(p: {
  file: FileSyncState;
  now: number;
  dimmed: boolean;
  tabIndex: number;
  onFocus(): void;
  onOpenFile(path: string): void;
  onFilterPath(path: string): void;
}) {
  const tooltip = fileTooltip(p.file, p.now);
  const note = p.file.path.toLowerCase().endsWith('.md');
  return (
    <button
      type="button"
      role="gridcell"
      className={`sync-tile is-${p.file.kind}${isRecent(p.file, p.now) ? ' is-recent' : ''}${p.dimmed ? ' is-dimmed' : ''}`}
      data-path={p.file.path}
      aria-label={tooltip}
      tabIndex={p.tabIndex}
      onFocus={p.onFocus}
      onClick={(event) => {
        if (event.altKey || !note) p.onFilterPath(p.file.path);
        else p.onOpenFile(p.file.path);
      }}
    />
  );
});

function TileTooltip(p: { hover: Hover; text: string }) {
  const width = window.innerWidth;
  const align = p.hover.x < TOOLTIP_EDGE_PX ? 'start' : p.hover.x > width - TOOLTIP_EDGE_PX ? 'end' : 'center';
  return (
    <div
      className={`sync-tile-tooltip is-${align}${p.hover.below ? ' is-below' : ''}`}
      style={{ left: p.hover.x, top: p.hover.y }}
      role="tooltip"
    >
      {p.text}
    </div>
  );
}
