// Interruptor con etiqueta y descripción.
export function Toggle(p: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="toggle">
      <input
        type="checkbox"
        className="toggle-input"
        checked={p.checked}
        onChange={(e) => p.onChange(e.target.checked)}
      />
      <span className="toggle-text">
        <span className="toggle-label">{p.label}</span>
        {p.description !== undefined ? <span className="toggle-description">{p.description}</span> : null}
      </span>
    </label>
  );
}
