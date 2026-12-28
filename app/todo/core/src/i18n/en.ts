// Diccionario inglés de @todo/core, ordenado por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // import/csv.ts
  'El CSV está incompleto: hay unas comillas sin cerrar. Vuelve a exportarlo.':
    'The CSV is incomplete: there are unclosed quotes. Export it again.',

  // import/google-tasks.ts
  'No es un Tasks.json de Google Tasks: se esperaba una lista de listas con tareas.':
    'It is not a Google Tasks Tasks.json: a list of lists with tasks was expected.',

  // import/todoist.ts
  'No es un CSV de Todoist: se esperaba una cabecera con las columnas TYPE y CONTENT.':
    'It is not a Todoist CSV: a header with the TYPE and CONTENT columns was expected.',
};
