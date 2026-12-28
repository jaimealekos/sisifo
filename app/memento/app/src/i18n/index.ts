// Traductor de la interfaz de Memento: claves en castellano, diccionario inglés en `en.ts`.
import { createTranslator, language, languageFrom, locale, setLanguage } from '@suite/ui';
import { EN } from './en.ts';

export const t = createTranslator(EN);

/** Marca una clave guardada en una tabla para que el comprobador de traducciones la vea. */
export function msg(text: string): string {
  return text;
}

export { language, languageFrom, locale, setLanguage };
