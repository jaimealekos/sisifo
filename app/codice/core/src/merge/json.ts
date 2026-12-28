// Fusión de JSON por claves. Si alguna entrada no es JSON válido o hay conflicto de hoja, remote manda.

import { mergeText, type MergeResult } from './text.ts';

const DEFAULT_INDENT = 2;
const BOM = '\uFEFF';

/** Igualdad profunda entre valores JSON (incluye undefined para claves ausentes). */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, i) => deepEqual(value, b[i]));
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Lee una clave propia; `{}` y `Object.prototype` no deben confundirse con `__proto__`. */
function getOwn(object: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/** Asigna sin pasar por el setter de `__proto__` de Object.prototype. */
function setKey(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

interface MergeOutcome {
  conflict: boolean;
  value: unknown;
}

function mergeValue(base: unknown, local: unknown, remote: unknown): MergeOutcome {
  if (deepEqual(local, remote)) return { conflict: false, value: local };
  if (deepEqual(local, base)) return { conflict: false, value: remote };
  if (deepEqual(remote, base)) return { conflict: false, value: local };

  if (isPlainObject(base) && isPlainObject(local) && isPlainObject(remote)) {
    const result: Record<string, unknown> = {};
    const keys = [...Object.keys(local)];
    for (const key of Object.keys(remote)) {
      if (!Object.hasOwn(local, key)) keys.push(key);
    }
    for (const key of keys) {
      const child = mergeValue(getOwn(base, key), getOwn(local, key), getOwn(remote, key));
      if (child.conflict) return { conflict: true, value: undefined };
      if (child.value !== undefined) setKey(result, key, child.value);
    }
    return { conflict: false, value: result };
  }

  return { conflict: true, value: undefined };
}

/** Primera línea sangrada de `local`: tabulador o número de espacios; 2 por defecto. */
function detectIndent(local: string): number | string {
  for (const line of local.split('\n')) {
    const match = /^([ \t]+)\S/.exec(line);
    if (match !== null) {
      const whitespace = match[1] ?? '';
      return whitespace.startsWith('\t') ? '\t' : whitespace.length;
    }
  }
  return DEFAULT_INDENT;
}

function stripBom(text: string): string {
  return text.startsWith(BOM) ? text.slice(1) : text;
}

/** Fusión de JSON por claves. Si alguno no es JSON válido, delega en mergeText. */
export function mergeJson(base: string, local: string, remote: string): MergeResult {
  let baseValue: unknown;
  let localValue: unknown;
  let remoteValue: unknown;
  try {
    baseValue = JSON.parse(stripBom(base));
    localValue = JSON.parse(stripBom(local));
    remoteValue = JSON.parse(stripBom(remote));
  } catch {
    return mergeText(base, local, remote);
  }

  const merged = mergeValue(baseValue, localValue, remoteValue);
  if (merged.conflict) return { clean: false, text: remote };

  const text = JSON.stringify(merged.value, null, detectIndent(stripBom(local))) +
    (local.endsWith('\n') ? '\n' : '');
  let styled = local.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
  if (local.startsWith(BOM)) styled = BOM + styled;
  return { clean: true, text: styled };
}
