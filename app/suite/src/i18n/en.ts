// Inglés del proceso principal de Sísifo, ordenado por fichero de origen.
import type { Messages } from '../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // app-runtime.ts
  'Sin acceso a su carpeta': 'No access to its folder',
  'Sin acceso a sus carpetas': 'No access to its folders',

  // backup/collect.ts
  'La carpeta {folder} no responde: la copia no se ha hecho.': 'The folder {folder} is not responding: the backup was not made.',

  // backup/create.ts
  'La copia no se puede guardar dentro de lo que se copia: {folder}':
    'The backup cannot be saved inside what is being backed up: {folder}',
  'No se pudo hacer la copia: {error}': 'Could not make the backup: {error}',

  // backup/read-zip.ts
  'El fichero no es una copia de Sísifo válida: {detail}': 'The file is not a valid Sísifo backup: {detail}',
  'La copia es de una versión más nueva de Sísifo. Actualízalo para restaurarla.':
    'The backup comes from a newer version of Sísifo. Update it to restore it.',

  // backup/restore.ts
  'No hay espacio libre suficiente en {folder}.': 'There is not enough free space on {folder}.',
  'No se pudo crear una carpeta para {folder}.': 'Could not create a folder for {folder}.',
  'No se pudo restaurar la copia: {error}': 'Could not restore the backup: {error}',

  // backup/session.ts
  'Las copias no están disponibles en esta sesión.': 'Backups are not available in this session.',
  'Ya hay una copia o una restauración en marcha.': 'A backup or a restore is already running.',
  'Elige antes la copia que quieres restaurar.': 'Choose the backup you want to restore first.',

  // lifecycle.ts
  'La app no arrancó dentro de Sísifo en {ms} ms: {error}':
    'The app did not start inside Sísifo within {ms} ms: {error}',

  // main.ts
  'Copia restaurada.': 'Backup restored.',
  'No se pudo restaurar la copia. Siguen los datos de antes.': 'Could not restore the backup. Your previous data is still in place.',
  'Sísifo: correo, agenda, notas y tareas': 'Sísifo: mail, calendar, notes and tasks',
  'La vista de la app no está disponible.': 'The app view is not available.',
  'La elección de la bienvenida no es válida.': 'The welcome choice is not valid.',
  'No se pudo cerrar «{name}»: {error}': 'Could not close “{name}”: {error}',
  'La app se ha quitado durante el take-over.': 'The app was removed during take-over.',
  'La app independiente sigue abierta.': 'The standalone app is still open.',

  // registry.ts
  'Correo': 'Mail',
  'Correo web, una o varias cuentas': 'Web mail, one or more accounts',
  'Cuentas…': 'Accounts…',
  'Agenda': 'Calendar',
  'Añadir calendario…': 'Add calendar…',
  'Notas': 'Notes',
  'Lista de tareas': 'To-do list',
  'Contactos': 'Contacts',
  'Contactos de todas tus cuentas': 'Contacts from all your accounts',
  'Añadir cuenta…': 'Add account…',

  // main.ts: lo que llega de Windows
  'Para abrirlo, pon antes {app} en Opciones.': 'To open it, first add {app} in Options.',
  'Esta app no abre ficheros.': 'This app does not open files.',
  'Windows no ha dejado cambiar los programas con los que se abren los ficheros.':
    'Windows did not allow changing which programs open these files.',

  // tray.ts
  'Mostrar Sísifo': 'Show Sísifo',
  'Abrir {name}': 'Open {name}',
  'Salir': 'Quit',

  // search.ts
  'No se pudo buscar en {app}': 'Could not search {app}',

  // lock.ts
  'El PIN debe tener entre 4 y 12 cifras.': 'The PIN must have 4 to 12 digits.',

  // windows-integration.ts
  'Evento de calendario': 'Calendar event',
  'Contacto': 'Contact card',

  // backup/session.ts, main.ts
  '{app}: puede faltar lo último que escribiste': '{app}: your latest changes may be missing',
  'Si echas algo en falta, los datos anteriores están en {folder}.': 'If anything is missing, your previous data is in {folder}.',
  'Estas carpetas sí se restauraron y no se usan:': 'These folders were restored but are not in use:',

  'Estas carpetas se restauraron en su sitio y se usan, no las borres:': 'These folders were restored in place and are in use, do not delete them:',
  'Alguna app no se cerró a tiempo.': 'An app did not close in time.',
  'Sísifo se va a reiniciar con los datos de antes.': 'Sísifo will restart with your previous data.',
};
