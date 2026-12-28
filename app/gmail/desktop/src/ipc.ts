// Canales IPC y validación de los argumentos que cruzan del renderer al proceso principal.
// No importa `electron`: se prueba con Node a secas. Mensaje de argumento inválido:
// «Argumento no válido en gmail:<canal>: se esperaba <qué>.»

import type { ContentTheme, ProviderId, WindowAction } from '@gmail/app/platform';
import { parseContentTheme } from './content-theme.ts';
import { isProviderId } from './providers.ts';

/** Canales renderer → main con respuesta. */
export const INVOKE_CHANNELS = [
  'init',
  'openExternal',
  'clearSession',
  'showDownload',
  'openDownload',
  'setContentTheme',
  'addAccount',
  'removeAccount',
  'renameAccount',
  'setActiveAccount',
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

/** Canales main → renderer por eventos. */
export const EVENT_CHANNELS = [
  'command',
  'maximized',
  'download',
  'themeHint',
  'unread',
  'showAccount',
] as const;

/** Acciones de ventana (send, sin respuesta). */
export const WINDOW_CHANNELS: readonly WindowAction[] = ['minimize', 'maximize', 'close'];

/** Error de argumento inválido, listo para mostrar; nombra el canal y qué se esperaba. */
export function invalid(channel: string, expected: string): never {
  throw new Error(`Argumento no válido en gmail:${channel}: se esperaba ${expected}.`);
}

export function asString(value: unknown, channel: string, expected: string): string {
  if (typeof value !== 'string') invalid(channel, expected);
  return value;
}

type ArgsValidator = (args: readonly unknown[]) => unknown[];

/** Valida y normaliza los argumentos de cada canal `invoke`, en el orden del contrato. */
const ARG_VALIDATORS: Record<InvokeChannel, ArgsValidator> = {
  init: () => [],
  openExternal: (args) => [asString(args[0], 'openExternal', 'url de tipo texto')], // sin traducir
  clearSession: (args) => [asString(args[0], 'clearSession', 'id de cuenta de tipo texto')], // sin traducir
  showDownload: (args) => [asString(args[0], 'showDownload', 'id de tipo texto')], // sin traducir
  openDownload: (args) => [asString(args[0], 'openDownload', 'id de tipo texto')], // sin traducir
  setContentTheme: (args) => {
    const theme = parseContentTheme(args[0]);
    if (theme === null) invalid('setContentTheme', 'tema «sisifo» o «google»'); // sin traducir
    return [theme as ContentTheme];
  },
  addAccount: (args) => {
    if (!isProviderId(args[0])) {
      invalid('addAccount', 'proveedor gmail, outlook, office, proton o fastmail'); // sin traducir
    }
    return [args[0] as ProviderId];
  },
  removeAccount: (args) => [asString(args[0], 'removeAccount', 'id de cuenta de tipo texto')], // sin traducir
  renameAccount: (args) => [
    asString(args[0], 'renameAccount', 'id de cuenta de tipo texto'), // sin traducir
    asString(args[1], 'renameAccount', 'nombre de tipo texto'), // sin traducir
  ],
  setActiveAccount: (args) => [asString(args[0], 'setActiveAccount', 'id de cuenta de tipo texto')], // sin traducir
};

/** Valida los argumentos de un canal `invoke`; inválido → error con canal y lo esperado. */
export function validateInvokeArgs(channel: InvokeChannel, args: readonly unknown[]): unknown[] {
  return ARG_VALIDATORS[channel](args);
}

/** Respuesta correcta de un canal `invoke`. */
export interface IpcSuccess {
  readonly ok: true;
  readonly value: unknown;
}

/** Fallo de un canal `invoke`, con el mensaje ya listo para mostrar. */
export interface IpcFailure {
  readonly ok: false;
  readonly error: { readonly message: string };
}

export type IpcResult = IpcSuccess | IpcFailure;

/** Envuelve un valor devuelto por un canal `invoke`. */
export function okResult(value: unknown): IpcSuccess {
  return { ok: true, value };
}

/** Envuelve un fallo para devolverlo por un canal `invoke` (no se lanza). */
export function errorResult(error: unknown): IpcFailure {
  return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } };
}
