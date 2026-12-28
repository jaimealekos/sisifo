// Campo de texto.
import { useId } from 'react';
import { Icon } from './Icon.tsx';

export function TextField(p: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  placeholder?: string;
  autoFocus?: boolean;
  onSubmit?: () => void;
  onCancel?: () => void;
  /** Al perder el foco (p. ej. confirmar un renombrado en línea). */
  onBlur?: () => void;
  hideLabel?: boolean;
  /** Tipo del campo; con `password` se marca como contraseña actual para el gestor. */
  type?: 'text' | 'password';
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hasError = typeof p.error === 'string' && p.error.length > 0;
  const type = p.type ?? 'text';
  return (
    <div className={`text-field${hasError ? ' has-error' : ''}`}>
      <label className={p.hideLabel === true ? 'sr-only' : 'text-field-label'} htmlFor={id}>
        {p.label}
      </label>
      <input
        id={id}
        className="text-field-input"
        type={type}
        autoComplete={type === 'password' ? 'current-password' : undefined}
        value={p.value}
        placeholder={p.placeholder}
        autoFocus={p.autoFocus}
        aria-invalid={hasError ? true : undefined}
        aria-describedby={hasError ? errorId : undefined}
        onChange={(e) => p.onChange(e.target.value)}
        onBlur={p.onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            p.onSubmit?.();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            p.onCancel?.();
          }
        }}
      />
      {hasError ? (
        <p className="text-field-error" id={errorId}>
          <Icon name="triangle-alert" size={14} />
          <span>{p.error}</span>
        </p>
      ) : null}
    </div>
  );
}
