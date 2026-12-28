// Diccionario inglés de @codice/desktop. Ordenado por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // host/link.ts
  'El enlace del vault «{folder}» está dañado. Corrige o borra {path} y vuelve a vincularlo.': 'The link for vault “{folder}” is damaged. Fix or delete {path} and link it again.',
  'No se pudo leer el enlace del vault «{folder}»: {detail}. Vuelve a intentarlo.': 'Could not read the link for vault “{folder}”: {detail}. Try again.',

  // host/pdf-export.ts
  'Nota': 'Note',
  '«{file}» está abierto en otro programa. Ciérralo y vuelve a intentarlo.': '“{file}” is open in another program. Close it and try again.',
  'Sin permiso para escribir «{file}», o está abierto en otro programa. Ciérralo o elige otra carpeta.': 'No permission to write “{file}”, or it is open in another program. Close it or choose another folder.',
  'No se ha elegido dónde guardar el PDF.': 'No location has been chosen for the PDF.',
  'No hay ningún PDF exportado que mostrar.': 'There is no exported PDF to show.',

  // host/vault-session.ts
  'la carpeta no existe o no se puede leer': 'the folder does not exist or cannot be read',
  'el vault no tiene carpeta en este dispositivo': 'the vault has no folder on this device',
  'Este vault no está vinculado a un servidor. Vincula el vault en Ajustes → Sincronización para poder sincronizar.': 'This vault is not linked to a server. Link the vault in Settings → Sync to be able to sync.',
  'Este vault no está vinculado a un servidor: no se pueden leer versiones. Vincula el vault en Ajustes → Sincronización.': 'This vault is not linked to a server: versions cannot be read. Link the vault in Settings → Sync.',

  // ipc-validate.ts
  'Argumento no válido en «{channel}»: {detail}.': 'Invalid argument on “{channel}”: {detail}.',
  '{label} debe ser un objeto': '{label} must be an object',
  '{label} debe ser texto': '{label} must be a string',
  '{label} debe ser un Uint8Array': '{label} must be a Uint8Array',
  '{label} debe ser una lista de textos': '{label} must be a list of strings',
  'localId debe ser texto': 'localId must be a string',
  'name debe ser texto': 'name must be a string',
  'folder debe ser texto o null': 'folder must be a string or null',
  'remoteVaultId debe ser texto o null': 'remoteVaultId must be a string or null',
  'id debe ser texto': 'id must be a string',
  'files debe ser un número': 'files must be a number',
  'el nombre no puede estar vacío': 'the name cannot be empty',
  'el nombre no puede contener separadores': 'the name cannot contain separators',

  // main.ts
  'Codice ya está abierto dentro de Sísifo (PID {pid}). Ciérralo allí o usa Sísifo.': 'Codice is already open inside Sísifo (PID {pid}). Close it there or use Sísifo.',

  // module-ipc.ts
  'No hay ningún vault abierto con identificador «{id}».': 'No vault is open with identifier “{id}”.',
  'la carpeta no es un vault conocido ni se ha elegido en esta sesión': 'the folder is not a known vault nor has it been chosen in this session',
  'Este dispositivo no puede vincular un vault sin carpeta.': 'This device cannot link a vault without a folder.',
  'Archivos permitidos': 'Allowed files',
  'Ya existe una carpeta «{name}» en {parentFolder}. Elige otro nombre o ábrela con «Abrir una carpeta como vault».': 'A folder “{name}” already exists in {parentFolder}. Choose another name or open it with “Open a folder as a vault”.',
  'No se puede mostrar la ruta: el vault no está disponible.': 'Cannot reveal the path: the vault is unavailable.',
  'No se puede abrir la URL «{url}»: solo http, https o mailto.': 'Cannot open the URL “{url}”: only http, https or mailto.',

  // module.ts
  'Hay conflictos sin resolver': 'There are unresolved conflicts',
  'La sincronización falló': 'Sync failed',
  '{count} cambios sin subir': '{count} changes to upload',

  // seed-demo.ts
  'Crear el vault de demostración': 'Create the demo vault',
  'Cuaderno de ejemplo': 'Sample notebook',
  'Empieza por estos enlaces:': 'Start with these links:',
  'Enlaces:': 'Links:',
  'Fecha: {date}': 'Date: {date}',
  'Gastos inventados del mes.': 'Made-up expenses for the month.',
  'Ideas': 'Ideas',
  'Inicio': 'Home',
  'Mejoras para el proyecto': 'Improvements for the project',
  'Notas de ejemplo para probar Codice sin conectar nada.': 'Sample notes to try Codice without connecting anything.',
  'Pendientes': 'To-dos',
  'Plan para ordenar las ideas del trimestre.': 'Plan to organise the quarter’s ideas.',
  'Presupuesto': 'Budget',
  'Probar a marcar una casilla': 'Try ticking a checkbox',
  'Proyecto': 'Project',
  'Repasar la lista de pendientes.': 'Review the to-do list.',
  'Reunión de equipo': 'Team meeting',
  'Revisar las notas de ejemplo': 'Review the sample notes',
  'Temas para la próxima reunión': 'Topics for the next meeting',
  '| --- | --- |': '| --- | --- |',
  '| Concepto | Importe |': '| Item | Amount |',
  '| Correo de ejemplo | 8 € |': '| Sample email | €8 |',
  '| Dominio example.com | 12 € |': '| example.com domain | €12 |',

  // host/import-notion*.ts
  'El CSV está incompleto: hay unas comillas sin cerrar.': 'The CSV is incomplete: there are unclosed quotes.',
  'El ZIP contiene una ruta no permitida: «{path}».': 'The ZIP contains a disallowed path: “{path}”.',
  'El ZIP supera el límite de {limit} MB descomprimidos.': 'The ZIP exceeds the {limit} MB uncompressed limit.',
  'El ZIP tiene demasiados niveles de ZIP anidados (máximo {max}).': 'The ZIP has too many nested ZIP levels (maximum {max}).',
  'El ZIP tiene más de {count} ficheros; no se puede importar.': 'The ZIP has more than {count} files; it cannot be imported.',
  'El ZIP «{file}» está vacío. Se esperaba un ZIP exportado de Notion en «Markdown y CSV».': 'The ZIP “{file}” is empty. A Notion export ZIP in “Markdown and CSV” was expected.',
  'El ZIP «{file}» no contiene notas de Notion. Se esperaba un ZIP exportado en «Markdown y CSV».': 'The ZIP “{file}” contains no Notion notes. An exported ZIP in “Markdown and CSV” was expected.',
  'Este vault no tiene carpeta donde importar.': 'This vault has no folder to import into.',
  'Ya hay una importación en marcha.': 'An import is already in progress.',
  'Importación cancelada.': 'Import cancelled.',
  'La carpeta del vault no existe: «{folder}».': 'The vault folder does not exist: “{folder}”.',
  'La fecha de la importación no es válida.': 'The import date is not valid.',
  'La ruta del vault no es una carpeta: «{folder}».': 'The vault path is not a folder: “{folder}”.',
  'No se encontró el fichero «{file}».': 'The file “{file}” was not found.',
  'No se encontró la ruta importada de «{file}».': 'The imported path for “{file}” was not found.',
  'No se pudo abrir «{file}» como ZIP. Se esperaba un ZIP exportado de Notion en «Markdown y CSV».': 'Could not open “{file}” as a ZIP. A Notion export ZIP in “Markdown and CSV” was expected.',
  'No se pudo crear la carpeta de importación «{folder}»: {reason}.': 'Could not create the import folder “{folder}”: {reason}.',
  'No se pudo escribir «{file}» en el vault: {reason}.': 'Could not write “{file}” to the vault: {reason}.',
  'No se pudo leer el ZIP «{file}»: no es un ZIP válido.': 'Could not read the ZIP “{file}”: it is not a valid ZIP.',
  'No se pudo leer el ZIP: {reason}.': 'Could not read the ZIP: {reason}.',
  'No se pudo leer la carpeta del vault «{folder}»: {reason}.': 'Could not read the vault folder “{folder}”: {reason}.',
  'No se pudo leer «{file}»: {reason}.': 'Could not read “{file}”: {reason}.',
  'No se pudo leer «{name}» del ZIP.': 'Could not read “{name}” from the ZIP.',
  'Sin título': 'Untitled',
  '«{file}» no es un ZIP. Se esperaba un ZIP exportado de Notion en «Markdown y CSV».': '“{file}” is not a ZIP. A Notion export ZIP in “Markdown and CSV” was expected.',
  '«{file}» no es un fichero.': '“{file}” is not a file.',

  // settings-store.ts
  'No se pueden leer los ajustes de {file}: la copia no se ha hecho.': 'Could not read the settings in {file}: the backup was not made.',
};
