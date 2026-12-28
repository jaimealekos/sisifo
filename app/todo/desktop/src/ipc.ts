// Canales IPC y validación de los argumentos que cruzan del renderer al proceso principal.
// No importa `electron`: se prueba con Node a secas. Mensaje de argumento inválido:
// «Argumento no válido en «todo:<canal>»: se esperaba <qué>.»

import type { TodoSettings, WindowAction } from '@todo/app/platform';

/** Canales renderer → main con respuesta. */
export const INVOKE_CHANNELS = [
  'getState',
  'pickFolder',
  'saveTasks',
  'getAges',
  'updateSettings',
  'pickImport',
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

/** Canales main → renderer por eventos. */
export const EVENT_CHANNELS = ['fileChanged', 'command', 'maximized', 'openResult'] as const;

/** Acciones de ventana (send, sin respuesta). */
export const WINDOW_CHANNELS: readonly WindowAction[] = ['minimize', 'maximize', 'close'];

/** Error de argumento inválido, listo para mostrar; nombra el canal y qué se esperaba. */
export function invalid(channel: string, expected: string): never {
  throw new Error(`Argumento no válido en «todo:${channel}»: se esperaba ${expected}.`);
}

function asRecord(value: unknown, channel: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(channel, 'un objeto de ajustes'); // sin traducir
  }
  return value as Record<string, unknown>;
}

export function asString(value: unknown, channel: string, expected: string): string {
  if (typeof value !== 'string') invalid(channel, expected);
  return value;
}

export function asBoolean(value: unknown, channel: string, expected: string): boolean {
  if (typeof value !== 'boolean') invalid(channel, expected);
  return value;
}

/** Ajustes de To-do: solo `startWithWindows`; otra clave se rechaza. */
export function asSettingsPatch(value: unknown, channel: string): Partial<TodoSettings> {
  const record = asRecord(value, channel);
  const patch: Partial<TodoSettings> = {};
  for (const key of Object.keys(record)) {
    if (key === 'startWithWindows') {
      patch.startWithWindows = asBoolean(record[key], channel, 'startWithWindows booleano');
    } else {
      invalid(channel, `una clave de TodoSettings (se recibió «${key}»)`); // sin traducir
    }
  }
  return patch;
}

// --- Validación por canal y sobre de resultado ----------------------------

type ArgsValidator = (args: readonly unknown[]) => unknown[];

/** Valida y normaliza los argumentos de cada canal `invoke`, en el orden del contrato. */
const ARG_VALIDATORS: Record<InvokeChannel, ArgsValidator> = {
  getState: () => [],
  pickFolder: () => [],
  saveTasks: (args) => [asString(args[0], 'saveTasks', 'markdown de tipo texto')], // sin traducir
  getAges: () => [],
  updateSettings: (args) => [asSettingsPatch(args[0], 'updateSettings')],
  pickImport: () => [],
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
