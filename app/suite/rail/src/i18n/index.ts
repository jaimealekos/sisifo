// Traducciones de la interfaz del rail.
import { createTranslator } from '@suite/ui';
import { EN } from './en.ts';

export const t = createTranslator(EN);

/** Marca un texto traducible que se declara fuera de una función; se traduce al pintarlo, con `t`. */
export const msg = <T extends string>(text: T): T => text;
