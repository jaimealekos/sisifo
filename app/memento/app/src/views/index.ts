// Interfaz pública del módulo ui-views.
import { createElement } from 'react';
import type { CalendarConfig, Occurrence, OccurrenceRef } from '@memento/core';
import type { ViewKind } from '../layout/index.ts';
import { MonthView } from './MonthView.tsx';
import { TimeGridView } from './TimeGridView.tsx';
import { AgendaView } from './AgendaView.tsx';

export { Header, type HeaderProps } from './Header.tsx';

export interface ViewProps {
  view: ViewKind;
  anchor: number;
  now: number;
  tz: string;
  occurrences: Occurrence[]; // del rango viewRange(view, anchor)
  calendars: Map<string, CalendarConfig>; // para readOnly y clase de color
  weekNumbers: boolean;
  selected: OccurrenceRef | null;
  onOpen(o: Occurrence, anchorRect: DOMRect): void; // abre la ficha (ui-event)
  onCreate(start: number, end: number, allDay: boolean, anchorRect: DOMRect): void; // doble clic o arrastre en vacío
  onMove(o: Occurrence, start: number, end: number): void; // soltar tras mover o redimensionar
  onPickDay(day: number): void; // clic en el número de día del mes → vista día
  onPickWeek?(day: number): void; // clic en el número de semana → vista semana (si no, cae en onPickDay)
}

/** Elige la vista según `view`: mes, semana/día o agenda. Re-monta al cambiar de periodo para animar (§3.4). */
export function CalendarView(p: ViewProps) {
  const key = `${p.view}-${p.anchor}`;
  if (p.view === 'month') return createElement(MonthView, { ...p, key });
  if (p.view === 'agenda') return createElement(AgendaView, { ...p, key });
  return createElement(TimeGridView, { ...p, key });
}
