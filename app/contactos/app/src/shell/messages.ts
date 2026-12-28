// Mensajes de error de las llamadas IPC.
import { t } from '../i18n/index.ts';

export function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message !== '') return cause.message;
  return t('Ha ocurrido un error inesperado. Vuelve a intentarlo.');
}
