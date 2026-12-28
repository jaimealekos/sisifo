// Botón de interfaz.
import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export function Button(p: {
  variant: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  icon?: IconName;
  onClick?: () => void;
  type?: 'button' | 'submit';
  children: ReactNode;
}) {
  const busy = p.loading === true;
  return (
    <button
      type={p.type ?? 'button'}
      className={`btn btn-${p.variant}${busy ? ' is-loading' : ''}`}
      disabled={p.disabled}
      aria-busy={busy ? true : undefined}
      onClick={busy ? undefined : p.onClick}
    >
      {busy ? (
        <Icon name="loader" size={16} className="btn-icon btn-spin" />
      ) : p.icon !== undefined ? (
        <Icon name={p.icon} size={16} className="btn-icon" />
      ) : null}
      <span className="btn-label">{busy ? (p.loadingText ?? p.children) : p.children}</span>
    </button>
  );
}
