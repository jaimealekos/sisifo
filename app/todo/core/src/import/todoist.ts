// Analizador del CSV de un proyecto de Todoist (TYPE, CONTENT, …).

import { msg, t } from '../i18n/index.ts';
import { DEFAULT_LIST_TITLE, type TodoList } from '../model.ts';
import { buildImportResult, cleanImportText } from './collect.ts';
import { parseCsv } from './csv.ts';
import type { ImportFile, ImportResult } from './types.ts';

/** Error cuando el texto no tiene la cabecera esperada de Todoist. */
export const TODOIST_FORMAT_ERROR = msg(
  'No es un CSV de Todoist: se esperaba una cabecera con las columnas TYPE y CONTENT.',
);

type Cell = (row: readonly string[], column: number) => string;

const cell: Cell = (row, column) => (column < 0 ? '' : (row[column] ?? ''));

/** Nombre del proyecto a partir del nombre del fichero CSV. */
function projectName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const withoutExtension = base.replace(/\.csv$/i, '');
  return cleanImportText(withoutExtension) || DEFAULT_LIST_TITLE;
}

function headerColumn(header: readonly string[], name: string): number {
  return header.findIndex(
    (value) => value.replace(/\uFEFF/g, '').trim().toUpperCase() === name,
  );
}

function isDone(status: string): boolean {
  return status === 'completed' || status === 'done' || status === 'true' || status === '1';
}

/** true si el CSV lleva la cabecera de un proyecto de Todoist. */
export function isTodoistCsv(text: string): boolean {
  // Basta la primera línea: el resto puede ser enorme y de otra cosa.
  const header = parseCsv(text.slice(0, text.search(/\r|\n|$/)))[0] ?? [];
  return headerColumn(header, 'TYPE') >= 0 && headerColumn(header, 'CONTENT') >= 0;
}

/**
 * Lee un CSV de proyecto de Todoist. Cada sección pasa a lista
 * «Proyecto · Sección»; las notas y fechas se descartan y se cuentan.
 */
export function parseTodoistCsv(
  fileName: string,
  text: string,
  newId: () => string,
): ImportResult {
  const rows = parseCsv(text);
  const header = rows[0];
  if (header === undefined) throw new Error(t(TODOIST_FORMAT_ERROR));

  const typeColumn = headerColumn(header, 'TYPE');
  const contentColumn = headerColumn(header, 'CONTENT');
  if (typeColumn < 0 || contentColumn < 0) throw new Error(t(TODOIST_FORMAT_ERROR));

  const descriptionColumn = headerColumn(header, 'DESCRIPTION');
  const priorityColumn = headerColumn(header, 'PRIORITY');
  const dateColumn = headerColumn(header, 'DATE');
  const statusColumn = headerColumn(header, 'STATUS');

  const project = projectName(fileName);
  const lists: TodoList[] = [];
  let currentSection: string | undefined;
  let currentList: TodoList | undefined;
  let dates = 0;
  let notes = 0;

  for (const row of rows.slice(1)) {
    const type = cell(row, typeColumn).replace(/\uFEFF/g, '').trim().toLowerCase();
    if (type === '') continue;
    const content = cleanImportText(cell(row, contentColumn));

    if (type === 'note') {
      if (content !== '') notes += 1;
      continue;
    }
    if (type === 'section') {
      currentSection = content === '' ? undefined : content;
      currentList = undefined;
      continue;
    }
    if (type !== 'task' || content === '') continue;

    if (cell(row, dateColumn).replace(/\uFEFF/g, '').trim() !== '') dates += 1;
    if (cleanImportText(cell(row, descriptionColumn)) !== '') notes += 1;

    if (currentList === undefined) {
      const title =
        currentSection === undefined ? project : `${project} · ${currentSection}`;
      currentList = { id: newId(), title, tasks: [] };
      lists.push(currentList);
    }

    const priority = cell(row, priorityColumn).replace(/\uFEFF/g, '').trim();
    const status = cell(row, statusColumn).replace(/\uFEFF/g, '').trim().toLowerCase();
    currentList.tasks.push({
      id: newId(),
      text: content,
      done: isDone(status),
      urgent: priority === '1',
    });
  }

  return buildImportResult(lists, dates, notes);
}

/** Lee varios CSV de Todoist y suma sus listas y resúmenes. */
export function parseTodoistFiles(
  files: readonly ImportFile[],
  newId: () => string,
): ImportResult {
  const lists: TodoList[] = [];
  let dates = 0;
  let notes = 0;
  for (const file of files) {
    const result = parseTodoistCsv(file.name, file.text, newId);
    lists.push(...result.lists);
    dates += result.summary.discarded.dates;
    notes += result.summary.discarded.notes;
  }
  return buildImportResult(lists, dates, notes);
}
