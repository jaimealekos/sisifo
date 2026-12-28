// Lector de CSV (RFC 4180) sin dependencias: comillas, comas y saltos de línea.

import { msg, t } from '../i18n/index.ts';

/** Error de un fichero cortado: seguir juntaría el resto en una sola celda. */
export const CSV_UNCLOSED_QUOTES_ERROR = msg(
  'El CSV está incompleto: hay unas comillas sin cerrar. Vuelve a exportarlo.',
);

/**
 * Lee un CSV en filas de celdas. Acepta campos entre comillas con comas,
 * comillas escapadas (`""`) y saltos de línea; ignora un BOM inicial.
 * Con unas comillas sin cerrar lanza un error.
 * Conserva el resto del texto tal cual (incluido un BOM dentro de un campo).
 */
export function parseCsv(text: string): string[][] {
  const input = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;

  const pushField = (): void => {
    row.push(field);
    field = '';
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (index < input.length) {
    const char = input[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 2;
        } else {
          inQuotes = false;
          index += 1;
        }
      } else {
        field += char;
        index += 1;
      }
      continue;
    }

    if (char === '"' && field === '') {
      inQuotes = true;
      index += 1;
    } else if (char === ',') {
      pushField();
      index += 1;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      pushRow();
      index += 1;
    } else {
      field += char;
      index += 1;
    }
  }

  if (inQuotes) throw new Error(t(CSV_UNCLOSED_QUOTES_ERROR));
  if (field !== '' || row.length > 0) pushRow();
  return rows;
}
