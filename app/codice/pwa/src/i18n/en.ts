// Diccionario inglés de @codice/pwa. Ordenado por fichero de origen.
import type { Messages } from '@suite/ui';

export const EN: Messages = {
  // journal-store.ts
  'No se pudo abrir el registro de sincronización: {detail}.': 'Could not open the sync log: {detail}.',
  'IndexedDB no está disponible en este entorno; no se puede guardar el registro de sincronización.': 'IndexedDB is not available in this environment; the sync log cannot be saved.',
  'No se pudo vaciar el registro de sincronización: {detail}.': 'Could not clear the sync log: {detail}.',
  'No se pudo leer el registro de sincronización: {detail}.': 'Could not read the sync log: {detail}.',
  'No se pudo guardar el registro de sincronización: {detail}.': 'Could not save the sync log: {detail}.',
  'error desconocido': 'unknown error',
  'transacción cancelada': 'transaction aborted',

  // main.tsx
  'Hay una versión nueva.': 'A new version is available.',
  'Recargar': 'Reload',

  // settings.ts
  'No se pudieron abrir los ajustes del dispositivo: {detail}.': 'Could not open the device settings: {detail}.',
  'No se pudieron leer los ajustes del dispositivo: {detail}.': 'Could not read the device settings: {detail}.',
  'No se pudieron guardar los ajustes del dispositivo: {detail}.': 'Could not save the device settings: {detail}.',
  'IndexedDB no está disponible en este entorno; no se pueden guardar los ajustes del dispositivo.': 'IndexedDB is not available in this environment; device settings cannot be saved.',

  // vault-host.ts
  'El almacenamiento del navegador no está disponible: este navegador no ofrece OPFS (navigator.storage.getDirectory). No se puede abrir el vault.': 'Browser storage is not available: this browser does not provide OPFS (navigator.storage.getDirectory). The vault cannot be opened.',
  'Este vault no está vinculado a un servidor; no se puede sincronizar.': 'This vault is not linked to a server; it cannot sync.',
  'Este vault no está vinculado a un servidor; no hay versiones que leer.': 'This vault is not linked to a server; there are no versions to read.',
};
