// Autocompletado de enlaces internos tras `[[`.
// Usa `@codemirror/autocomplete`; el filtrado ignora mayúsculas y acentos.

import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';

const MAX_OPTIONS = 50;

/** Sin acentos, sin mayúsculas: para comparar lo escrito con los candidatos. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Nombre visible de un fichero: el último segmento, sin la extensión `.md`. */
function baseName(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base.replace(/\.md$/i, '');
}

/** Ruta sin `.md`, la que se inserta cuando el nombre está repetido. */
function pathWithoutExt(path: string): string {
  return path.replace(/\.md$/i, '');
}

/**
 * Fin del nombre que se completa: el primer `|` (alias), `]`, espacio o salto.
 * Lo que sigue a `|` no forma parte de la consulta.
 */
function nameEnd(state: EditorState, from: number): number {
  const lineEnd = state.doc.lineAt(from).to;
  const rest = state.sliceDoc(from, lineEnd);
  const boundary = /[|\]\s]/.exec(rest);
  return from + (boundary === null ? rest.length : boundary.index);
}

/**
 * Fuente de autocompletado para `[[`. La ruta completa se inserta solo cuando
 * el nombre del fichero está repetido entre los candidatos.
 */
export function linkCompletionSource(linkCandidates: () => string[]): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const before = context.matchBefore(/\[\[[^\]\n]*$/);
    if (before === null) return null;

    const candidates = linkCandidates();
    const counts = new Map<string, number>();
    for (const path of candidates) {
      const key = normalize(baseName(path));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const from = context.pos - before.text.length + 2;
    const end = nameEnd(context.state, from);
    const query = normalize(context.state.sliceDoc(from, end));

    // `closeBrackets` pudo añadir `]]` tras el cursor: consúmelos con la
    // inserción para no duplicarlos y dejar el cursor después de ellos.
    const adjacentClose = context.state.sliceDoc(context.pos, context.pos + 2) === ']]';
    const to = adjacentClose ? context.pos + 2 : end;
    const alias = !adjacentClose && context.state.sliceDoc(end, end + 1) === '|';

    const options: Completion[] = [];
    for (const path of candidates) {
      if (options.length >= MAX_OPTIONS) break;
      const name = baseName(path);
      if (!normalize(name).includes(query)) continue;
      const repeated = (counts.get(normalize(name)) ?? 0) > 1;
      const inserted = repeated ? pathWithoutExt(path) : name;
      options.push({
        label: name,
        detail: repeated ? pathWithoutExt(path) : undefined,
        apply: alias ? inserted : `${inserted}]]`,
      });
    }
    if (options.length === 0) return null;

    // Al consumir `]]` el patrón del filtro incluiría corchetes que el nombre no
    // tiene; la fuente ya filtra por la consulta, así que se desactiva.
    return adjacentClose
      ? { from, to, options, filter: false }
      : { from, to, options, validFor: /^[^\]\n]*$/ };
  };
}
