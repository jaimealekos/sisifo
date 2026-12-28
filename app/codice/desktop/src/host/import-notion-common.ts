// Errores y utilidades comunes de la importación de un ZIP de Notion.

import { t } from '../i18n/index.ts';

/** Cancelación pedida por el usuario: `name` es el estándar de AbortSignal. */
export class NotionImportAbortedError extends Error {
  constructor() {
    super(t('Importación cancelada.'));
    this.name = 'AbortError';
  }
}

/** Lanza si la señal de cancelación está activa. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new NotionImportAbortedError();
}

/** Texto de un error, para incluirlo en un mensaje al usuario. */
export function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
