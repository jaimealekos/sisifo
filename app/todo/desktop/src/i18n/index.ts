// Traducciones del proceso principal de To-do.
import { createTranslator } from '../../../../suite-ui/src/i18n/index.ts';
import { EN } from './en.ts';

export const t = createTranslator(EN);

/** Marca una clave guardada en una tabla para que el comprobador la vea. */
export function msg<T extends string>(text: T): T {
  return text;
}
