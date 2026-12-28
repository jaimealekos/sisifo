// Inglés del proceso principal de To-do, ordenado por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // host/host.ts
  'Elegir carpeta de tareas': 'Choose tasks folder',
  'Elegir ficheros para importar tareas': 'Choose files to import tasks',
  'Tareas de Todoist o Google Tasks': 'Todoist or Google Tasks tasks',
  'Todos los ficheros': 'All files',
  'No hay carpeta de tareas elegida.': 'No tasks folder has been chosen.',
  'No se pudo guardar {file}: {reason}. Comprueba que la carpeta existe y se puede escribir.':
    'Could not save {file}: {reason}. Check that the folder exists and is writable.',
  'No se puede usar «{folder}»: {reason}. Elige una carpeta en la que puedas escribir.':
    'Cannot use “{folder}”: {reason}. Choose a folder you can write to.',

  // host/import.ts
  'El fichero «{file}» supera el límite de {limit} MB.': 'The file “{file}” exceeds the {limit} MB limit.',
  'El ZIP «{file}» supera el límite de {limit} MB descomprimidos.':
    'The ZIP “{file}” exceeds the {limit} MB uncompressed limit.',
  'No se pudo abrir el ZIP «{file}»: {reason}': 'Could not open ZIP “{file}”: {reason}',
  'archivo vacío': 'empty archive',
  'No se pudo leer el ZIP «{file}»: {reason}': 'Could not read ZIP “{file}”: {reason}',
  'No se pudo leer «{name}» del ZIP: {reason}': 'Could not read “{name}” from the ZIP: {reason}',
  'No se eligió ningún fichero para importar.': 'No file was chosen to import.',
  'No se encontró el fichero «{file}».': 'File “{file}” was not found.',
  'No se pudo leer «{file}»: {reason}': 'Could not read “{file}”: {reason}',
  '«{file}» no es un fichero.': '“{file}” is not a file.',
  'El ZIP «{file}» no contiene tareas de Todoist ni de Google Tasks.':
    'ZIP “{file}” does not contain Todoist or Google Tasks tasks.',
  '«{file}» no es un CSV de Todoist, un Tasks.json de Google Tasks ni un ZIP.':
    '“{file}” is not a Todoist CSV, a Google Tasks Tasks.json or a ZIP.',
  'No hay ficheros que importar.': 'There are no files to import.',
  '«{file}» no es un CSV de Todoist ni un Tasks.json de Google Tasks.':
    '“{file}” is not a Todoist CSV or a Google Tasks Tasks.json.',

  // host/tasks-file.ts
  'La carpeta «{folder}» no existe o no está disponible. Comprueba que está conectada o elige otra.':
    'The folder “{folder}” does not exist or is not available. Check that it is connected or choose another.',

  // main.ts
  'Se produjo un error al arrancar To-do:\n{message}': 'An error occurred while starting To-do:\n{message}',
  'To-do ya está abierto dentro de Sísifo (PID {pid}). Ciérralo allí o usa Sísifo.':
    'To-do is already open inside Sísifo (PID {pid}). Close it there or use Sísifo.',

  // module.ts
  'No se pudo guardar tareas.md': 'Could not save tareas.md',
  'Nueva tarea': 'New task',

  // seed-demo.ts
  'Revisar el plan del trimestre': 'Review the quarterly plan',
  'Casa': 'Home',
  'Comprar pan': 'Buy bread',
  'Llamar a Ana': 'Call Ana',
  'Trabajo': 'Work',
  'Preparar la reunión': 'Prepare the meeting',
  'Enviar el informe': 'Send the report',
  'Actualizar la agenda': 'Update the calendar',
  'Proyecto': 'Project',

  // tray.ts
  'Abrir To-do': 'Open To-do',
  'Salir': 'Quit',

  // settings-store.ts
  'No se pueden leer los ajustes de {file}: la copia no se ha hecho.': 'Could not read the settings in {file}: the backup was not made.',
};
