// Traducciones del proceso principal de Contactos, ordenadas por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // host/accounts-store.ts
  'Escribe la dirección del servidor CardDAV.': 'Enter the CardDAV server address.',
  'El fichero «{file}» está dañado; se ha apartado y se usan valores por defecto.':
    'The file “{file}” is damaged; it has been set aside and defaults are used.',

  // host/host.ts
  'La dirección del servidor no es válida. Escríbela como https://servidor/ruta.':
    'The server address is not valid. Write it as https://server/path.',
  'La dirección del servidor debe usar https (o http solo con localhost).':
    'The server address must use https (or http only with localhost).',
  'La dirección del servidor solo puede usar http con localhost.':
    'The server address can only use http with localhost.',
  'La dirección del servidor no puede incluir usuario ni contraseña.':
    'The server address cannot include a user or password.',
  'Proveedor CardDAV no válido.': 'Invalid CardDAV provider.',
  'Escribe el usuario de la cuenta.': 'Enter the account username.',
  'Escribe la contraseña de la cuenta.': 'Enter the account password.',
  'Se canceló el acceso; vuelve a intentarlo.': 'Sign-in was cancelled; try again.',
  'La cuenta ya no existe.': 'The account no longer exists.',
  'No se pudo confirmar la identidad de la cuenta; vuelve a intentarlo.':
    'Could not confirm the account identity; try again.',
  'La cuenta con la que has entrado no coincide con la que quieres reconectar.':
    'The account you signed in with does not match the one you want to reconnect.',
  'No existe la libreta «{id}».': 'Address book “{id}” does not exist.',
  'La libreta es de solo lectura.': 'The address book is read-only.',
  'Valor no válido para el orden de los contactos.': 'Invalid contact sort order.',
  'No se pudo leer {file}: {reason}.': 'Could not read {file}: {reason}.',
  'No se pudo guardar {file}: {reason}.': 'Could not save {file}: {reason}.',
  'El enlace no es válido.': 'The link is not valid.',
  'Solo se pueden abrir enlaces mailto:, tel: o https:.': 'Only mailto:, tel: or https: links can be opened.',

  // ipc.ts
  'Petición no válida: {field}.': 'Invalid request: {field}.',

  // module-electron.ts
  'Contactos vCard': 'vCard contacts',
  'Elegir vCard': 'Choose vCard',
  'Guardar contactos': 'Save contacts',

  // host/credentials.ts
  'No se pudo obtener la autorización; comprueba la conexión e inténtalo de nuevo.':
    'Could not get authorization; check your connection and try again.',

  // host/host.ts, búsqueda y ficheros abiertos desde Windows
  'Sin nombre': 'Unnamed',
  'El contacto ya no existe.': 'The contact no longer exists.',
  '«{name}» no contiene contactos.': '“{name}” has no contacts.',
  'Para importar «{name}», añade antes una cuenta a Contactos.': 'To import “{name}”, first add an account to Contactos.',
  'Ese fichero ya se importó. Vuelve a abrirlo si quieres repetirlo.': 'That file was already imported. Open it again to repeat it.',

  // seed-demo.ts
  'Estudio Ejemplo': 'Sample Studio',
  'Dirección': 'Management',
  'Diseño': 'Design',
  'Administración': 'Administration',
  'Clínica Dental Sonrisa': 'Smile Dental Clinic',
  'Amigos': 'Friends',
  'Trabajo': 'Work',
  'Cuenta de ejemplo': 'Sample account',
  'Contactos': 'Contacts',

  // module.ts
  'Contactos no está iniciado.': 'Contactos is not running.',
  'Nuevo contacto': 'New contact',
  'Revisa tus cuentas': 'Check your accounts',
  '1 conflicto sin resolver': '1 unresolved conflict',
  '{count} conflictos sin resolver': '{count} unresolved conflicts',
  '1 cambio sin subir': '1 change not uploaded',
  '{count} cambios sin subir': '{count} changes not uploaded',
};
