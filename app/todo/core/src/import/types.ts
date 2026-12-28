// Tipos públicos de la importación desde otros programas.

import type { TodoList } from '../model.ts';

/** Fichero ya abierto (nombre visible y contenido de texto). */
export interface ImportFile {
  name: string;
  text: string;
}

/** Lo que no cabe en el modelo de To-do y se descarta al importar. */
export interface ImportDiscarded {
  dates: number;
  notes: number;
}

/** Resumen previo a aplicar la importación. */
export interface ImportSummary {
  lists: number;
  tasks: number;
  discarded: ImportDiscarded;
}

/** Listas importadas (con ids ya generados) y su resumen. */
export interface ImportResult {
  lists: TodoList[];
  summary: ImportSummary;
}

/** Listas resultantes de aplicar una importación y los ids añadidos. */
export interface ApplyResult {
  lists: TodoList[];
  addedIds: string[];
}
