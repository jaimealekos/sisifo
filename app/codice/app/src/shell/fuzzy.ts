// Coincidencia difusa para el selector rápido y la paleta. Pura y sin dependencias.

/** Premio por cada letra acertada. */
const MATCH_SCORE = 1;
/** Premio por acertar al inicio de una palabra. */
const WORD_BONUS = 8;
/** Premio por acertar la letra contigua a la anterior. */
const CONTIGUOUS_BONUS = 4;
/** Premio máximo por empezar cerca del principio del texto. */
const START_BONUS = 8;

/** Minúsculas y sin acentos, conservando un solo carácter por letra. */
function foldChar(char: string): string {
  return char
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}_]/u.test(char);
}

/**
 * Puntuación de coincidencia difusa (sin mayúsculas ni acentos, letras en orden, premia inicios
 * de palabra y contigüidad); null si no coincide. Devuelve también las posiciones para resaltar.
 */
export function fuzzyMatch(query: string, text: string): { score: number; positions: number[] } | null {
  const needle = foldText(query).replace(/\s+/g, '');
  if (needle === '') return null;

  const positions: number[] = [];
  let next = 0;
  for (let i = 0; i < text.length && next < needle.length; i += 1) {
    const folded = foldChar(text[i]!);
    if (folded !== needle[next]) continue;
    positions.push(i);
    next += 1;
  }
  if (next < needle.length) return null;

  let score = 0;
  for (let i = 0; i < positions.length; i += 1) {
    const position = positions[i]!;
    score += MATCH_SCORE;
    if (position === 0 || !isWordChar(text[position - 1]!)) score += WORD_BONUS;
    if (i > 0 && position === positions[i - 1]! + 1) score += CONTIGUOUS_BONUS;
  }
  const first = positions[0]!;
  score += first === 0 ? START_BONUS : Math.max(0, START_BONUS - first);
  return { score, positions };
}

/** Minúsculas y sin acentos. */
function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
