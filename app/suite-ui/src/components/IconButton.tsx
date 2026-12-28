// Botón de icono.
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export function IconButton(p: {
  icon: IconName;
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  onClick?: (e: ReactMouseEvent) => void;
}) {
  const title = p.shortcut === undefined ? p.label : `${p.label} (${p.shortcut})`;
  const sm = p.size === 'sm';
  return (
    <button
      type="button"
      className={`icon-btn icon-btn-${sm ? 'sm' : 'md'}${p.active === true ? ' is-active' : ''}`}
      aria-label={title}
      title={title}
      aria-pressed={p.active === true ? true : undefined}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      <Icon name={p.icon} size={sm ? 16 : 18} />
    </button>
  );
}
