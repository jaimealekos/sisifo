// Comandos de formato del editor.
// Son StateCommand de CodeMirror: devuelven false si no aplican.

import type { ChangeSpec, EditorState, StateCommand, Transaction } from '@codemirror/state';

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/** Líneas tocadas por la selección principal, de la primera a la última. */
function selectedLines(state: EditorState): { from: number; to: number; text: string }[] {
  const range = state.selection.main;
  const start = state.doc.lineAt(range.from).number;
  const end = state.doc.lineAt(range.to).number;
  const lines: { from: number; to: number; text: string }[] = [];
  for (let n = start; n <= end; n++) {
    const line = state.doc.line(n);
    lines.push({ from: line.from, to: line.to, text: line.text });
  }
  return lines;
}

/** Aplica `transform` a cada línea tocada; false si ninguna cambia. */
function editLines(target: Target, transform: (text: string) => string): boolean {
  const changes: ChangeSpec[] = [];
  for (const line of selectedLines(target.state)) {
    const next = transform(line.text);
    if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next });
  }
  if (changes.length === 0) return false;
  target.dispatch(target.state.update({ changes, scrollIntoView: true }));
  return true;
}

/** Cambios que envuelven `from`..`to` con `marker`. */
function wrapChanges(from: number, to: number, marker: string): ChangeSpec[] {
  return [
    { from, insert: marker },
    { from: to, insert: marker },
  ];
}

/** Nº de caracteres `char` contiguos justo antes de `pos`. */
function runBefore(state: EditorState, pos: number, char: string): number {
  let count = 0;
  while (pos - count - 1 >= 0 && state.sliceDoc(pos - count - 1, pos - count) === char) count++;
  return count;
}

/** Nº de caracteres `char` contiguos justo después de `pos`. */
function runAfter(state: EditorState, pos: number, char: string): number {
  let count = 0;
  while (pos + count < state.doc.length && state.sliceDoc(pos + count, pos + count + 1) === char) count++;
  return count;
}

/**
 * Cuántos caracteres hay que quitar a cada lado para desenvolver la marca, o
 * null si no procede. En los asteriscos hay que respetar las capas solapadas:
 * `*` (cursiva) solo se quita si el tramo contiguo es impar (un `**` es
 * negrita, no cursiva) y `**` (negrita) se quita si hay al menos dos.
 */
function layerToRemove(char: string, length: number, before: number, after: number): number | null {
  if (char === '*') {
    if (length === 1) return before % 2 === 1 && after % 2 === 1 ? 1 : null;
    if (length === 2) return before >= 2 && after >= 2 ? 2 : null;
  }
  return before >= length && after >= length ? length : null;
}

/** Cambios que quitan `count` caracteres por fuera de `from`..`to`. */
function unwrapOutside(from: number, to: number, count: number): ChangeSpec[] {
  return [
    { from: from - count, to: from },
    { from: to, to: to + count },
  ];
}

/** Cambios que quitan `count` caracteres al principio y al final de `from`..`to`. */
function unwrapInside(from: number, to: number, count: number): ChangeSpec[] {
  return [
    { from, to: from + count },
    { from: to - count, to },
  ];
}

/** Envuelve o desenvuelve con una marca simétrica (`**`, `*`, `~~`, `==`, `` ` ``). */
function markCommand(marker: string): StateCommand {
  const char = marker[0] ?? '';
  const length = marker.length;
  return (target) => {
    const range = target.state.selection.main;

    // Sin selección: palabra bajo el cursor o marcas con el cursor en medio.
    if (range.empty) {
      const word = target.state.wordAt(range.from);
      if (word === null) {
        target.dispatch(
          target.state.update({
            changes: { from: range.from, insert: marker + marker },
            selection: { anchor: range.from + length },
          }),
        );
        return true;
      }
      const remove = layerToRemove(
        char,
        length,
        runBefore(target.state, word.from, char),
        runAfter(target.state, word.to, char),
      );
      if (remove !== null) {
        target.dispatch(
          target.state.update({
            changes: unwrapOutside(word.from, word.to, remove),
            selection: { anchor: range.from - remove },
          }),
        );
      } else {
        target.dispatch(
          target.state.update({
            changes: wrapChanges(word.from, word.to, marker),
            selection: { anchor: range.from + length },
          }),
        );
      }
      return true;
    }

    // Con selección: primero marcas por fuera; si no, marcas incluidas en ella.
    const outside = layerToRemove(
      char,
      length,
      runBefore(target.state, range.from, char),
      runAfter(target.state, range.to, char),
    );
    const inside =
      outside === null && range.to - range.from >= 2 * length
        ? layerToRemove(
            char,
            length,
            runAfter(target.state, range.from, char),
            runBefore(target.state, range.to, char),
          )
        : null;
    const remove = outside ?? inside;
    if (remove === null) {
      target.dispatch(
        target.state.update({
          changes: wrapChanges(range.from, range.to, marker),
          selection: { anchor: range.from + length, head: range.to + length },
        }),
      );
    } else if (outside !== null) {
      target.dispatch(
        target.state.update({
          changes: unwrapOutside(range.from, range.to, remove),
          selection: { anchor: range.from - remove, head: range.to - remove },
        }),
      );
    } else {
      target.dispatch(
        target.state.update({
          changes: unwrapInside(range.from, range.to, remove),
          selection: { anchor: range.from, head: range.to - 2 * remove },
        }),
      );
    }
    return true;
  };
}

