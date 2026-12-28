// Interfaz pública del módulo de fusión.

export { mergeText, type MergeResult } from './text.ts';
export { mergeJson } from './json.ts';
export { isMergeablePath, decodeText, encodeText } from './mergeable.ts';
export { conflictCopyPath } from './conflict.ts';
