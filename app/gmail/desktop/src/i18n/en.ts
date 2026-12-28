// Inglés del módulo de correo, ordenado por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // context-menu.ts
  'Sin sugerencias': 'No suggestions',
  'Añadir al diccionario': 'Add to dictionary',
  'Abrir enlace en el navegador': 'Open link in browser',
  'Copiar dirección del enlace': 'Copy link address',
  'Copiar imagen': 'Copy image',
  'Guardar imagen…': 'Save image…',
  'Deshacer': 'Undo',
  'Rehacer': 'Redo',
  'Cortar': 'Cut',
  'Copiar': 'Copy',
  'Pegar': 'Paste',
  'Seleccionar todo': 'Select all',

  // module.ts
  'Solo se abren enlaces http, https o mailto.': 'Only http, https or mailto links are opened.',
  'No se pudo abrir el enlace: {reason}': 'Could not open the link: {reason}',
  'No existe la cuenta «{id}».': 'Account “{id}” does not exist.',
  'La descarga ya no está disponible.': 'The download is no longer available.',
  'No se pudo abrir «{name}»: {reason}': 'Could not open “{name}”: {reason}',
  'No se pueden añadir más de {count} cuentas.': 'You cannot add more than {count} accounts.',
  'Redactar correo': 'Compose mail',
  'El enlace de correo no es válido.': 'The mail link is not valid.',
  'El correo todavía no ha arrancado.': 'Mail has not started yet.',
  'Este correo no admite enlaces para redactar: escribe el mensaje a mano.':
    'This mail service does not support compose links: write the message by hand.',
  'Dirección copiada: {address}. Pégala en un correo nuevo.':
    'Address copied: {address}. Paste it into a new message.',

  // policy.ts
  '{count} sin leer': '{count} unread',

  // providers.ts
  'Cuentas de Google y Google Workspace': 'Google and Google Workspace accounts',
  'Outlook.com, Hotmail y Live': 'Outlook.com, Hotmail and Live',
  'Correo de empresa o estudios': 'Work or school mail',
  'Correo cifrado de Proton': 'Encrypted Proton mail',
  'Cuentas de Fastmail': 'Fastmail accounts',

  // settings.ts
  'No se pudo leer «{file}»: {reason}. Comprueba que no esté bloqueado y vuelve a intentarlo.':
    'Could not read “{file}”: {reason}. Check that it is not locked and try again.',
  'no es JSON válido: {reason}': 'is not valid JSON: {reason}',
  'no tiene el formato de ajustes esperado': 'does not have the expected settings format',
  'tiene una lista de cuentas ilegible': 'has an unreadable account list',
  '«{file}» {reason}, y no se pudo copiar a «{backup}»: {error}.':
    '“{file}” {reason}, and could not be copied to “{backup}”: {error}.',
};
