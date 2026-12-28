// Serialización de errores que cruzan el IPC. El clonado estructurado no conserva
// las subclases: el main envuelve el fallo y el puente lo reconstruye con su `name`.

import { FileNotFoundError, InvalidPathError, VaultUnavailableError } from '@codice/core';
import type { SerializedError } from './ipc.ts';

/** Marca de un resultado de IPC que en realidad es un error. */
export const IPC_ERROR_FIELD = '__error';

/** Objeto plano que el main devuelve en lugar de lanzar. */
export interface IpcErrorResult {
  readonly __error: SerializedError;
}

/** Convierte cualquier fallo en algo que el clonado estructurado poder transportar. */
export function serializeError(error: unknown): SerializedError {
  const err = error instanceof Error ? error : new Error(String(error));
  const serialized: SerializedError = { name: err.name, message: err.message };
  if (err instanceof FileNotFoundError) serialized.path = err.path;
  if (err instanceof InvalidPathError) {
    serialized.path = err.path;
    serialized.reason = err.reason;
  }
  if (err instanceof VaultUnavailableError) serialized.detail = err.detail;
  return serialized;
}

/** Envuelve un fallo para devolverlo por un canal `invoke`. */
export function errorResult(error: unknown): IpcErrorResult {
  return { __error: serializeError(error) };
}

/** true si el resultado del IPC representa un error. */
export function isErrorResult(value: unknown): value is IpcErrorResult {
  return value !== null && typeof value === 'object' && IPC_ERROR_FIELD in value;
}

/** Reconstruye el Error con su `name` (y la subclase de @codice/core si la conocemos). */
export function reviveError(serialized: SerializedError): Error {
  if (serialized.name === 'FileNotFoundError' && typeof serialized.path === 'string') {
    return new FileNotFoundError(serialized.path);
  }
  if (
    serialized.name === 'InvalidPathError' &&
    typeof serialized.path === 'string' &&
    typeof serialized.reason === 'string'
  ) {
    return new InvalidPathError(serialized.path, serialized.reason);
  }
  if (serialized.name === 'VaultUnavailableError' && typeof serialized.detail === 'string') {
    return new VaultUnavailableError(serialized.detail);
  }
  const error = new Error(serialized.message);
  error.name = serialized.name;
  return error;
}
