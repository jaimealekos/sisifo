// Árbol accesible.
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { FolderIcon, Icon, type IconName } from './Icon.tsx';
import { TextField } from '@suite/ui';
import { t } from '../i18n/index.ts';

export interface TreeItem {
  id: string;
  label: string;
  icon?: IconName | null;
  badge?: string;
  depth: number;
  expandable: boolean;
  expanded: boolean;
  selected: boolean;
  muted?: boolean;
}

export interface TreeRename {
  id: string;
  value: string;
  error: string | null;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function Tree(p: {
  label: string;
  items: TreeItem[];
  onActivate: (id: string, e: { ctrl: boolean }) => void;
  onToggle: (id: string) => void;
  onContextMenu: (id: string, at: { x: number; y: number }) => void;
  onRename?: TreeRename;
  draggable?: { onDrop: (draggedId: string, targetId: string) => void };
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const dragged = useRef<string | null>(null);

  // El foco se recuerda por id: si la lista se acorta, el índice se recalcula y
  // siempre queda una fila con tabindex 0.
  const foundIndex = focusedId === null ? -1 : p.items.findIndex((item) => item.id === focusedId);
  const focused = foundIndex >= 0 ? foundIndex : p.items.length > 0 ? 0 : -1;

  const focusRow = (index: number) => {
    if (p.items.length === 0) return;
    const clamped = Math.max(0, Math.min(index, p.items.length - 1));
    const item = p.items[clamped];
    if (item === undefined) return;
    setFocusedId(item.id);
    rows.current[clamped]?.focus();
  };

  const parentIndex = (index: number): number => {
    const depth = p.items[index]?.depth ?? 0;
    for (let i = index - 1; i >= 0; i -= 1) {
      if ((p.items[i]?.depth ?? 0) < depth) return i;
    }
    return index;
  };

  const firstChildIndex = (index: number): number => {
    const depth = p.items[index]?.depth ?? 0;
    const candidate = index + 1;
    if (candidate < p.items.length && (p.items[candidate]?.depth ?? 0) > depth) return candidate;
    return index;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Solo responde una fila treeitem: el campo de renombrado en línea tiene su propio teclado.
    if (!(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'treeitem') return;
    if (focused < 0) return;
    const item = p.items[focused];
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusRow(focused + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusRow(focused - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusRow(0);
        break;
      case 'End':
        event.preventDefault();
        focusRow(p.items.length - 1);
        break;
      case 'ArrowRight':
        if (item !== undefined && item.expandable && !item.expanded) {
          event.preventDefault();
          p.onToggle(item.id);
        } else {
          const child = firstChildIndex(focused);
          if (child !== focused) {
            event.preventDefault();
            focusRow(child);
          }
        }
        break;
      case 'ArrowLeft':
        if (item !== undefined && item.expandable && item.expanded) {
          event.preventDefault();
          p.onToggle(item.id);
        } else {
          const parent = parentIndex(focused);
          if (parent !== focused) {
            event.preventDefault();
            focusRow(parent);
          }
        }
        break;
      case 'Enter':
        if (item !== undefined) {
          event.preventDefault();
          p.onActivate(item.id, { ctrl: event.ctrlKey || event.metaKey });
        }
        break;
      default:
        // F2, Supr y demás teclas burbujean para que las trate ui-shell.
        break;
    }
  };

  const renderRow = (item: TreeItem, index: number) => {
    const classes = ['tree-row'];
    if (item.selected) classes.push('is-selected');
    if (item.muted === true) classes.push('is-muted');
    if (item.id === draggingId) classes.push('is-dragging');
    if (item.id === dropTargetId) classes.push('is-drop-target');
    const renaming = p.onRename !== undefined && p.onRename.id === item.id;
    return (
      <div
        ref={(node) => {
          rows.current[index] = node;
        }}
        role="treeitem"
        aria-level={item.depth + 1}
        aria-selected={item.selected}
        aria-expanded={item.expandable ? item.expanded : undefined}
        tabIndex={index === focused ? 0 : -1}
        className={classes.join(' ')}
        onFocus={() => setFocusedId(item.id)}
        onClick={(e) => p.onActivate(item.id, { ctrl: e.ctrlKey || e.metaKey })}
        onContextMenu={(e) => {
          e.preventDefault();
          p.onContextMenu(item.id, { x: e.clientX, y: e.clientY });
        }}
        draggable={p.draggable !== undefined}
        onDragStart={() => {
          dragged.current = item.id;
          setDraggingId(item.id);
        }}
        onDragEnd={() => {
          dragged.current = null;
          setDraggingId(null);
          setDropTargetId(null);
        }}
        onDragOver={(e) => {
          if (p.draggable === undefined) return;
          e.preventDefault();
          if (dragged.current !== null && dragged.current !== item.id) setDropTargetId(item.id);
        }}
        onDragLeave={() => setDropTargetId((current) => (current === item.id ? null : current))}
        onDrop={(e) => {
          e.preventDefault();
          if (p.draggable !== undefined && dragged.current !== null) p.draggable.onDrop(dragged.current, item.id);
          dragged.current = null;
          setDraggingId(null);
          setDropTargetId(null);
        }}
      >
        {item.expandable ? (
          <span
            className="tree-chevron"
            onClick={(e) => {
              e.stopPropagation();
              p.onToggle(item.id);
            }}
          >
            <Icon name="chevron-right" size={16} strokeWidth={2.2} className={item.expanded ? 'is-expanded' : undefined} />
          </span>
        ) : (
          <span className="tree-chevron" />
        )}
        {item.icon !== undefined && item.icon !== null ? (
          <FolderIcon value={item.icon} size={16} className="tree-icon" />
        ) : null}
        {renaming ? (
          <span className="tree-rename">
            <TextField
              label={t('Nuevo nombre')}
              hideLabel
              value={p.onRename!.value}
              error={p.onRename!.error}
              onChange={p.onRename!.onChange}
              onSubmit={p.onRename!.onSubmit}
              onCancel={p.onRename!.onCancel}
              onBlur={p.onRename!.onSubmit}
              autoFocus
            />
          </span>
        ) : (
          <span className="tree-label">{item.label}</span>
        )}
        {item.badge !== undefined ? <span className="tree-badge">{item.badge}</span> : null}
      </div>
    );
  };

  // Reconstruye la jerarquía a partir de `depth` para pintar una guía de sangría
  // de 1 px por nivel.
  const renderSubtree = (start: number, depth: number): { nodes: ReactNode[]; next: number } => {
    const nodes: ReactNode[] = [];
    let i = start;
    while (i < p.items.length) {
      const item = p.items[i];
      if (item === undefined || item.depth < depth) break;
      const row = renderRow(item, i);
      i += 1;
      const nextItem = p.items[i];
      const child =
        nextItem !== undefined && nextItem.depth > item.depth
          ? renderSubtree(i, nextItem.depth)
          : { nodes: [] as ReactNode[], next: i };
      i = child.next;
      nodes.push(
        <div className="tree-node" key={item.id}>
          {row}
          {child.nodes.length > 0 ? <div className="tree-branch">{child.nodes}</div> : null}
        </div>,
      );
    }
    return { nodes, next: i };
  };

  const rootDepth = p.items[0]?.depth ?? 0;
  const tree = renderSubtree(0, rootDepth);

  return (
    <div className="tree" role="tree" aria-label={p.label} onKeyDown={onKeyDown}>
      {tree.nodes}
    </div>
  );
}
