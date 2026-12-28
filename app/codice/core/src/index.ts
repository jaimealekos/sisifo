// Punto de entrada del núcleo. Cada módulo añade aquí sus exportaciones públicas.
export * from './types.ts';
export * from './errors.ts';
export { sha256Hex } from './hash.ts';
export * from './paths/paths.ts';
export * from './merge/index.ts';
export * from './transport/http.ts';
export * from './sync/scanner.ts';
export * from './sync/engine.ts';
export * from './sync/journal.ts';
