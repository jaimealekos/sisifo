// Doble en memoria de IndexStore para las pruebas de core-engine.

import type { FileId, IndexCommit, IndexEntry, IndexSnapshot, IndexStore } from '../../src/types.ts';

/** Índice en memoria: mismo contrato que NodeIndexStore, sin disco. */
export class MemoryIndexStore implements IndexStore {
  cursor = 0;
  readonly entries = new Map<FileId, IndexEntry>();
  /** Número de llamadas a commit(); permite comprobar que el motor persiste cada paso. */
  commits = 0;
  loaded = false;

  async load(): Promise<IndexSnapshot> {
    this.loaded = true;
    return { cursor: this.cursor, entries: [...this.entries.values()].map((entry) => ({ ...entry })) };
  }

  async commit(batch: IndexCommit): Promise<void> {
    this.commits += 1;
    for (const entry of batch.put ?? []) this.entries.set(entry.id, { ...entry });
    for (const id of batch.remove ?? []) this.entries.delete(id);
    if (batch.cursor !== undefined) this.cursor = batch.cursor;
  }

  /** Precarga el índice sin pasar por commit (para preparar escenarios). */
  seed(snapshot: IndexSnapshot): void {
    this.cursor = snapshot.cursor;
    this.entries.clear();
    for (const entry of snapshot.entries) this.entries.set(entry.id, { ...entry });
  }
}
