// Traducciones al inglés de Memento core. Claves: texto en castellano; orden por fichero origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // dav/client.ts
  'El servidor rechazó el usuario o la contraseña ({url}). Revísalos en Ajustes.':
    'The server rejected the username or password ({url}). Check them in Settings.',
  'Sin permiso de escritura en {url}.': 'No write permission on {url}.',
  'Recurso no encontrado en {url}.': 'Resource not found at {url}.',
  'El evento cambió en el servidor.': 'The event changed on the server.',
  'Error del servidor ({status}) en {url}.': 'Server error ({status}) at {url}.',
  'Sin conexión con {host}.': 'No connection to {host}.',
  'Demasiadas redirecciones al seguir {url}.': 'Too many redirects while following {url}.',
  'Redirección sin destino en {url}.': 'Redirect without a destination at {url}.',
  'Redirección no válida en {url}.': 'Invalid redirect at {url}.',
  'La redirección de {from} no usa http ni https ({to}).':
    'The redirect from {from} does not use http or https ({to}).',
  'La redirección de {from} baja de https a http ({to}).':
    'The redirect from {from} downgrades from https to http ({to}).',
  'La redirección de {from} apunta a otro servidor ({host}); no se envía la contraseña.':
    'The redirect from {from} points to another server ({host}); the password is not sent.',
  'Respuesta inesperada del servidor ({status}) en {url}.':
    'Unexpected server response ({status}) at {url}.',
  'El servidor no devolvió datos del calendario (<{url}>).':
    'The server did not return calendar data (<{url}>).',
  '(href vacío)': '(empty href)',
  'Respuesta incompleta del servidor para {href} (<{url}>).':
    'Incomplete server response for {href} (<{url}>).',
  'El principal': 'The principal',
  'La carpeta de calendarios': 'The calendar folder',
  'baja de https a http': 'downgrades from https to http',
  'está en otro servidor': 'is on another server',
  '{what} de {from} {reason} ({host}); no se envía la contraseña.':
    '{what} from {from} {reason} ({host}); the password is not sent.',
  'El calendario de {url} está en otro servidor ({host}); no se envía la contraseña.':
    'The calendar at {url} is on another server ({host}); the password is not sent.',

  // dav/xml.ts
  'Respuesta XML vacía o ilegible del servidor (<{url}>).':
    'Empty or unreadable XML response from the server (<{url}>).',
  'Respuesta XML ilegible del servidor (<{url}>).':
    'Unreadable XML response from the server (<{url}>).',
  'El servidor no devolvió un multistatus válido (<{url}>).':
    'The server did not return a valid multistatus (<{url}>).',
  'URL no válida (<{url}>).': 'Invalid URL (<{url}>).',

  // editing.ts
  'Evento creado': 'Event created',
  'Solo se puede cambiar de calendario la serie entera; elige «Todos».':
    'Only the whole series can be moved to another calendar; choose “All”.',
  'Evento cambiado de calendario': 'Event moved to another calendar',
  'Evento modificado': 'Event updated',
  'Evento movido': 'Event moved',
  'Evento borrado': 'Event deleted',
  'Cambio deshecho': 'Change undone',
  'El evento ya no existe; puede que se haya borrado en otro dispositivo.':
    'The event no longer exists; it may have been deleted on another device.',
  '«{name}» es de solo lectura.': '“{name}” is read-only.',

  // ical/internal.ts
  '(sin href)': '(no href)',
  'No se pudo leer el evento {href}: {detail}. El recurso se ignora hasta que cambie en el servidor.':
    'Could not read event {href}: {detail}. The resource will be ignored until it changes on the server.',
  'La ocurrencia {id} ya no existe en el evento; vuelve a sincronizar.':
    'Occurrence {id} no longer exists in the event; sync again.',
  'no es un calendario': 'not a calendar',
  '(Sin título)': '(No title)',
  'no contiene VEVENT': 'contains no VEVENT',

  // node/os-crypt.ts
  'No se pudo lanzar PowerShell para descifrar la clave de Local State: {detail}':
    'Could not start PowerShell to decrypt the Local State key: {detail}',
  'No se pudo descifrar la clave de Local State con DPAPI (PowerShell salió con {code}): {detail}.':
    'Could not decrypt the Local State key with DPAPI (PowerShell exited with {code}): {detail}.',
  '«Local State» no es JSON válido; no se puede obtener la clave os_crypt.':
    '“Local State” is not valid JSON; the os_crypt key cannot be obtained.',
  'La clave «os_crypt.encrypted_key» de Local State no empieza por «DPAPI».':
    'The “os_crypt.encrypted_key” value in Local State does not start with “DPAPI”.',
  'Datos cifrados con un prefijo desconocido «{prefix}» (se esperaba «{expected}»).':
    'Encrypted data with an unknown prefix “{prefix}” (“{expected}” expected).',
  'Los datos cifrados son más cortos que el formato OSCrypt «v10».':
    'The encrypted data is shorter than the OSCrypt “v10” format.',
  '{detail} Abre {app} independiente una vez para regenerar Local State.':
    '{detail} Open {app} standalone once to regenerate Local State.',
  'La clave os_crypt descifrada mide {length} bytes en vez de {expected}; Local State no es válido.':
    'The decrypted os_crypt key is {length} bytes instead of {expected}; Local State is not valid.',

  // oauth.ts
  'Has cancelado el acceso a Google.': 'You cancelled access to Google.',
  'Google devolvió un error de autorización: {error}.': 'Google returned an authorisation error: {error}.',
  'La respuesta de Google no corresponde a esta petición; vuelve a intentarlo.':
    'Google’s response does not match this request; try again.',
  'La respuesta de Google no incluye el código de autorización.':
    'Google’s response does not include the authorisation code.',
  'Google devolvió una respuesta ilegible; inténtalo de nuevo.':
    'Google returned an unreadable response; try again.',
  'Revisa el ID y el secreto de cliente en Ajustes.':
    'Check the client ID and client secret in Settings.',
  'El redirect configurado no coincide con el registrado en Google.':
    'The configured redirect does not match the one registered with Google.',
  'Revisa los permisos solicitados en Ajustes.': 'Check the requested permissions in Settings.',
  'Revisa la configuración de la cuenta en Ajustes.': 'Check the account configuration in Settings.',
  'Google rechazó la petición ({status}). {hint}': 'Google rejected the request ({status}). {hint}',
  'Google rechazó la petición ({status}): {detail}. {hint}':
    'Google rejected the request ({status}): {detail}. {hint}',
  'Sin conexión con Google.': 'No connection to Google.',
  'Google ha revocado el acceso de Memento; vuelve a conectar la cuenta.':
    'Google has revoked Memento’s access; reconnect the account.',
  'Google no está disponible ({status}); inténtalo de nuevo.':
    'Google is unavailable ({status}); try again.',
  'Google no devolvió el token de acceso.': 'Google did not return an access token.',
  'Google no devolvió la caducidad del token.': 'Google did not return the token expiry.',
  'Google no devolvió el permiso de acceso sin conexión; quita Memento en tu cuenta de Google y vuelve a conectar.':
    'Google did not return offline access permission; remove Memento from your Google account and reconnect.',
  'Google rechazó la petición ({status}).': 'Google rejected the request ({status}).',

  // providers.ts
  'El evento {href} no está en el servidor de su calendario ({host}); no se envía la contraseña.':
    'The event {href} is not on its calendar’s server ({host}); the password is not sent.',
  'La URL no devuelve un calendario .ics.': 'The URL does not return an .ics calendar.',
  'Las suscripciones .ics son de solo lectura.': '.ics subscriptions are read-only.',

  // store/atomic.ts
  'No se pudo guardar {file}: {detail}. Comprueba el espacio libre y los permisos de esa carpeta.':
    'Could not save {file}: {detail}. Check free space and permissions for that folder.',

  // sync.ts
  'No tienes permiso para cambiar «{title}» en este calendario; se ha descartado el cambio.':
    'You do not have permission to change “{title}” in this calendar; the change was discarded.',
};
