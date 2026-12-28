// Selector de una opción.
import { useId } from 'react';

export function Select<T extends string>(p: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="select-field">
      <label className="select-label" htmlFor={id}>
        {p.label}
      </label>
      <select id={id} className="select-input" value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
        {p.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
