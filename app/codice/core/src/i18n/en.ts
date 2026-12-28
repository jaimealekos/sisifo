// Diccionario inglés de @codice/core. Ordenado por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // adapters/browser/idb-index.ts
  'No se pudo guardar el índice local: {detail}. Vuelve a intentarlo.': 'Could not save the local index: {detail}. Try again.',
  'No se pudo abrir el índice local del vault: {detail}.': 'Could not open the vault’s local index: {detail}.',
  'IndexedDB no está disponible en este entorno; no se puede usar el índice local.': 'IndexedDB is not available in this environment; the local index cannot be used.',
  'error desconocido': 'unknown error',
  'error al leer': 'read error',
  'lectura cancelada': 'read aborted',
  'una entrada no válida no tiene «id» ({entry})': 'an invalid entry has no “id” ({entry})',
  'transacción cancelada': 'transaction aborted',
  'entrada no válida': 'invalid entry',
  'IndexedDB no está disponible en este entorno; no se puede vaciar el índice local.': 'IndexedDB is not available in this environment; the local index cannot be cleared.',

  // adapters/browser/opfs-fs.ts
  'error del sistema': 'system error',
  'No se pudo leer la información de «{path}»: {code}. Revisa que la ruta sea un fichero.': 'Could not read information for “{path}”: {code}. Check that the path is a file.',
  'No se pudo leer «{path}»: {code}. Revisa que la ruta sea un fichero.': 'Could not read “{path}”: {code}. Check that the path is a file.',
  'Este navegador no ofrece OPFS (navigator.storage.getDirectory); no se puede abrir el vault.': 'This browser does not provide OPFS (navigator.storage.getDirectory); the vault cannot be opened.',

  // adapters/node/index-store.ts
  'índice local dañado en {file}: bórralo para reconstruirlo': 'local index damaged at {file}: delete it to rebuild it',

  // adapters/node/vault-fs.ts
  'No se pudo escribir «{path}»: otro programa tiene el fichero abierto. Ciérralo y vuelve a intentarlo.': 'Could not write “{path}”: another program has the file open. Close it and try again.',
  'la ruta queda fuera de la carpeta del vault': 'the path ends up outside the vault folder',
  'hay otro fichero con el mismo nombre escrito de otra forma': 'there is another file with the same name written differently',

  // errors.ts
  'Ruta no válida «{path}»: {reason}. Cambia el nombre del fichero o carpeta.': 'Invalid path “{path}”: {reason}. Rename the file or folder.',
  'No existe el fichero «{path}» en el vault.': 'The file “{path}” does not exist in the vault.',
  'El vault no está disponible ({detail}). Comprueba que la carpeta existe y es accesible; no se ha sincronizado nada.': 'The vault is unavailable ({detail}). Check that the folder exists and is accessible; nothing has been synced.',
  'Sin conexión con el servidor de Codice: {message}. Comprueba Tailscale y que el NAS está encendido.': 'No connection to the Codice server: {message}. Check Tailscale and that the NAS is on.',
  'El servidor respondió {status} {code}: {message}': 'The server responded {status} {code}: {message}',

  // paths/paths.ts
  'hay un segmento vacío (dos «/» seguidos)': 'there is an empty segment (two “/” in a row)',
  'contiene un carácter de control': 'it contains a control character',
  'el carácter «{char}» no está permitido en Windows': 'the character “{char}” is not allowed on Windows',
  'el segmento «.» o «..» no está permitido': 'the segment “.” or “..” is not allowed',
  'el segmento no puede acabar con «.» ni con espacio': 'the segment cannot end with “.” or a space',
  'el nombre «{name}» está reservado en Windows': 'the name “{name}” is reserved on Windows',
  'el segmento supera los 255 bytes': 'the segment exceeds 255 bytes',
  'la ruta está vacía': 'the path is empty',
  'la ruta no puede empezar por «/»': 'the path cannot start with “/”',
  'la ruta no puede acabar con «/»': 'the path cannot end with “/”',
  'la ruta supera los 1024 bytes': 'the path exceeds 1024 bytes',

  // sync/engine.ts
  'Papelera local': 'Local trash',
  'Datos de este dispositivo': 'This device’s data',
  'Pestañas de este dispositivo': 'This device’s tabs',
  'No se sincroniza': 'Not synced',
  'la carpeta no está accesible': 'the folder is not accessible',
  'la carpeta aparece vacía': 'the folder appears empty',
  '{count} con error': '{count} failed',
  '{seconds} s': '{seconds} s',

  // sync/scanner.ts
  'coincide con otra ruta salvo mayúsculas': 'matches another path except for case',

  // transport/http.ts
  'respuesta inválida: falta el campo «{field}» o no es texto': 'invalid response: field “{field}” is missing or not a string',
  'respuesta inválida: falta el campo «{field}» o no es un número': 'invalid response: field “{field}” is missing or not a number',
  'respuesta inválida: falta el campo «{field}» o no es booleano': 'invalid response: field “{field}” is missing or not a boolean',
  'tiempo de espera agotado': 'timed out',
  'respuesta inválida: el cuerpo no es JSON': 'invalid response: body is not JSON',
  'respuesta inválida: falta el campo «changes» o no es una lista': 'invalid response: field “changes” is missing or not a list',
  'respuesta inválida: falta el campo «versions» o no es una lista': 'invalid response: field “versions” is missing or not a list',
  'respuesta inválida: falta el campo «vaults» o no es una lista': 'invalid response: field “vaults” is missing or not a list',
};
