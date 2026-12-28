// Idioma del proceso principal: en Sísifo, `navigator.language` refleja `--lang`.
import { languageFrom, setLanguage } from './i18n/index.ts';

setLanguage(languageFrom(navigator.language));
