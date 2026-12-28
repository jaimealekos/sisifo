// Traductor del proceso principal de Contactos: claves en castellano, diccionario inglés en `en.ts`.
import { createTranslator } from '../../../../suite-ui/src/i18n/index.ts';
import { EN } from './en.ts';

export const t = createTranslator(EN);

/** Marca una clave guardada en una tabla para que el comprobador de traducciones la vea. */
export function msg<T extends string>(text: T): T {
  return text;
}
