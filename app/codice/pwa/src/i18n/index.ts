// Traductor del paquete @codice/pwa.

import { createTranslator } from '@suite/ui';
import { EN } from './en.ts';

export const t = createTranslator(EN);

/** Marca una clave guardada en una tabla para que el comprobador la vea; no traduce al cargar. */
export function msg(text: string): string {
  return text;
}

export { language, languageFrom, locale, setLanguage } from '@suite/ui';
