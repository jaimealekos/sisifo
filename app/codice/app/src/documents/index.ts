// Interfaz pública del módulo ui-documents.

export { DocumentStore, NotTextError, SAVE_DELAY_MS } from './store.ts';
export type { DocumentEvent, OpenDocument } from './store.ts';
export { combineBlocks, conflictBlocks, parseConflictCopy } from './conflicts.ts';
export type { ConflictBlock, ConflictCopy } from './conflicts.ts';
