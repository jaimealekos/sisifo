// Idioma de la interfaz, común a la suite y a las apps. El texto en castellano es la clave; cada
// paquete lleva su diccionario inglés (`src/i18n/en.ts`). Sin React ni Electron: lo usan también
// los procesos principales, que lo importan por ruta relativa.

export type Language = 'es' | 'en';

/** Texto en castellano → texto en inglés. */
export type Messages = Readonly<Record<string, string>>;

export type MessageParams = Readonly<Record<string, string | number>>;

export type Translate = (text: string, params?: MessageParams) => string;

/** Inglés británico: semana que empieza en lunes y 24 horas, como el resto de la interfaz. */
const LOCALES: Readonly<Record<Language, string>> = { es: 'es-ES', en: 'en-GB' };

let current: Language = 'es';

/** Idioma que corresponde a una etiqueta del sistema («es-ES», «en-US», «fr»…). */
export function languageFrom(tag: string | undefined): Language {
  return tag !== undefined && /^es\b/i.test(tag) ? 'es' : 'en';
}

/**
 * Fija el idioma del proceso. Se llama una vez, en el punto de entrada. En una página lo declara
 * también en `<html lang>`, que usan los lectores de pantalla; en los procesos principales no hay
 * documento.
 */
export function setLanguage(language: Language): void {
  current = language;
  const page = globalThis as { document?: { documentElement: { lang: string } } };
  if (page.document !== undefined) page.document.documentElement.lang = language;
}

export function language(): Language {
  return current;
}

/** Etiqueta para `Intl` y `toLocaleString`. */
export function locale(): string {
  return LOCALES[current];
}

/**
 * Traductor de un paquete. `{nombre}` se sustituye por `params.nombre`. Un texto sin traducción
 * sale en castellano; `scripts/check-translations.mjs` impide que llegue así a una compilación.
 */
export function createTranslator(english: Messages): Translate {
  return (text, params) => {
    const message = current === 'en' ? (english[text] ?? text) : text;
    if (params === undefined) return message;
    return message.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = params[name];
      return value === undefined ? match : String(value);
    });
  };
}
