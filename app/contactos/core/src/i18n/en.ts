// Traducciones al inglés de Contactos core. Claves: texto en castellano; orden por fichero origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // oauth.ts
  'Configura el ID de cliente de {name} en Ajustes.': 'Set the client ID for {name} in Settings.',
  'Has cancelado el acceso a {name}.': 'You cancelled access to {name}.',
  '{name} devolvió un error de autorización: {error}.': '{name} returned an authorization error: {error}.',
  'La respuesta de {name} no corresponde a esta petición; vuelve a intentarlo.':
    'The response from {name} does not match this request; try again.',
  'La respuesta de {name} no incluye el código de autorización.':
    'The response from {name} does not include the authorization code.',
  '{provider} devolvió una respuesta ilegible; inténtalo de nuevo.':
    '{provider} returned an unreadable response; try again.',
  'Revisa el ID y el secreto de cliente en Ajustes.': 'Check the client ID and secret in Settings.',
  'El redirect configurado no coincide con el registrado en el servicio.':
    'The configured redirect does not match the one registered with the service.',
  'Revisa los permisos solicitados en Ajustes.': 'Check the requested permissions in Settings.',
  'Revisa la configuración de la cuenta en Ajustes.': 'Check the account settings in Settings.',
  '{name} rechazó la petición ({status}). {hint}': '{name} rejected the request ({status}). {hint}',
  '{name} rechazó la petición ({status}): {description}. {hint}':
    '{name} rejected the request ({status}): {description}. {hint}',
  'Sin conexión con {provider}.': 'No connection to {provider}.',
  '{provider} ha revocado el acceso de Contactos; vuelve a conectar la cuenta.':
    '{provider} has revoked access for Contacts; reconnect the account.',
  '{provider} no está disponible ({status}); inténtalo de nuevo.':
    '{provider} is not available ({status}); try again.',
  '{provider} no devolvió el token de acceso.': '{provider} did not return the access token.',
  '{provider} no devolvió la caducidad del token.': '{provider} did not return the token expiry.',
  '{provider} no devolvió el permiso de acceso sin conexión; vuelve a conectar la cuenta.':
    '{provider} did not return offline access permission; reconnect the account.',

  // carddav/client.ts
  'La URL del servidor no es válida. Escríbela en Ajustes como https://servidor/ruta.':
    'The server URL is not valid. Enter it in Settings as https://server/path.',
  'El servidor rechazó el usuario o la contraseña ({url}). Revísalos en Ajustes.':
    'The server rejected the username or password ({url}). Check them in Settings.',
  'Sin permiso para acceder a {url}. Revisa los permisos de la cuenta.':
    'No permission to access {url}. Check the account permissions.',
  'Recurso no encontrado en {url}.': 'Resource not found at {url}.',
  'El contacto cambió en el servidor ({url}). Recarga e inténtalo de nuevo.':
    'The contact changed on the server ({url}). Reload and try again.',
  'Demasiadas peticiones al servidor ({url}). Espera antes de reintentar.':
    'Too many requests to the server ({url}). Wait before retrying.',
  'Error del servidor ({status}) en {url}. Inténtalo más tarde.':
    'Server error ({status}) at {url}. Try again later.',
  'No se pudo obtener la autorización del servidor. Comprueba la conexión e inténtalo de nuevo.':
    'Could not get authorization from the server. Check the connection and try again.',
  'Sin conexión con {host}. Revisa la conexión e inténtalo de nuevo.':
    'No connection to {host}. Check the connection and try again.',
  'Demasiadas redirecciones al seguir {currentUrl}.': 'Too many redirects while following {currentUrl}.',
  'Redirección sin destino en {currentUrl}.': 'Redirect without a destination at {currentUrl}.',
  'La redirección de {currentUrl} no usa http ni https ({nextUrl}).':
    'The redirect from {currentUrl} does not use http or https ({nextUrl}).',
  'La redirección de {currentUrl} baja de https a http ({nextUrl}).':
    'The redirect from {currentUrl} downgrades from https to http ({nextUrl}).',
  'La redirección de {currentUrl} apunta a otro servidor ({host}); no se envía la contraseña.':
    'The redirect from {currentUrl} points to another server ({host}); the password is not sent.',
  'Respuesta inesperada del servidor ({status}) en {url}.':
    'Unexpected response from the server ({status}) at {url}.',
  'baja de https a http': 'downgrades from https to http',
  'está en otro servidor': 'is on another server',
  '{what} de {fromUrl} {reason} ({host}); no se envía la contraseña.':
    '{what} from {fromUrl} {reason} ({host}); the password is not sent.',
  'No se encontró el principal de CardDAV en {baseUrl}. Revisa la URL del servidor y las credenciales.':
    'Could not find the CardDAV principal at {baseUrl}. Check the server URL and the credentials.',
  'El servidor no indicó la carpeta de libretas de {principal}.':
    'The server did not give the address book folder for {principal}.',
  'El servidor no devolvió datos del recurso ({finalUrl}).':
    'The server did not return the resource data ({finalUrl}).',
  'La libreta': 'The address book',
  'El principal': 'The principal',
  'El principal de CardDAV no existe ({finalUrl}). Revisa la URL del servidor.':
    'The CardDAV principal does not exist ({finalUrl}). Check the server URL.',
  'El servidor no devolvió la carpeta de libretas ({finalUrl}).':
    'The server did not return the address book folder ({finalUrl}).',
  'El servidor devolvió un error ({status}) al consultar el principal ({finalUrl}).':
    'The server returned an error ({status}) when querying the principal ({finalUrl}).',
  'La carpeta de libretas': 'The address book folder',
  'El servidor no devolvió las libretas ({finalUrl}).':
    'The server did not return the address books ({finalUrl}).',
  'El servidor devolvió un error ({failed}) al listar la libreta {itemHref}; la lista estaría incompleta.':
    'The server returned an error ({failed}) when listing address book {itemHref}; the list would be incomplete.',
  'Respuesta incompleta del servidor para {itemHref} ({finalUrl}).':
    'Incomplete response from the server for {itemHref} ({finalUrl}).',
  'El servidor no devolvió las tarjetas de la libreta ({finalUrl}).':
    'The server did not return the cards in the address book ({finalUrl}).',
  'El servidor devolvió un error ({failed}) al listar {href}; la lista estaría incompleta.':
    'The server returned an error ({failed}) when listing {href}; the list would be incomplete.',
  'Respuesta incompleta del servidor para {href} ({finalUrl}).':
    'Incomplete response from the server for {href} ({finalUrl}).',
  'No se pudo leer la tarjeta {cardUrl}: el servidor respondió {failed}. Vuelve a sincronizar más tarde.':
    'Could not read card {cardUrl}: the server answered {failed}. Sync again later.',
  'Respuesta incompleta del servidor para {cardUrl}.': 'Incomplete response from the server for {cardUrl}.',
  'El servidor no respondió por {list}. Vuelve a sincronizar más tarde.':
    'The server did not answer for {list}. Sync again later.',

  // carddav/source.ts
  'tarjeta no válida': 'invalid card',
  'La tarjeta de {url} apunta a otro servidor ({host}); no se envía la contraseña.':
    'The card at {url} points to another server ({host}); the password is not sent.',
  'El servidor devolvió una tarjeta ilegible ({remoteId}). Revísala en el servidor.':
    'The server returned an unreadable card ({remoteId}). Check it on the server.',

  // carddav/xml.ts
  'Respuesta XML vacía o ilegible del servidor ({url}).':
    'Empty or unreadable XML response from the server ({url}).',
  'Respuesta XML ilegible del servidor ({url}).': 'Unreadable XML response from the server ({url}).',
  'El servidor no devolvió un multistatus válido ({url}).':
    'The server did not return a valid multistatus ({url}).',
  'Respuesta del servidor sin un único href ({url}).': 'Server response without a single href ({url}).',
  'URL no válida ({base}).': 'Invalid URL ({base}).',

  // google/map.ts
  'En Google el nombre visible sale del nombre y el apellido. Cambia el nombre o el apellido.':
    'In Google, the display name comes from the first and last name. Change the first or last name.',
  'Campo de Google no soportado: {api}': 'Unsupported Google field: {api}',

  // google/source.ts
  'La autorización de Google no es válida o ha caducado. Vuelve a conectar tu cuenta de Google en Ajustes.':
    'The Google authorization is not valid or has expired. Reconnect your Google account in Settings.',
  'People API no está habilitada en tu proyecto de Google Cloud. Habilítala en APIs y servicios → Biblioteca, espera unos minutos y reintenta.':
    'People API is not enabled in your Google Cloud project. Enable it in APIs & Services → Library, wait a few minutes and retry.',
  'Falta el permiso para ver tus contactos. Quita la cuenta, vuelve a añadirla y marca la casilla de los contactos en la página de Google.':
    'Permission to see your contacts is missing. Remove the account, add it again and tick the contacts box on the Google page.',
  'Google denegó el acceso a los contactos. Comprueba que People API está habilitada en tu proyecto y que la cuenta tiene permiso.':
    'Google denied access to your contacts. Check that People API is enabled in your project and that the account has permission.',
  'El contacto o grupo ya no existe en Google. Actualiza la lista e inténtalo de nuevo.':
    'The contact or group no longer exists in Google. Refresh the list and try again.',
  'El contacto ha cambiado en Google desde la última lectura. Recarga los contactos e inténtalo de nuevo.':
    'The contact has changed in Google since it was last read. Reload the contacts and try again.',
  'Google ha limitado las peticiones. Espera un momento y vuelve a intentarlo.':
    'Google has limited the requests. Wait a moment and try again.',
  'Google no está disponible en este momento ({status}). Inténtalo de nuevo más tarde.':
    'Google is not available right now ({status}). Try again later.',
  'Google rechazó la petición ({status}). Revisa los datos del contacto e inténtalo de nuevo.':
    'Google rejected the request ({status}). Check the contact details and try again.',
  'Google devolvió una respuesta ilegible. Inténtalo de nuevo.':
    'Google returned an unreadable response. Try again.',
  'Google devolvió una respuesta con un formato no esperado. Inténtalo de nuevo.':
    'Google returned a response in an unexpected format. Try again.',
  'Google devolvió una URL de página no válida; no se sigue.':
    'Google returned an invalid page URL; it is not followed.',
  'Google devolvió una URL de página de otro servidor; no se sigue por seguridad.':
    'Google returned a page URL on another server; it is not followed for security.',
  'La copia local del contacto está dañada. Actualiza los contactos e inténtalo de nuevo.':
    'The local copy of the contact is damaged. Refresh the contacts and try again.',
  'Los grupos han cambiado de nombre en Google y no se sabe cuál quitar. Actualiza los contactos e inténtalo de nuevo.':
    'The groups were renamed in Google and it is unclear which one to remove. Refresh the contacts and try again.',
  'Google devolvió un resultado de lectura con un formato no esperado. Inténtalo de nuevo.':
    'Google returned a read result in an unexpected format. Try again.',
  'Google devolvió un resultado de lectura sin identificador. Inténtalo de nuevo.':
    'Google returned a read result without an identifier. Try again.',
  'Google no pudo leer un contacto (código {rpcCode}). Inténtalo de nuevo más tarde.':
    'Google could not read a contact (code {rpcCode}). Try again later.',
  'Google devolvió un resultado de lectura sin la persona esperada. Inténtalo de nuevo.':
    'Google returned a read result without the expected person. Try again.',
  'No se pudo obtener la autorización de Google. Comprueba la conexión de red e inténtalo de nuevo.':
    'Could not get authorization from Google. Check the network connection and try again.',
  'No hay conexión con Google. Comprueba la conexión de red e inténtalo de nuevo.':
    'No connection to Google. Check the network connection and try again.',
  'Google devolvió una lista vacía de contenido. Inténtalo de nuevo.':
    'Google returned an empty list response. Try again.',
  'Google devolvió una lista con un formato no esperado. Actualiza los contactos e inténtalo de nuevo.':
    'Google returned a list in an unexpected format. Refresh the contacts and try again.',
  'Google devolvió un elemento de lista con un formato no esperado. Inténtalo de nuevo.':
    'Google returned a list item in an unexpected format. Try again.',
  'Google anunció contactos pero no envió ninguno. Actualiza los contactos e inténtalo de nuevo.':
    'Google announced contacts but sent none. Refresh the contacts and try again.',
  'Google devolvió un contacto sin identificador. Actualiza los contactos e inténtalo de nuevo.':
    'Google returned a contact without an identifier. Refresh the contacts and try again.',
  'Google creó el grupo pero no devolvió su identificador. Actualiza los grupos e inténtalo de nuevo.':
    'Google created the group but did not return its identifier. Refresh the groups and try again.',
  'Google no aplicó todos los cambios de grupo. Actualiza los contactos e inténtalo de nuevo.':
    'Google did not apply all the group changes. Refresh the contacts and try again.',
  'Google creó el contacto pero no devolvió su identificador. Actualiza los contactos e inténtalo de nuevo.':
    'Google created the contact but did not return its identifier. Refresh the contacts and try again.',
  'La copia local del contacto no tiene identificador. Actualiza los contactos e inténtalo de nuevo.':
    'The local copy of the contact has no identifier. Refresh the contacts and try again.',
  'Google actualizó el contacto pero devolvió una respuesta con formato no esperado. Inténtalo de nuevo.':
    'Google updated the contact but returned a response in an unexpected format. Try again.',
  'El contacto no tiene identificador. Actualiza los contactos.':
    'The contact has no identifier. Refresh the contacts.',
  'Google devolvió una respuesta de lectura con un formato no esperado. Inténtalo de nuevo.':
    'Google returned a read response in an unexpected format. Try again.',
  'Google no respondió por todos los contactos pedidos. Actualiza los contactos e inténtalo de nuevo.':
    'Google did not answer for all the requested contacts. Refresh the contacts and try again.',

  // graph/map.ts
  'Microsoft Graph devolvió un contacto ilegible; vuelve a intentarlo.':
    'Microsoft Graph returned an unreadable contact; try again.',
  'Microsoft Graph devolvió un contacto sin identificador; vuelve a intentarlo.':
    'Microsoft Graph returned a contact without an identifier; try again.',
  'Microsoft Graph admite como máximo {MAX_EMAILS} correos por contacto; quita alguno antes de guardar.':
    'Microsoft Graph allows at most {MAX_EMAILS} email addresses per contact; remove one before saving.',
  'Microsoft Graph solo admite un teléfono móvil por contacto; deja uno antes de guardar.':
    'Microsoft Graph allows only one mobile phone per contact; keep one before saving.',
  'Microsoft Graph solo admite teléfonos de casa, trabajo o móvil; cambia el tipo antes de guardar.':
    'Microsoft Graph allows only home, work or mobile phones; change the type before saving.',
  'Microsoft Graph solo admite una URL de trabajo por contacto; deja una antes de guardar.':
    'Microsoft Graph allows only one work URL per contact; keep one before saving.',
  'Microsoft Graph solo admite una URL de trabajo; cambia su tipo antes de guardar.':
    'Microsoft Graph allows only a work URL; change its type before saving.',
  'Microsoft Graph solo admite direcciones de casa, trabajo u otra; cambia el tipo antes de guardar.':
    'Microsoft Graph allows only home, work or other addresses; change the type before saving.',
  'Microsoft Graph solo admite una dirección de cada tipo; deja una antes de guardar.':
    'Microsoft Graph allows only one address of each type; keep one before saving.',
  'Microsoft Graph necesita el año del cumpleaños; complétalo antes de guardar.':
    'Microsoft Graph needs the birth year; fill it in before saving.',

  // graph/source.ts
  'Microsoft ha rechazado la sesión; vuelve a conectar la cuenta.':
    'Microsoft has rejected the session; reconnect the account.',
  'Microsoft Graph no permite esta operación; revisa los permisos de la cuenta.':
    'Microsoft Graph does not allow this operation; check the account permissions.',
  'El contacto o la libreta ya no existe; actualiza la lista.':
    'The contact or address book no longer exists; refresh the list.',
  'El contacto ha cambiado en Microsoft Graph; recarga y vuelve a intentarlo.':
    'The contact has changed in Microsoft Graph; reload and try again.',
  'Demasiadas peticiones a Microsoft Graph; espera un momento y vuelve a intentarlo.':
    'Too many requests to Microsoft Graph; wait a moment and try again.',
  'Microsoft Graph no está disponible ({status}); inténtalo de nuevo.':
    'Microsoft Graph is not available ({status}); try again.',
  'Microsoft Graph respondió de forma inesperada ({status}); inténtalo de nuevo.':
    'Microsoft Graph responded unexpectedly ({status}); try again.',
  'Microsoft Graph devolvió una respuesta ilegible; vuelve a intentarlo.':
    'Microsoft Graph returned an unreadable response; try again.',
  'Microsoft Graph devolvió un enlace de página no válido; vuelve a intentarlo.':
    'Microsoft Graph returned an invalid page link; try again.',
  'Microsoft Graph devolvió un enlace a otro host; por seguridad no se continúa.':
    'Microsoft Graph returned a link to another host; for security it is not followed.',
  'No se pudo obtener la autorización de Microsoft; comprueba la conexión e inténtalo de nuevo.':
    'Could not get authorization from Microsoft; check the connection and try again.',
  'Sin conexión con Microsoft Graph; comprueba la conexión e inténtalo de nuevo.':
    'No connection to Microsoft Graph; check the connection and try again.',
  'Microsoft Graph devolvió una lista de contactos incompleta; vuelve a intentarlo.':
    'Microsoft Graph returned an incomplete contact list; try again.',
  'Microsoft Graph devolvió una lista de libretas incompleta; vuelve a intentarlo.':
    'Microsoft Graph returned an incomplete list of address books; try again.',
  'Microsoft Graph devolvió una libreta ilegible; vuelve a intentarlo.':
    'Microsoft Graph returned an unreadable address book; try again.',
  'Microsoft Graph devolvió una libreta sin identificador; vuelve a intentarlo.':
    'Microsoft Graph returned an address book without an identifier; try again.',

  // store/atomic.ts
  'No se pudo guardar {file}: {detail}. Comprueba el espacio libre y los permisos de esa carpeta.':
    'Could not save {file}: {detail}. Check the free space and the permissions of that folder.',

  // store/download.ts
  'El servidor no devolvió ningún contacto y la copia local tiene más de {EMPTY_LIST_LIMIT}; no se borra nada.':
    'The server returned no contacts and the local copy has more than {EMPTY_LIST_LIMIT}; nothing is deleted.',

  // store/outbox.ts
  'La operación {id} no es una edición.': 'Operation {id} is not an edit.',
  'La operación {id} no es un alta.': 'Operation {id} is not a new contact.',
  'No existe la operación {id} en la cola.': 'Operation {id} is not in the queue.',

  // store/sync.ts
  'No existe el contacto {remoteId} en la libreta {bookId}.':
    'Contact {remoteId} does not exist in address book {bookId}.',
  'No existe el conflicto {id}.': 'Conflict {id} does not exist.',

  // store/upload.ts
  'El servidor lista el contacto {remoteId} pero no lo devuelve.':
    'The server lists contact {remoteId} but does not return it.',

  // vcard/lines.ts
  'La tarjeta no tiene BEGIN:VCARD o END:VCARD válidos': 'The card has no valid BEGIN:VCARD or END:VCARD',
};
