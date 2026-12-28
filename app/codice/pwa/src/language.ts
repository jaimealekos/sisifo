// Idioma de la PWA: toma el del navegador antes de montar la app.
import { languageFrom, setLanguage } from '../../../suite-ui/src/i18n/index.ts';

setLanguage(languageFrom(navigator.language));
