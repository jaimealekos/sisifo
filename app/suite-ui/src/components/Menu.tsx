// Menú flotante en portal.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon.tsx';

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  shortcut?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

type Placement = 'below' | 'above' | 'right';

interface Position {
  left: number;
  top: number;
}

const MARGIN = 8;

/** Coloca el menú junto a la referencia sin salirse de la ventana. */
function place(
  anchor: { x: number; y: number } | HTMLElement,
  placement: Placement,
  width: number,
  height: number,
): Position {
  const viewportW = window.innerWidth || 1024;
  const viewportH = window.innerHeight || 768;
  let left = 0;
  let top = 0;
  if (anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    if (placement === 'above') {
      left = rect.left;
      top = rect.top - height - 4;
    } else if (placement === 'right') {
      left = rect.right + 4;
      top = rect.top;
    } else {
      left = rect.left;
      top = rect.bottom + 4;
    }
  } else {
    left = anchor.x;
    top = anchor.y;
  }
  left = Math.max(MARGIN, Math.min(left, viewportW - width - MARGIN));
  top = Math.max(MARGIN, Math.min(top, viewportH - height - MARGIN));
  return { left, top };
}

export function Menu(p: {
  items: MenuItem[];
  anchor: { x: number; y: number } | HTMLElement;
  placement?: Placement;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState<Position | null>(null);
  const itemId = (index: number) => `${menuId}-item-${index}`;

  const enabled = useMemo(
    () => p.items.map((item, index) => (item.disabled === true ? -1 : index)).filter((index) => index >= 0),
    [p.items],
  );

  useEffect(() => {
    const node = ref.current;
    if (node === null) return;
    setPosition(place(p.anchor, p.placement ?? 'below', node.offsetWidth || 220, node.offsetHeight || 32));
    node.focus();
  }, [p.anchor, p.placement]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const node = ref.current;
      if (node !== null && event.target instanceof Node && !node.contains(event.target)) p.onClose();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [p.onClose]);

  const choose = (index: number) => {
    const item = p.items[index];
    if (item === undefined || item.disabled === true) return;
    p.onSelect(item.id);
    p.onClose();
  };

  const move = (direction: 1 | -1) => {
    if (enabled.length === 0) return;
    const slot = enabled.findIndex((index) => index === active);
    const nextSlot = slot === -1
      ? direction === 1 ? 0 : enabled.length - 1
      : (slot + direction + enabled.length) % enabled.length;
    setActive(enabled[nextSlot]!);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      const item = p.items[active];
      if (item !== undefined && item.disabled !== true) {
        event.preventDefault();
        choose(active);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      p.onClose();
    } else if (event.key.length === 1 && /\S/.test(event.key)) {
      const letter = event.key.toLocaleLowerCase();
      const found = p.items.findIndex((item) => item.disabled !== true && item.label.toLocaleLowerCase().startsWith(letter));
      if (found >= 0) {
        event.preventDefault();
        setActive(found);
      }
    }
  };

  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      tabIndex={-1}
      aria-activedescendant={active >= 0 ? itemId(active) : undefined}
      style={position === null ? undefined : { left: position.left, top: position.top }}
      onKeyDown={onKeyDown}
    >
      {p.items.map((item, index) => (
        <div key={item.id} role="none">
          {item.separatorBefore === true ? <div className="menu-separator" role="separator" /> : null}
          <button
            type="button"
            id={itemId(index)}
            className={`menu-item${item.danger === true ? ' is-danger' : ''}${index === active ? ' is-active' : ''}`}
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked === undefined ? undefined : item.checked}
            disabled={item.disabled}
            onMouseMove={() => setActive(index)}
            onClick={() => choose(index)}
          >
            {item.checked === true ? (
              <Icon name="check" size={16} className="menu-check" />
            ) : item.icon !== undefined ? (
              <Icon name={item.icon} size={16} className="menu-icon" />
            ) : (
              <span className="menu-icon" />
            )}
            <span className="menu-label">{item.label}</span>
            {item.shortcut !== undefined ? <span className="menu-shortcut">{item.shortcut}</span> : null}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
