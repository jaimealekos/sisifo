// Lista con selección y teclado.
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';

export function ListBox<T>(p: {
  label: string;
  items: T[];
  selectedIndex: number;
  onSelect: (i: number) => void;
  onActivate?: (i: number) => void;
  render: (item: T, selected: boolean) => ReactNode;
}) {
  const [focused, setFocused] = useState(p.selectedIndex < 0 ? 0 : p.selectedIndex);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  // Si la lista se acorta, el índice enfocado se acota para que siempre haya una fila alcanzable con Tab.
  const current = Math.max(0, Math.min(focused, p.items.length - 1));

  const focusRow = (index: number) => {
    const clamped = Math.max(0, Math.min(index, p.items.length - 1));
    setFocused(clamped);
    rows.current[clamped]?.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusRow(current + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusRow(current - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusRow(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusRow(p.items.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      p.onActivate?.(current);
    }
  };

  return (
    <div className="listbox" role="listbox" aria-label={p.label} onKeyDown={onKeyDown}>
      {p.items.map((item, index) => (
        <div
          key={index}
          ref={(node) => {
            rows.current[index] = node;
          }}
          role="option"
          aria-selected={index === p.selectedIndex}
          tabIndex={index === current ? 0 : -1}
          className={`listbox-option${index === p.selectedIndex ? ' is-selected' : ''}`}
          onFocus={() => setFocused(index)}
          onClick={() => {
            setFocused(index);
            p.onSelect(index);
          }}
          onDoubleClick={() => p.onActivate?.(index)}
        >
          {p.render(item, index === p.selectedIndex)}
        </div>
      ))}
    </div>
  );
}
