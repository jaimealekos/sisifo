// Punto de entrada del módulo store (solo Node: usa node:fs/promises).
export { ContactStore } from './sync.ts';
export type { BookConfig, SyncResult } from './sync.ts';
export type { PendingOp } from './outbox.ts';
export type { ContactConflict } from './cache.ts';
