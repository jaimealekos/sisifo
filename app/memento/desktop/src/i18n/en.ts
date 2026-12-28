// Traducciones al inglés de Memento desktop. Claves: texto en castellano; orden por fichero origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // host/file-crypto.ts
  'La clave de {file} mide {length} bytes en vez de {expected}; el fichero está dañado.':
    'The key for {file} is {length} bytes instead of {expected}; the file is damaged.',
  'Secreto con un formato desconocido (no es «k1»).': 'Secret with an unknown format (not “k1”).',
  'Falta {file}: no se puede descifrar el secreto.': 'Missing {file}: the secret cannot be decrypted.',
  'Windows no puede proteger las contraseñas en este equipo; siguen en modo portátil.':
    'Windows cannot protect passwords on this computer; they remain in portable mode.',

  // host/settings-store.ts
  'Calendario': 'Calendar',

  // host/host.ts
  '{app} — hoy: ': '{app} — today: ',
  '{app} — Nada más hoy': '{app} — Nothing else today',
  'El fichero «{file}» no es JSON válido.': 'The file “{file}” is not valid JSON.',
  'Los permisos de «{label}» están dañados; vuelve a conectar la cuenta.':
    'The permissions for “{label}” are damaged; reconnect the account.',
  'Los permisos de «{label}» están incompletos; vuelve a conectar la cuenta.':
    'The permissions for “{label}” are incomplete; reconnect the account.',
  'Todo el día': 'All day',
  'El evento ya no existe; puede que se haya borrado en otro dispositivo.':
    'The event no longer exists; it may have been deleted on another device.',
  'El conflicto ya no existe.': 'The conflict no longer exists.',
  'La cuenta ya no existe.': 'The account no longer exists.',
  'Configura el ID de cliente de Google en Ajustes.': 'Set the Google client ID in Settings.',
  'Nombre de skin no válido: «{name}».': 'Invalid skin name: “{name}”.',
  'No se encontró la skin «{name}».': 'Skin “{name}” not found.',
  'No se pudo leer la skin «{name}».': 'Could not read skin “{name}”.',
  'No se encontró la cuenta de «{name}».': 'The account for “{name}” was not found.',
  'Falta la contraseña de «{label}»; escríbela en Ajustes.':
    'The password for “{label}” is missing; enter it in Settings.',
  'No existe el calendario «{id}».': 'Calendar “{id}” does not exist.',
  'No se encontró el fichero «{name}».': 'File “{name}” not found.',
  'No se pudo leer «{name}»: {detail}.': 'Could not read “{name}”: {detail}.',
  '«{name}» no es un fichero.': '“{name}” is not a file.',
  '«{name}» supera el límite de 5 MB.': '“{name}” exceeds the 5 MB limit.',
  '«{name}» no es un calendario válido.': '“{name}” is not a valid calendar.',
  '«{name}» no contiene eventos.': '“{name}” contains no events.',

  // host/http.ts
  'No se pudo conectar con {host}: {detail}.': 'Could not connect to {host}: {detail}.',

  // host/loopback.ts
  'Ya puedes volver a Memento.': 'You can now return to Memento.',
  'No encontrado': 'Not found',
  'Se agotó el tiempo para completar el acceso; vuelve a intentarlo.':
    'Timed out completing sign-in; try again.',
  'No se pudo abrir el servidor de autorización.': 'Could not open the authorisation server.',

  // host/scheduler.ts
  'Ahora': 'Now',
  'Ahora · {location}': 'Now · {location}',
  'En {minutes} min': 'In {minutes} min',
  'En {minutes} min · {location}': 'In {minutes} min · {location}',

  // ipc.ts
  'Petición no válida: {field}.': 'Invalid request: {field}.',

  // main.ts
  'Se produjo un error al arrancar Memento:\n{detail}':
    'An error occurred while starting Memento:\n{detail}',
  'Memento ya está abierto dentro de Sísifo (PID {pid}). Ciérralo allí o usa Sísifo.':
    'Memento is already open inside Sísifo (PID {pid}). Close it there or use Sísifo.',

  // module-electron.ts
  'Calendario iCalendar': 'iCalendar calendar',
  'Petición cancelada: {host}.': 'Request cancelled: {host}.',
  'respuesta interrumpida.': 'response interrupted.',
  'Tiempo de espera agotado al conectar con {host}.': 'Timed out connecting to {host}.',

  // module.ts
  'La última sincronización falló': 'The last sync failed',
  '1 cambio sin subir': '1 change not uploaded',
  '{count} cambios sin subir': '{count} changes not uploaded',
  'Nuevo evento': 'New event',
  'Recordatorio': 'Reminder',
  'Sincronizar ahora': 'Sync now',
  'Memento no está iniciado.': 'Memento is not running.',

  // seed-demo.ts
  'Casa': 'Home',
  'Trabajo': 'Work',
  'Dentista': 'Dentist',
  'Clínica Dental Sonrisa': 'Smile Dental Clinic',
  'Comida con Ana': 'Lunch with Ana',
  'Cafetería Central': 'Central Café',
  'Confirmar con ana.perez@example.com': 'Confirm with ana.perez@example.com',
  'Cena con amigos': 'Dinner with friends',
  'Restaurante El Faro': 'El Faro Restaurant',
  'Cumpleaños de Luis': 'Luis’s birthday',
  'Reunión de equipo': 'Team meeting',
  'Sala 1': 'Room 1',
  'Revisión del proyecto': 'Project review',
  'Con el equipo de plataforma': 'With the platform team',
  'Presentación al cliente': 'Client presentation',
  'Sala 2': 'Room 2',
  'Taller de diseño': 'Design workshop',
  'Sala 3': 'Room 3',
  'Entrega del informe': 'Report delivery',
  'Enviar a direccion@example.com': 'Send to direccion@example.com',

  // tray.ts
  'Abrir Memento': 'Open Memento',
  'Salir': 'Quit',

  // settings-store.ts
  'No se pueden leer los ajustes de {file}: la copia no se ha hecho.': 'Could not read the settings in {file}: the backup was not made.',
};
