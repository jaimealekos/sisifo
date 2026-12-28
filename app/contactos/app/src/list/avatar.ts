// Iniciales y tono estable del avatar (sin React).

export const AVATAR_TONES = 6;

/** Iniciales del nombre visible: hasta dos letras. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return '?';
  const fold = (char: string) => char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const first = fold(Array.from(words[0]!)[0] ?? '');
  const last = words.length > 1 ? fold(Array.from(words[words.length - 1]!)[0] ?? '') : '';
  return `${first}${last}`.toUpperCase() || '?';
}

/** Tono estable a partir de una semilla (mismo contacto, mismo tono). */
export function toneOf(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash % AVATAR_TONES;
}