export const toggleBold = markCommand('**');
export const toggleItalic = markCommand('*');
export const toggleStrikethrough = markCommand('~~');
export const toggleHighlight = markCommand('==');
export const toggleInlineCode = markCommand('`');

/** `0` quita el título; `1`..`6` lo fijan. */
export function setHeading(level: 0 | 1 | 2 | 3 | 4 | 5 | 6): StateCommand {
  return (target) =>
    editLines(target, (text) => {
      const match = /^(#{1,6})(?:\s+|$)/.exec(text);
      const body = match === null ? text : text.slice(match[0].length);
      return level === 0 ? body : '#'.repeat(level) + ' ' + body;
    });
}

const CHECKBOX = /^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\]([^\n]*)$/;

/** Cambia `[ ]` ↔ `[x]`; null si la línea no tiene casilla. */
function toggleCheckbox(text: string): string | null {
  const match = CHECKBOX.exec(text);
  if (match === null) return null;
  const mark = match[2] === ' ' ? 'x' : ' ';
  return `${match[1]}[${mark}]${match[3]}`;
}

/** Crea la casilla si falta o cambia su estado si ya está. */
function toggleTaskText(text: string): string {
  return toggleCheckbox(text) ?? `- [ ] ${text}`;
}

export const toggleTask: StateCommand = (target) => editLines(target, toggleTaskText);

function listMarker(text: string): { indent: string; marker: string; body: string } | null {
  const match = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(text);
  if (match === null) return null;
  return { indent: match[1] ?? '', marker: match[2] ?? '', body: match[3] ?? '' };
}

export const toggleBulletList: StateCommand = (target) =>
  editLines(target, (text) => {
    const parsed = listMarker(text);
    if (parsed === null) return `- ${text}`;
    if (/^[-*+]$/.test(parsed.marker)) return parsed.indent + parsed.body;
    return `${parsed.indent}- ${parsed.body}`;
  });

export const toggleNumberedList: StateCommand = (target) =>
  editLines(target, (text) => {
    const parsed = listMarker(text);
    if (parsed === null) return `1. ${text}`;
    if (/^\d+\.$/.test(parsed.marker)) return parsed.indent + parsed.body;
    return `${parsed.indent}1. ${parsed.body}`;
  });

export const toggleQuote: StateCommand = (target) =>
  editLines(target, (text) => (/^>\s?/.test(text) ? text.replace(/^>\s?/, '') : `> ${text}`));

export const indentList: StateCommand = (target) =>
  editLines(target, (text) => (listMarker(text) === null ? text : `\t${text}`));

export const outdentList: StateCommand = (target) =>
  editLines(target, (text) => {
    if (listMarker(text) === null) return text;
    if (text.startsWith('\t')) return text.slice(1);
    const spaces = /^ {1,2}/.exec(text);
    return spaces === null ? text : text.slice(spaces[0].length);
  });

export const insertLink: StateCommand = ({ state, dispatch }) => {
  const range = state.selection.main;
  if (range.empty) {
    dispatch(
      state.update({
        changes: { from: range.from, insert: '[[]]' },
        selection: { anchor: range.from + 2 },
      }),
    );
    return true;
  }
  const text = state.sliceDoc(range.from, range.to);
  dispatch(
    state.update({
      changes: { from: range.from, to: range.to, insert: `[[${text}]]` },
      selection: { anchor: range.from + 2, head: range.from + 2 + text.length },
    }),
  );
  return true;
};

/** Marca o desmarca la casilla de la línea `line` (0-based); null si no tiene. */
export function toggleTaskAtLine(state: EditorState, line: number): Transaction | null {
  if (line < 0 || line >= state.doc.lines) return null;
  const target = state.doc.line(line + 1);
  const next = toggleCheckbox(target.text);
  if (next === null) return null;
  return state.update({ changes: { from: target.from, to: target.to, insert: next } });
}

/** Igual sobre texto plano; null si la línea no tiene casilla. Conserva los saltos. */
export function toggleTaskInText(text: string, line: number): string | null {
  const lines = text.split('\n');
  if (line < 0 || line >= lines.length) return null;
  const next = toggleCheckbox(lines[line] ?? '');
  if (next === null) return null;
  lines[line] = next;
  return lines.join('\n');
}
