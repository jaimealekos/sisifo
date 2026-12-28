// Idioma de la interfaz: `navigator.language` refleja `--lang` en Sísifo.
import { languageFrom, setLanguage } from './i18n/index.ts';

setLanguage(languageFrom(navigator.language));
