// Decodificación UTF-8 estricta y decisión de si un fichero es fusionable.

import { splitPath } from '../paths/paths.ts';

const MERGEABLE_EXTENSIONS = new Set([
  'md',
  'markdown',
  'txt',
  'canvas',
  'json',
  'css',
  'csv',
  'yml',
  'yaml',
]);

/** true si la extensión es de texto fusionable: md, markdown, txt, canvas, json, css, csv, yml, yaml. */
export function isMergeablePath(path: string): boolean {
  return MERGEABLE_EXTENSIONS.has(splitPath(path).ext);
}

/** UTF-8 estricto (TextDecoder con fatal: true). null si no es UTF-8 válido. Conserva el BOM si lo hay. */
export function decodeText(data: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return null;
  }
}

export function encodeText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
