// Analizador del Tasks.json de Google Takeout (Google Tasks).

import { msg, t } from '../i18n/index.ts';
import { DEFAULT_LIST_TITLE, type Task, type TodoList } from '../model.ts';
import { buildImportResult, cleanImportText } from './collect.ts';
import type { ImportFile, ImportResult } from './types.ts';

/** Error cuando el texto no tiene la forma esperada de Tasks.json. */
export const GOOGLE_TASKS_FORMAT_ERROR = msg(
  'No es un Tasks.json de Google Tasks: se esperaba una lista de listas con tareas.',
);

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

/** Obtiene el array de listas de las envolturas habituales de Takeout. */
function taskListsFrom(root: unknown): unknown[] {
  if (Array.isArray(root)) return root;
  if (isRecord(root)) {
    const direct = asArray(root.items) ?? asArray(root.taskLists) ?? asArray(root.lists);
    if (direct !== undefined) return direct;
  }
  throw new Error(t(GOOGLE_TASKS_FORMAT_ERROR));
}

function tasksFrom(list: JsonRecord): unknown[] {
  if (Array.isArray(list.tasks)) return list.tasks;
  if (isRecord(list.tasks)) {
    if (Array.isArray(list.tasks.items)) return list.tasks.items;
    throw new Error(t(GOOGLE_TASKS_FORMAT_ERROR));
  }
  if (Array.isArray(list.items)) return list.items;
  // Una lista vacía de Google trae al menos su título; sin él, el fichero es de otra cosa.
  if (typeof list.title !== 'string') throw new Error(t(GOOGLE_TASKS_FORMAT_ERROR));
  return [];
}

function parseList(
  rawList: unknown,
  newId: () => string,
): { list: TodoList; dates: number; notes: number } {
  if (!isRecord(rawList)) throw new Error(t(GOOGLE_TASKS_FORMAT_ERROR));

  const rawTitle = typeof rawList.title === 'string' ? cleanImportText(rawList.title) : '';
  const title = rawTitle === '' ? DEFAULT_LIST_TITLE : rawTitle;
  const tasks: Task[] = [];
  let dates = 0;
  let notes = 0;

  for (const rawTask of tasksFrom(rawList)) {
    if (!isRecord(rawTask)) throw new Error(t(GOOGLE_TASKS_FORMAT_ERROR));
    const text = typeof rawTask.title === 'string' ? cleanImportText(rawTask.title) : '';
    if (text === '') continue;

    if (typeof rawTask.notes === 'string' && rawTask.notes.trim() !== '') notes += 1;
    if (typeof rawTask.due === 'string' && rawTask.due.trim() !== '') dates += 1;

    const status = typeof rawTask.status === 'string' ? rawTask.status.trim().toLowerCase() : '';
    const completed = rawTask.completed;
    const completedFlag =
      completed === true || (typeof completed === 'string' && completed.trim() !== '');
    const done = status === 'completed' || (status === '' && completedFlag);

    tasks.push({ id: newId(), text, done, urgent: false });
  }

  return { list: { id: newId(), title, tasks }, dates, notes };
}

/** Lee un Tasks.json de Google Takeout. `completed` pasa a tarea hecha. */
export function parseGoogleTasksJson(
  _fileName: string,
  text: string,
  newId: () => string,
): ImportResult {
  let root: unknown;
  try {
    root = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(t(GOOGLE_TASKS_FORMAT_ERROR), { cause: error });
  }

  const lists: TodoList[] = [];
  let dates = 0;
  let notes = 0;
  for (const rawList of taskListsFrom(root)) {
    const parsed = parseList(rawList, newId);
    lists.push(parsed.list);
    dates += parsed.dates;
    notes += parsed.notes;
  }
  return buildImportResult(lists, dates, notes);
}

/** Lee varios Tasks.json y suma sus listas y resúmenes. */
export function parseGoogleTasksFiles(
  files: readonly ImportFile[],
  newId: () => string,
): ImportResult {
  const lists: TodoList[] = [];
  let dates = 0;
  let notes = 0;
  for (const file of files) {
    const result = parseGoogleTasksJson(file.name, file.text, newId);
    lists.push(...result.lists);
    dates += result.summary.discarded.dates;
    notes += result.summary.discarded.notes;
  }
  return buildImportResult(lists, dates, notes);
}
