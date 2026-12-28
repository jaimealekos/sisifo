// Regresión de maquetación de la rejilla del mes (TODO 2026-10-12). happy-dom no
// calcula posiciones, así que se comprueba la estructura que evita el solape: una
// sola rejilla de 7 columnas y filas de semana que no son rejillas anidadas.
import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { zonedToUtc } from '@memento/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DateTimeField, type DateRange } from '../../src/datepicker/index.ts';

const MADRID = 'Europe/Madrid';
const NOW = zonedToUtc({ year: 2026, month: 10, day: 14, hour: 10, minute: 0 }, MADRID);

let sheet: HTMLStyleElement | null = null;

/** Carga los estilos del selector, que en la app importa `main.tsx` y no el componente. */
function withStylesheet(): void {
  sheet = document.createElement('style');
  sheet.textContent = readFileSync(new URL('../../src/datepicker/datepicker.css', import.meta.url), 'utf8');
  document.head.append(sheet);
}

afterEach(() => {
  cleanup();
  sheet?.remove();
  sheet = null;
});

test('La rejilla del mes es una sola: las filas de la semana no son rejillas anidadas', () => {
  withStylesheet();
  const value: DateRange = { start: NOW, end: NOW + 3_600_000, allDay: false };
  render(
    <DateTimeField variant="row" value={value} tz={MADRID} now={NOW} weekNumbers={false} onChange={() => {}} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));

  const grid = document.querySelector('.dp-grid');
  const rows = document.querySelectorAll('.dp-week');
  assert.ok(grid instanceof HTMLElement);
  assert.equal(rows.length, 6, 'octubre de 2026 ocupa seis semanas');
  assert.equal(window.getComputedStyle(grid).display, 'grid', 'la rejilla del mes es la única rejilla');
  assert.match(window.getComputedStyle(grid).gridTemplateColumns, /repeat\(7/);
  for (const row of rows) {
    assert.equal(
      window.getComputedStyle(row).display,
      'contents',
      'la fila de la semana no puede generar otra rejilla',
    );
  }
});
