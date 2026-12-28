// Lectura y escritura del formato de `tareas.md` (varias listas con título).

import { DEFAULT_LIST_TITLE, type Task, type TodoList } from './model.ts';
import { cleanText, splitUrgent } from './util.ts';

const BULLET = '- ';
const STAR = '* ';
const LIST_PREFIX = '## ';

/** Línea de tarea: `- [ ] texto`, `- [x] texto`, con `*` o espacios iniciales. */
const TASK_LINE = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/;

/** Quita un `- ` o `* ` inicial; una línea suelta `-` o `*` se trata como vacía. */
function stripBullet(text: string): string {
  if (text === '-' || text === '*') return '';
  if (text.startsWith(BULLET)) return cleanText(text.slice(BULLET.length));
  if (text.startsWith(STAR)) return cleanText(text.slice(STAR.length));
  return text;
}

/** Pendientes primero y hechas al final, conservando el orden relativo de cada grupo. */
function orderDone(tasks: readonly Task[]): Task[] {
  return [...tasks.filter((task) => !task.done), ...tasks.filter((task) => task.done)];
}

/**
 * Lee una línea no vacía y no comentario como tarea. Devuelve `undefined` si no
 * queda texto. Aplica `*`, `[X]`, espacios iniciales y la marca `! ` al leer.
 */
function parseTaskLine(line: string, newId: () => string): Task | undefined {
  const match = TASK_LINE.exec(line);
  if (match !== null) {
    const parsed = splitUrgent(cleanText(match[2] ?? ''));
    if (parsed.text === '') return undefined;
    return { id: newId(), text: parsed.text, done: match[1] !== ' ', urgent: parsed.urgent };
  }
  const parsed = splitUrgent(stripBullet(cleanText(line)));
  if (parsed.text === '') return undefined;
  return { id: newId(), text: parsed.text, done: false, urgent: parsed.urgent };
}

/**
 * Lee `tareas.md` como lista de listas. Ignora el BOM inicial y acepta `\r\n`.
 * Las tareas previas al primer `## ` forman una lista «Tareas» que va la primera.
 * Nunca devuelve un array vacío.
 */
export function parseLists(markdown: string, newId: () => string): TodoList[] {
  const lists: TodoList[] = [];
  let current: TodoList | undefined;
  for (const rawLine of markdown.replace(/^\uFEFF/, '').split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const content = line.replace(/^\s+/, '');
    if (content.startsWith(LIST_PREFIX)) {
      const title = cleanText(content.slice(LIST_PREFIX.length));
      current = { id: newId(), title: title === '' ? DEFAULT_LIST_TITLE : title, tasks: [] };
      lists.push(current);
      continue;
    }

    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;

    const task = parseTaskLine(line, newId);
    if (task === undefined) continue;
    if (current === undefined) {
      current = { id: newId(), title: DEFAULT_LIST_TITLE, tasks: [] };
      lists.push(current);
    }
    current.tasks.push(task);
  }

  if (lists.length === 0) {
    return [{ id: newId(), title: DEFAULT_LIST_TITLE, tasks: [] }];
  }
  return lists.map((list) => ({ ...list, tasks: orderDone(list.tasks) }));
}

/** Escribe `tareas.md`: cabecera y, por lista, título y sus tareas. Termina en `\n`. */
export function serializeLists(lists: readonly TodoList[]): string {
  let text = '# Tareas\n';
  for (const list of lists) {
    text += `\n## ${list.title}\n`;
    if (list.tasks.length === 0) continue;
    const lines = list.tasks.map(
      (task) => `- [${task.done ? 'x' : ' '}] ${task.urgent ? '! ' : ''}${task.text}`,
    );
    text += `\n${lines.join('\n')}\n`;
  }
  return text;
}
