// Inglés de To-do, ordenado por fichero de origen.
import type { Messages } from '@suite/ui';

export const EN: Messages = {
  // App.tsx
  'No se pudo conectar con la aplicación de escritorio. Abre To-do desde su acceso directo.':
    'Could not connect to the desktop app. Open To-do from its shortcut.',
  'Reintentar': 'Retry',

  // board/ColumnHeader.tsx
  'Nombre de la lista': 'List name',
  'Renombrar': 'Rename',
  'Borrar hechas': 'Clear done',
  'Borrar lista': 'Delete list',
  ' pendiente': ' pending',
  ' pendientes': ' pending',
  'Lista {index} de {count}. F2 para renombrar; Alt+flecha izquierda y Alt+flecha derecha para moverla.':
    'List {index} of {count}. F2 to rename; Alt+left arrow and Alt+right arrow to move it.',
  'Opciones de la lista «{title}»': 'Options for list “{title}”',

  // board/NewListButton.tsx
  'Nueva lista (Ctrl+Mayús+N)': 'New list (Ctrl+Shift+N)',
  'Nueva lista': 'New list',

  // import/ImportDialog.tsx
  'Importar tareas': 'Import tasks',
  'Cancelar': 'Cancel',
  'Importar': 'Import',
  'Listas: {count}': 'Lists: {count}',
  'Tareas: {count}': 'Tasks: {count}',
  'Fechas descartadas: {count}': 'Discarded dates: {count}',
  'Notas descartadas: {count}': 'Discarded notes: {count}',
  'Las listas nuevas se añaden al final; las existentes no se modifican.':
    'New lists are added at the end; existing ones are not changed.',

  // shell/Header.tsx
  'Minimizar': 'Minimise',
  'Maximizar': 'Maximise',
  'Cerrar': 'Close',
  'Ctrl+Mayús+N': 'Ctrl+Shift+N',
  'Cambiar carpeta…': 'Change folder…',
  'Ajustes…': 'Settings…',
  'Tareas': 'Tasks',
  '1 pendiente': '1 pending',
  '{count} pendientes': '{count} pending',
  'Más opciones': 'More options',

  // shell/MainScreen.tsx
  'Cambio deshecho.': 'Change undone.',
  'La tarea «{task}» ya no existe.': 'Task “{task}” no longer exists.',
  'Tareas importadas.': 'Tasks imported.',

  // shell/Settings.tsx
  'Ajustes': 'Settings',
  'Arrancar con Windows': 'Start with Windows',
  'To-do se abre al iniciar sesión.': 'To-do opens when you sign in.',
  'Importar tareas…': 'Import tasks…',

  // shell/UndoToast.tsx
  'Deshacer': 'Undo',

  // shell/Welcome.tsx
  'Versión {version}': 'Version {version}',
  'Elegir una carpeta para las tareas': 'Choose a folder for your tasks',
  'To-do guarda la lista en el fichero tareas.md de esa carpeta; si no existe, lo crea.':
    "To-do saves the list in the tareas.md file in that folder; if it doesn't exist, it creates it.",
  'Abriendo…': 'Opening…',
  'Abrir': 'Open',
  'Importar tareas de Todoist o Google Tasks': 'Import tasks from Todoist or Google Tasks',
  'Elige una carpeta para guardar la lista y después los ficheros o el ZIP que quieras importar.':
    'Choose a folder to save the list, then the files or ZIP you want to import.',
  'Eligiendo…': 'Choosing…',

  // shell/useReloadSelection.ts
  '{task}, la tarea ya no existe; edición descartada.': '{task}, the task no longer exists; edit discarded.',

  // tasks/AddTask.tsx
  'Añadir tarea a «{list}»': 'Add task to “{list}”',
  'Intro añade la tarea al final de las pendientes (Ctrl+N)':
    'Enter adds the task at the end of the pending ones (Ctrl+N)',
  'Añadir tarea': 'Add task',

  // tasks/TaskList.tsx
  'No hay tareas.': 'No tasks.',
  'Escribe arriba y pulsa Intro.': 'Type above and press Enter.',
  'Pendientes': 'Pending',
  'Nada pendiente.': 'Nothing pending.',
  'Hechas': 'Done',
  'Hechas · {count}': 'Done · {count}',

  // tasks/TaskMenu.tsx
  'Mover a otra lista': 'Move to another list',
  'Mover a «{list}»': 'Move to “{list}”',
  'Alt+Mayús+←': 'Alt+Shift+←',
  'Alt+Mayús+→': 'Alt+Shift+→',
  'Editar': 'Edit',
  'Marcar pendiente': 'Mark as pending',
  'Marcar hecha': 'Mark as done',
  'Espacio': 'Space',
  'Quitar urgente': 'Remove urgent',
  'Marcar urgente': 'Mark as urgent',
  'Borrar': 'Delete',
  'Supr': 'Del',

  // tasks/TaskRow.tsx
  'Editar tarea': 'Edit task',
  'Lleva {n} semanas aquí': 'Here for {n} weeks',
  '{task}, urgente, hecha': '{task}, urgent, done',
  '{task}, urgente': '{task}, urgent',
  '{task}, hecha': '{task}, done',
  'Quitar urgente (U)': 'Remove urgent (U)',
  'Marcar urgente (U)': 'Mark as urgent (U)',
  'Borrar (Supr)': 'Delete (Del)',

  // tasks/useListActions.ts
  'Lista «{from}» renombrada como «{to}».': 'List “{from}” renamed to “{to}”.',
  'Borrada la lista «{list}»': 'Deleted list “{list}”',
  'Lista creada.': 'List created.',
  '{list}, columna {position} de {count}.': '{list}, column {position} of {count}.',

  // tasks/useTaskActions.ts
  'Tarea añadida.': 'Task added.',
  '{task}, pendiente.': '{task}, pending.',
  '{task}, hecha.': '{task}, done.',
  '{task}, ya no es urgente.': '{task}, no longer urgent.',
  '{task}, urgente.': '{task}, urgent.',
  'Borrada «{task}»': 'Deleted “{task}”',
  '1 tarea borrada': '1 task deleted',
  '{count} tareas borradas': '{count} tasks deleted',
  '{task}, posición {position} de {count}.': '{task}, position {position} of {count}.',
  '{task}, hecha, movida a «{list}», posición {position} de {count}.':
    '{task}, done, moved to “{list}”, position {position} of {count}.',
  '{task} movida a «{list}», posición {position} de {count}.':
    '{task} moved to “{list}”, position {position} of {count}.',
};
