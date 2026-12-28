// Reglas comunes sobre notas del vault para la búsqueda: qué `.md` cuentan y
// cómo se reconoce el `tareas.md` de To-do.

/** Nombre del fichero de tareas de To-do dentro de una carpeta. */
export const TODO_TASKS_FILE = 'tareas.md';

/** Primera línea con la que To-do identifica su fichero de tareas. */
export const TODO_TASKS_HEADER = '# Tareas';

/** true si la ruta es una nota `.md` fuera de carpetas ocultas (`.codice`, `.trash`…). */
export function isNotePath(path: string): boolean {
  if (!path.toLowerCase().endsWith('.md')) return false;
  const segments = path.split('/');
  for (const segment of segments) {
    if (segment === '' || segment.startsWith('.')) return false;
  }
  return true;
}

/** true si es el `tareas.md` de To-do: se reconoce por el nombre y la cabecera `# Tareas`. */
export function isTodoTasksFile(path: string, text: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (name.toLowerCase() !== TODO_TASKS_FILE) return false;
  const withoutBom = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const firstLine = withoutBom.split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
  return firstLine.trim() === TODO_TASKS_HEADER;
}

/** Nombre visible de una nota: último segmento sin `.md`. */
export function noteName(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base.replace(/\.md$/i, '');
}

/** Carpeta de la nota, relativa al vault; '' si está en la raíz. */
export function noteFolder(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}
