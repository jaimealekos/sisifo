// Disparador del selector de fecha y hora.
// Dos variantes: fila de la ficha rápida y campo del editor.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '@suite/ui';
import { dayTitle, timeLabel } from '../layout/index.ts';
import { shortDay, shortDayYear } from '../event/recurrenceText.ts';
import { DateTimePicker } from './DateTimePicker.tsx';
import { t } from '../i18n/index.ts';
import { rangeErrorMessage, rangeLabel, type DateRange, type PickerSide } from './rangeEdit.ts';

export interface DateTimeFieldProps {
  variant: 'row' | 'field';
  mode?: 'range' | 'single';
  side?: PickerSide;
  value: DateRange;
  tz: string;
  eventZone?: string;
  now: number;
  weekNumbers: boolean;
  error?: string | null;
  disabled?: boolean;
  onChange(next: DateRange): void;
  onCommit?(next: DateRange): void;
}

/** «vie 9 oct 2026 · 10:00»; todo el día, solo la fecha (en «Fin», el último día). */
function fieldText(range: DateRange, side: PickerSide, tz: string): string {
  if (range.allDay) {
    const day = side === 'start' ? range.start : Math.max(range.start, range.end - 1);
    return shortDayYear(day, tz);
  }
  const at = side === 'start' ? range.start : range.end;
  return `${shortDayYear(at, tz)} · ${timeLabel(at, tz)}`;
}

/** Texto de un valor único (modo `single`): fecha sola o fecha y hora. */
function singleText(range: DateRange, tz: string): string {
  return range.allDay ? shortDayYear(range.start, tz) : `${shortDayYear(range.start, tz)} · ${timeLabel(range.start, tz)}`;
}

/** Nombre accesible de un valor único (modo `single`). */
function singleAccessibleText(range: DateRange, tz: string): string {
  return range.allDay
    ? t('Todo el día, {date}', { date: dayTitle(range.start, tz) })
    : `${dayTitle(range.start, tz)}, ${timeLabel(range.start, tz)}`;
}

/** Nombre accesible del disparador. */
function accessibleText(range: DateRange, tz: string): string {
  if (range.allDay) {
    const last = Math.max(range.start, range.end - 1);
    if (range.start === range.end) return t('Todo el día, {date}', { date: shortDay(range.start, tz) });
    return t('Todo el día, {start} a {end}', {
      start: shortDay(range.start, tz),
      end: shortDay(last, tz),
    });
  }
  return t('{date}, {start} a {end}', {
    date: dayTitle(range.start, tz),
    start: timeLabel(range.start, tz),
    end: timeLabel(range.end, tz),
  });
}

export function DateTimeField(props: DateTimeFieldProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange>(props.value);
  const beforeOpen = useRef<DateRange>(props.value);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (!open) setDraft(props.value);
  }, [props.value, open]);

  const openPicker = () => {
    if (props.disabled === true || open) return;
    beforeOpen.current = props.value;
    setDraft(props.value);
    setOpen(true);
  };

  const accept = () => {
    if (!open) return;
    setOpen(false);
    props.onCommit?.(draftRef.current);
    triggerRef.current?.focus();
  };

  const cancel = () => {
    setOpen(false);
    setDraft(beforeOpen.current);
    props.onChange(beforeOpen.current);
    triggerRef.current?.focus();
  };

  const change = (next: DateRange) => {
    setDraft(next);
    props.onChange(next);
  };

  const side: PickerSide = props.side ?? 'start';
  const single = props.mode === 'single';
  // El error de rango se muestra en el campo «Fin»; el de «Inicio» lo lleva el mismo estado.
  const selfError = rangeErrorMessage(draft);
  const error = props.error ?? (props.variant === 'field' && side === 'start' && !single ? null : selfError);
  const display = single
    ? singleText(draft, props.tz)
    : props.variant === 'row'
      ? rangeLabel(draft, props.tz, props.now)
      : fieldText(draft, side, props.tz);
  const accessible = single ? singleAccessibleText(draft, props.tz) : accessibleText(draft, props.tz);
  const fieldName = single ? t('Fecha') : side === 'start' ? t('Inicio') : t('Fin');
  const label =
    props.variant === 'row'
      ? t('Fecha y hora: {text}. Cambiar', { text: accessible })
      : t('{field}: {text}. Cambiar', { field: fieldName, text: accessible });

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault();
      openPicker();
    }
  };

  return (
    <span className={`dp-field dp-field-${props.variant}${error !== null ? ' is-error' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="dp-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        aria-disabled={props.disabled === true ? true : undefined}
        disabled={props.disabled}
        onClick={() => (open ? accept() : openPicker())}
        onKeyDown={onTriggerKeyDown}
      >
        {props.variant === 'row' ? (
          <span className="dp-trigger-icon dp-trigger-clock" aria-hidden="true">
            {error !== null ? <Icon name="circle-alert" size={14} /> : <Icon name="clock" size={14} />}
          </span>
        ) : null}
        <span className="dp-trigger-text">{display}</span>
        {props.variant === 'row' ? (
          <span className="dp-trigger-chevron" aria-hidden="true">
            <Icon name="chevron-down" size={14} />
          </span>
        ) : (
          <span className="dp-trigger-icon" aria-hidden="true">
            <Icon name="calendar" size={16} />
          </span>
        )}
      </button>
      {props.variant === 'field' && error !== null ? (
        <span className="dp-field-error" role="alert">
          <Icon name="circle-alert" size={14} />
          {error}
        </span>
      ) : null}
      {props.variant === 'row' && error !== null ? (
        <span className="dp-field-error" role="alert">
          {error}
        </span>
      ) : null}
      {open ? (
        <DateTimePicker
          value={draft}
          mode={props.mode}
          side={side}
          tz={props.tz}
          eventZone={props.eventZone}
          now={props.now}
          weekNumbers={props.weekNumbers}
          anchorRect={triggerRef.current?.getBoundingClientRect() ?? new DOMRect()}
          onChange={change}
          onAccept={accept}
          onCancel={cancel}
          trigger={triggerRef.current}
        />
      ) : null}
    </span>
  );
}
