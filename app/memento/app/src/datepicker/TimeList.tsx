// Campo y lista de horas del selector.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { zonedParts } from '@memento/core';
import { parseTypedTime } from './rangeEdit.ts';

export interface TimeOption {
  at: number;
  label: string;
  duration: string | null;
}

function clockOf(at: number, tz: string): string {
  const p = zonedParts(at, tz);
  return `${p.hour}:${String(p.minute).padStart(2, '0')}`;
}

export function TimeList(p: {
  label: string;
  options: TimeOption[];
  selectedAt: number;
  tz: string;
  onChangeAt(at: number): void;
  onPickClose(at: number): void;
  onFieldApply(hour: number, minute: number, close: boolean): void;
  onParseError(): void;
}) {
  const listId = useId();
  const [text, setText] = useState(() => clockOf(p.selectedAt, p.tz));
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const rows = useRef(new Map<number, HTMLDivElement>());

  // El valor elegido centra la lista al abrir, cambiar de pestaña o de día.
  useEffect(() => {
    const index = p.options.findIndex((option) => option.at === p.selectedAt);
    if (index >= 0) setActive(index);
    const node = rows.current.get(index);
    if (node !== undefined && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'center' });
    }
  }, [p.selectedAt, p.options]);

  // El campo refleja el valor mientras no se esté escribiendo en él.
  useEffect(() => {
    if (document.activeElement !== fieldRef.current) setText(clockOf(p.selectedAt, p.tz));
  }, [p.selectedAt, p.tz]);

  const applyText = (close: boolean) => {
    const parsed = parseTypedTime(text);
    if (parsed === null) {
      p.onParseError();
      return;
    }
    p.onFieldApply(parsed.hour, parsed.minute, close);
  };

  const onFieldKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyText(true);
      return;
    }
    if (event.key === 'Tab') {
      applyText(false);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const base = parseTypedTime(text) ?? zonedParts(p.selectedAt, p.tz);
      const stepped = base.hour * 60 + base.minute + (event.key === 'ArrowUp' ? 15 : -15);
      const wrapped = ((stepped % 1440) + 1440) % 1440;
      setText(`${Math.floor(wrapped / 60)}:${String(wrapped % 60).padStart(2, '0')}`);
      p.onFieldApply(Math.floor(wrapped / 60), wrapped % 60, false);
      return;
    }
    if (event.key === 'Escape') {
      const current = clockOf(p.selectedAt, p.tz);
      if (text !== current) {
        // Con texto cambiado, Esc recupera el valor y no cierra el popover.
        event.preventDefault();
        event.stopPropagation();
        setText(current);
      }
    }
  };

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      setText(event.key);
      fieldRef.current?.focus();
      return;
    }
    const count = p.options.length;
    if (count === 0) return;
    const move = (index: number) => {
      const clamped = Math.max(0, Math.min(index, count - 1));
      setActive(clamped);
      p.onChangeAt(p.options[clamped]!.at);
    };
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(active + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(active - 1);
        break;
      case 'PageDown':
        event.preventDefault();
        move(active + 4);
        break;
      case 'PageUp':
        event.preventDefault();
        move(active - 4);
        break;
      case 'Home':
        event.preventDefault();
        move(0);
        break;
      case 'End':
        event.preventDefault();
        move(count - 1);
        break;
      case ' ':
        event.preventDefault();
        p.onChangeAt(p.options[active]!.at);
        break;
      case 'Enter':
        event.preventDefault();
        p.onPickClose(p.options[active]!.at);
        break;
      default:
        break;
    }
  };

  return (
    <div className="dp-time">
      <input
        ref={fieldRef}
        type="text"
        className="dp-time-field"
        aria-label={p.label}
        placeholder="9:30"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onFocus={(event) => event.target.select()}
        onKeyDown={onFieldKeyDown}
        onBlur={() => applyText(false)}
      />
      <div
        ref={listRef}
        className="dp-time-list"
        role="listbox"
        aria-label={p.label}
        tabIndex={0}
        aria-activedescendant={`${listId}-${active}`}
        onKeyDown={onListKeyDown}
      >
        {p.options.map((option, index) => (
          <div
            key={option.at}
            id={`${listId}-${index}`}
            ref={(node) => {
              if (node === null) rows.current.delete(index);
              else rows.current.set(index, node);
            }}
            role="option"
            aria-selected={option.at === p.selectedAt}
            className={`dp-time-option${option.at === p.selectedAt ? ' is-selected' : ''}${index === active ? ' is-active' : ''}`}
            onClick={() => p.onChangeAt(option.at)}
            onDoubleClick={() => p.onPickClose(option.at)}
          >
            <span className="dp-time-label">{option.label}</span>
            {option.duration !== null ? <span className="dp-time-duration">{option.duration}</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
