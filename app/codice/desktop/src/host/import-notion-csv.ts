// Lector de CSV para las exportaciones de Notion y generación de la nota con tabla.

import { t } from '../i18n/index.ts';

/** Filas máximas (cabecera incluida) para crear además una nota con tabla. */
export const MAX_CSV_TABLE_ROWS = 500;

/** Error de un CSV con unas comillas sin cerrar. */
export class NotionCsvError extends Error {
  constructor() {
    super(t('El CSV está incompleto: hay unas comillas sin cerrar.'));
    this.name = 'NotionCsvError';
  }
}

/**
 * Lee un CSV RFC 4180 en filas de celdas. Acepta comas, comillas escapadas (`""`)
 * y saltos de línea dentro de campos entre comillas; quita un BOM inicial del
 * fichero, pero conserva un BOM que aparezca dentro de un campo.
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

  if (inQuotes) throw new NotionCsvError();
  if (field !== '' || row.length > 0) pushRow();
  return rows;
}

function escapeCell(value: string): string {
  return value.replaceAll('|', '\\|').replace(/\r\n|\r|\n/g, '<br>');
}

/** Convierte las filas de un CSV en una tabla Markdown; la primera fila es la cabecera. */
export function csvToMarkdownTable(rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) return '';
  const width = Math.max(1, ...rows.map((row) => row.length));
  const line = (cells: readonly string[]): string => {
    const values: string[] = [];
    for (let index = 0; index < width; index += 1) values.push(escapeCell(cells[index] ?? ''));
    return `| ${values.join(' | ')} |`;
  };
  const separator = `| ${Array.from({ length: width }, () => '---').join(' | ')} |`;
  const lines = [line(rows[0]!), separator];
  for (const row of rows.slice(1)) lines.push(line(row));
  return `${lines.join('\n')}\n`;
}
