// Lógica pura de quitar y poner apps en caliente: atajos de las activas, cambios de la
// lista de quitadas, vecina al quitar la activa y validación de la bienvenida.

import { enabledApps } from './registry.ts';
import type { AppEntry } from './registry.ts';

/** Atajos globales solo de las apps activas. */
export function shortcutsForEnabled(
  entries: readonly AppEntry[],
  disabled: readonly string[],
  shortcuts: Record<string, string>,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of enabledApps(entries, disabled)) {
    const value = shortcuts[entry.id];
    if (value !== undefined) map[entry.id] = value;
  }
  return map;
}

/**
 * Lista de apps quitadas tras un parche `{id: boolean}`. Ignora ids y valores que no
 * valen; devuelve null si el parche dejaría la suite sin ninguna app.
 */
export function nextDisabledApps(
  entries: readonly AppEntry[],
  disabled: readonly string[],
  patch: Readonly<Record<string, unknown>>,
): string[] | null {
  const known = new Set(entries.map((entry) => entry.id));
  const off = new Set(disabled.filter((id) => known.has(id)));
  // Si la lista guardada las tenía todas, la regla de `enabledApps` las da por activas.
  if (entries.length > 0 && entries.every((entry) => off.has(entry.id))) off.clear();
  for (const [id, value] of Object.entries(patch)) {
    if (typeof value !== 'boolean' || !known.has(id)) continue;
    if (value) off.delete(id);
    else off.add(id);
  }
  const next = entries.filter((entry) => off.has(entry.id)).map((entry) => entry.id);
  return next.length >= entries.length ? null : next;
}

/** Vecina de la app quitada: la siguiente activa en el orden del registro, dando la vuelta. */
export function neighbourAfterRemoval<T extends { id: string }>(
  all: readonly T[],
  remaining: readonly T[],
  removedId: string,
): T | undefined {
  const byId = new Map(remaining.map((entry) => [entry.id, entry]));
  const index = all.findIndex((entry) => entry.id === removedId);
  if (index === -1) return remaining[0];
  for (let step = 1; step <= all.length; step += 1) {
    const candidate = all[(index + step) % all.length];
    if (candidate === undefined) continue;
    const found = byId.get(candidate.id);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Lo que manda la bienvenida al terminar. */
export interface SetupSelection {
  apps: string[];
  startWithWindows: boolean;
}

/** Valida la elección de la bienvenida (apps conocidas, sin repetir, al menos una). */
export function parseSetupSelection(value: unknown, knownIds: readonly string[]): SetupSelection | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.apps) || typeof record.startWithWindows !== 'boolean') return null;
  const known = new Set(knownIds);
  const apps: string[] = [];
  for (const item of record.apps) {
    if (typeof item !== 'string' || !known.has(item)) return null;
    if (!apps.includes(item)) apps.push(item);
  }
  if (apps.length === 0) return null;
  return { apps, startWithWindows: record.startWithWindows };
}
