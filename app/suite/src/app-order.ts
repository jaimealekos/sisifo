// Orden de las apps elegido por el usuario al arrastrar los botones de la barra. Lógica pura.

/** Entradas en el orden guardado; las que no figuran en él van detrás, en su orden de origen. */
export function orderedApps<T extends { id: string }>(entries: readonly T[], order: readonly string[]): T[] {
  const position = new Map(order.map((id, index) => [id, index]));
  return entries
    .map((entry, index) => ({ entry, rank: position.get(entry.id) ?? order.length + index }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
}

/**
 * Orden completo tras recolocar las apps visibles: cada app quitada conserva su hueco. Devuelve
 * null si `visible` no es una permutación exacta de las apps puestas.
 */
export function mergeAppOrder(
  current: readonly string[],
  enabled: readonly string[],
  visible: unknown,
): string[] | null {
  if (!Array.isArray(visible) || visible.length !== enabled.length) return null;
  const requested = new Set<unknown>(visible);
  if (requested.size !== enabled.length || !enabled.every((id) => requested.has(id))) return null;
  const queue = [...(visible as string[])];
  return current.map((id) => (requested.has(id) ? queue.shift()! : id));
}
