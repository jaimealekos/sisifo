// Traductor de Memento desktop: claves en castellano, diccionario inglés en `en.ts`.
// El módulo común vive en `suite-ui` y se importa por ruta relativa (sin React).
import { createTranslator, language, languageFrom, locale, setLanguage } from '../../../../suite-ui/src/i18n/index.ts';
import { EN } from './en.ts';

export const t = createTranslator(EN);

/** Marca una clave guardada en una tabla para que el comprobador de traducciones la vea. */
export function msg(text: string): string {
  return text;
}

export { language, languageFrom, locale, setLanguage };
