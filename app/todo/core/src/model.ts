// Tipos públicos de la lógica pura de To-do. Solo declaraciones.

/** Una tarea de la lista. */
export interface Task {
  id: string; // solo en memoria; no se escribe en el fichero
  text: string; // sin saltos de línea, sin espacios al principio ni al final, nunca ''
  done: boolean;
  urgent: boolean;
}

/** Una lista con título; las tareas van pendientes primero y hechas al final. */
export interface TodoList {
  id: string; // solo en memoria
  title: string; // limpio con cleanText, nunca ''
  tasks: Task[]; // pendientes primero, hechas al final
}

/** Título de la lista por defecto (fichero sin secciones o sección sin título). */
export const DEFAULT_LIST_TITLE = 'Tareas';
