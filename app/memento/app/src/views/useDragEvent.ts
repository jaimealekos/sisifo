// Arrastrar y redimensionar eventos con eventos de puntero.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { addDays, startOfDay, zonedParts } from '@memento/core';
import type { CalendarConfig, Occurrence } from '@memento/core';
import { timeLabel, weekdayShort } from '../layout/index.ts';

const DRAG_THRESHOLD = 4; // px (--drag-threshold)
const STEP_MIN = 15; // paso de arrastre
const HOUR_H = 48; // --hour-h
const MIN_DURATION = 15;

export interface DragPreview {
  occurrence: Occurrence;
  start: number;
  end: number;
  label: string; // destino legible: «→ jue 15» o «vie 9 · 10:15–11:00»
  width: number; // ancho del fantasma
  x: number; // esquina superior izquierda (fixed)
  y: number;
}

export type DragMode = 'month' | 'grid' | 'band';
export type DragKind = 'move' | 'resize-start' | 'resize-end';

export interface DragStartParams {
  mode: DragMode;
  kind?: DragKind;
  span?: number; // días que ocupa en el mes (para el paso horizontal)
  dayWidth?: number; // ancho de una columna de día en rejilla/franja
  weekHeight?: number; // alto de una fila de semana en el mes (paso vertical)
}

interface Active {
  occurrence: Occurrence;
  mode: DragMode;
  kind: DragKind;
  startX: number;
  startY: number;
  width: number;
  offsetX: number;
  offsetY: number;
  span: number;
  dayWidth: number;
  weekHeight: number;
  moved: boolean;
  preview: { start: number; end: number } | null;
}

function snap(minutes: number): number {
  return Math.round(minutes / STEP_MIN) * STEP_MIN;
}

function shortDay(day: number, tz: string): string {
  const p = zonedParts(day, tz);
  return `${weekdayShort(p.weekday - 1)} ${p.day}`;
}

/** Días naturales que ocupa el intervalo, para resaltar el destino. */
function daysOf(start: number, end: number, tz: string): number[] {
  const first = startOfDay(start, tz);
  const last = startOfDay(Math.max(start, end - 1), tz);
  const days: number[] = [];
  for (let day = first; day <= last; day = addDays(day, 1, tz)) days.push(day);
  return days;
}

export function useDragEvent(options: {
  tz: string;
  onMove(o: Occurrence, start: number, end: number): void;
}) {
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dropDays, setDropDays] = useState<number[]>([]);
  const active = useRef<Active | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const cancel = useCallback(() => {
    active.current = null;
    setPreview(null);
    setDraggingKey(null);
    setDropDays([]);
  }, []);

  const begin = useCallback(
    (
      occurrence: Occurrence,
      calendar: CalendarConfig | undefined,
      event: ReactPointerEvent<HTMLElement>,
      params: DragStartParams,
    ) => {
      if (calendar?.readOnly === true || occurrence.readOnly) return; // §3.1.7
      const rect = event.currentTarget.getBoundingClientRect();
      active.current = {
        occurrence,
        mode: params.mode,
        kind: params.kind ?? 'move',
        startX: event.clientX,
        startY: event.clientY,
        width: rect.width,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        span: Math.max(1, params.span ?? 1),
        dayWidth: params.dayWidth ?? 0,
        weekHeight: params.weekHeight ?? 0,
        moved: false,
        preview: null,
      };
    },
    [],
  );

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const a = active.current;
      if (a === null) return;
      const dx = event.clientX - a.startX;
      const dy = event.clientY - a.startY;
      if (!a.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!a.moved) {
        a.moved = true;
        setDraggingKey(a.occurrence.key);
      }

      const tz = latest.current.tz;
      let start = a.occurrence.start;
      let end = a.occurrence.end;
      if (a.mode === 'month') {
        const unit = a.width > 0 ? a.width / a.span : a.dayWidth;
        const dayUnit = unit > 0 ? unit : 1;
        const days = Math.round(dx / dayUnit);
        const weeks = a.weekHeight > 0 ? Math.round(dy / a.weekHeight) : 0;
        const shift = days + weeks * 7;
        start = addDays(a.occurrence.start, shift, tz);
        end = addDays(a.occurrence.end, shift, tz);
      } else if (a.mode === 'band') {
        const dayUnit = a.dayWidth > 0 ? a.dayWidth : 1;
        const days = Math.round(dx / dayUnit);
        start = addDays(a.occurrence.start, days, tz);
        end = addDays(a.occurrence.end, days, tz);
      } else {
        const dayUnit = a.dayWidth > 0 ? a.dayWidth : 1;
        const days = a.kind === 'move' ? Math.round(dx / dayUnit) : 0;
        const delta = snap((dy / HOUR_H) * 60) * 60_000;
        if (a.kind === 'move') {
          start = addDays(a.occurrence.start, days, tz) + delta;
          end = addDays(a.occurrence.end, days, tz) + delta;
        } else if (a.kind === 'resize-end') {
          end = Math.max(a.occurrence.start + MIN_DURATION * 60_000, a.occurrence.end + delta);
        } else {
          start = Math.min(a.occurrence.end - MIN_DURATION * 60_000, a.occurrence.start + delta);
        }
      }

      a.preview = { start, end };
      const x = event.clientX - a.offsetX;
      const y = event.clientY - a.offsetY;
      setPreview({
        occurrence: a.occurrence,
        start,
        end,
        label:
          a.mode === 'month' || a.mode === 'band'
            ? `→ ${shortDay(start, tz)}`
            : `${shortDay(start, tz)} · ${timeLabel(start, tz)}–${timeLabel(end, tz)}`,
        width: a.width,
        x,
        y,
      });
      setDropDays(daysOf(start, end, tz));
    };

    const onPointerUp = () => {
      const a = active.current;
      active.current = null;
      setPreview(null);
      setDraggingKey(null);
      setDropDays([]);
      if (a === null || !a.moved || a.preview === null) return;
      if (a.preview.start === a.occurrence.start && a.preview.end === a.occurrence.end) return;
      latest.current.onMove(a.occurrence, a.preview.start, a.preview.end);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && active.current !== null) {
        event.preventDefault();
        cancel();
      }
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [cancel]);

  return { preview, draggingKey, dropDays, begin };
}
